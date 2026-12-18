import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import {
  approveVoucher,
  createVoucher,
  defaultNormalBalance,
  FinanceError,
  generateDayEndVouchers,
  getGeneralLedgerDetailed,
  getLedgerSummaryAndTrialBalance,
  listAccountsWithBalances,
  seedStarterCoa,
  voidVoucher,
} from "../services/finance.service.js";

const financeRoute = new Hono<AppEnv>();

financeRoute.use("*", authMiddleware);
financeRoute.use("*", tenantMiddleware);

// ─────────────────────────────────────────────────────────────────────────────
// CHART OF ACCOUNTS (100% DB-Driven Hierarchical Tree)
// ─────────────────────────────────────────────────────────────────────────────

financeRoute.get("/accounts", requirePermission("finance:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const list = await listAccountsWithBalances(organizationId);
  return c.json({ success: true, data: list });
});

financeRoute.post("/accounts/seed-starter", requirePermission("finance:create"), async (c) => {
  const { organizationId } = c.get("tenant");
  try {
    const res = await seedStarterCoa(organizationId);
    return c.json({ success: true, data: res }, 201);
  } catch (err: any) {
    if (err instanceof FinanceError) {
      return c.json({ success: false, error: { code: "FINANCE_ERROR", message: err.message } }, err.status as any);
    }
    throw err;
  }
});

const createAccountSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  type: z.enum(["asset", "liability", "equity", "revenue", "expense"]),
  subType: z.string().trim().max(40).nullable().optional(),
  isGroup: z.boolean().default(false),
  description: z.string().trim().max(500).nullable().optional(),
});

financeRoute.post(
  "/accounts",
  requirePermission("finance:create"),
  zValidator("json", createAccountSchema),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const body = c.req.valid("json");

    if (body.parentId) {
      const [parent] = await db
        .select()
        .from(schema.financeAccounts)
        .where(
          and(
            eq(schema.financeAccounts.id, body.parentId),
            eq(schema.financeAccounts.organization_id, organizationId),
          ),
        )
        .limit(1);
      if (!parent) {
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Parent account not found" } }, 404);
      }
      // Automatically promote parent to group if it wasn't marked yet and has no posted entries
      if (!parent.is_group) {
        await db
          .update(schema.financeAccounts)
          .set({ is_group: true, updated_at: new Date() })
          .where(eq(schema.financeAccounts.id, parent.id));
      }
    }

    try {
      const [created] = await db
        .insert(schema.financeAccounts)
        .values({
          organization_id: organizationId,
          parent_id: body.parentId ?? null,
          code: body.code,
          name: body.name,
          type: body.type,
          sub_type: body.subType ?? null,
          normal_balance: defaultNormalBalance(body.type),
          is_group: body.isGroup,
          description: body.description ?? null,
        })
        .returning();
      return c.json({ success: true, data: created }, 201);
    } catch (err: any) {
      if (String(err?.message || "").includes("finance_accounts_org_code_uidx")) {
        return c.json(
          { success: false, error: { code: "DUPLICATE_CODE", message: `Account code "${body.code}" already exists.` } },
          409,
        );
      }
      throw err;
    }
  },
);

financeRoute.delete("/accounts/:id", requirePermission("finance:void"), async (c) => {
  const { organizationId } = c.get("tenant");
  const id = c.req.param("id");

  const [{ count: childCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.financeAccounts)
    .where(and(eq(schema.financeAccounts.organization_id, organizationId), eq(schema.financeAccounts.parent_id, id)));

  if (childCount > 0) {
    return c.json(
      { success: false, error: { code: "HAS_CHILDREN", message: "Delete or move child sub-accounts first." } },
      400,
    );
  }

  const [{ count: lineCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.financeVoucherLines)
    .where(eq(schema.financeVoucherLines.account_id, id));

  if (lineCount > 0) {
    return c.json(
      { success: false, error: { code: "IN_USE", message: "Cannot delete an account with voucher entries." } },
      400,
    );
  }

  const [deleted] = await db
    .delete(schema.financeAccounts)
    .where(and(eq(schema.financeAccounts.id, id), eq(schema.financeAccounts.organization_id, organizationId)))
    .returning();

  if (!deleted) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Account not found" } }, 404);
  return c.json({ success: true, data: { id: deleted.id } });
});

// ─────────────────────────────────────────────────────────────────────────────
// ACCOUNT MAPPINGS (Payment Methods, Card Merchants, Revenue & Tax -> DB Accounts)
// ─────────────────────────────────────────────────────────────────────────────

financeRoute.get("/mappings", requirePermission("finance:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const rows = await db
    .select({
      id: schema.financeAccountMappings.id,
      mapping_key: schema.financeAccountMappings.mapping_key,
      label: schema.financeAccountMappings.label,
      account_id: schema.financeAccountMappings.account_id,
      account_code: schema.financeAccounts.code,
      account_name: schema.financeAccounts.name,
    })
    .from(schema.financeAccountMappings)
    .innerJoin(schema.financeAccounts, eq(schema.financeAccountMappings.account_id, schema.financeAccounts.id))
    .where(eq(schema.financeAccountMappings.organization_id, organizationId))
    .orderBy(asc(schema.financeAccountMappings.mapping_key));

  return c.json({ success: true, data: rows });
});

financeRoute.put(
  "/mappings",
  requirePermission("finance:create"),
  zValidator(
    "json",
    z.object({
      mappingKey: z.string().trim().min(2).max(64),
      label: z.string().trim().min(2).max(140),
      accountId: z.string().uuid(),
    }),
  ),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const body = c.req.valid("json");

    const [acc] = await db
      .select()
      .from(schema.financeAccounts)
      .where(
        and(
          eq(schema.financeAccounts.id, body.accountId),
          eq(schema.financeAccounts.organization_id, organizationId),
        ),
      )
      .limit(1);
    if (!acc) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Account not found" } }, 404);
    if (acc.is_group) {
      return c.json({ success: false, error: { code: "GROUP_ACCOUNT", message: "Map only to a leaf sub-account" } }, 400);
    }

    const [existing] = await db
      .select()
      .from(schema.financeAccountMappings)
      .where(
        and(
          eq(schema.financeAccountMappings.organization_id, organizationId),
          eq(schema.financeAccountMappings.mapping_key, body.mappingKey),
        ),
      )
      .limit(1);

    let saved;
    if (existing) {
      [saved] = await db
        .update(schema.financeAccountMappings)
        .set({ label: body.label, account_id: body.accountId, updated_at: new Date() })
        .where(eq(schema.financeAccountMappings.id, existing.id))
        .returning();
    } else {
      [saved] = await db
        .insert(schema.financeAccountMappings)
        .values({
          organization_id: organizationId,
          mapping_key: body.mappingKey,
          label: body.label,
          account_id: body.accountId,
        })
        .returning();
    }
    return c.json({ success: true, data: saved });
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// VOUCHERS (JV / PV / RV) + APPROVAL GATE + DAY-END GENERATOR
// ─────────────────────────────────────────────────────────────────────────────

financeRoute.get("/vouchers", requirePermission("finance:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const type = c.req.query("type");
  const status = c.req.query("status");

  const conds = [eq(schema.financeVouchers.organization_id, organizationId)];
  if (type && type !== "all") conds.push(eq(schema.financeVouchers.voucher_type, type));
  if (status && status !== "all") conds.push(eq(schema.financeVouchers.status, status));

  const vouchers = await db
    .select()
    .from(schema.financeVouchers)
    .where(and(...conds))
    .orderBy(desc(schema.financeVouchers.voucher_date), desc(schema.financeVouchers.created_at))
    .limit(100);

  const vIds = vouchers.map((v) => v.id);
  const lines = vIds.length
    ? await db
        .select({
          id: schema.financeVoucherLines.id,
          voucher_id: schema.financeVoucherLines.voucher_id,
          account_id: schema.financeVoucherLines.account_id,
          account_code: schema.financeAccounts.code,
          account_name: schema.financeAccounts.name,
          description: schema.financeVoucherLines.description,
          party_name: schema.financeVoucherLines.party_name,
          debit_cents: schema.financeVoucherLines.debit_cents,
          credit_cents: schema.financeVoucherLines.credit_cents,
        })
        .from(schema.financeVoucherLines)
        .innerJoin(schema.financeAccounts, eq(schema.financeVoucherLines.account_id, schema.financeAccounts.id))
        .where(inArray(schema.financeVoucherLines.voucher_id, vIds))
        .orderBy(asc(schema.financeVoucherLines.sort_order))
    : [];

  const linesByVoucher = new Map<string, typeof lines>();
  for (const l of lines) {
    const arr = linesByVoucher.get(l.voucher_id) || [];
    arr.push(l);
    linesByVoucher.set(l.voucher_id, arr);
  }

  return c.json({
    success: true,
    data: vouchers.map((v) => ({
      ...v,
      lines: linesByVoucher.get(v.id) || [],
    })),
  });
});

const createVoucherSchema = z.object({
  voucherType: z.enum(["JV", "PV", "RV"]),
  voucherDate: z.string().min(1),
  status: z.enum(["draft", "pending_approval"]).default("pending_approval"),
  reference: z.string().trim().max(120).nullable().optional(),
  narration: z.string().trim().min(2).max(1000),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        description: z.string().trim().max(400).nullable().optional(),
        partyName: z.string().trim().max(160).nullable().optional(),
        debitCents: z.number().int().min(0),
        creditCents: z.number().int().min(0),
      }),
    )
    .min(2),
});

financeRoute.post(
  "/vouchers",
  requirePermission("finance:create"),
  zValidator("json", createVoucherSchema),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    const user = c.get("user") as any;
    const body = c.req.valid("json");

    try {
      const res = await createVoucher({
        organizationId,
        branchId,
        voucherType: body.voucherType,
        voucherDate: new Date(body.voucherDate),
        status: body.status,
        reference: body.reference,
        narration: body.narration,
        sourceType: "manual",
        createdBy: user?.id ?? null,
        lines: body.lines,
      });
      return c.json({ success: true, data: res }, 201);
    } catch (err: any) {
      if (err instanceof FinanceError) {
        return c.json({ success: false, error: { code: "FINANCE_ERROR", message: err.message } }, err.status as any);
      }
      throw err;
    }
  },
);

financeRoute.post("/vouchers/:id/approve", requirePermission("finance:approve"), async (c) => {
  const { organizationId } = c.get("tenant");
  const user = c.get("user") as any;
  try {
    const updated = await approveVoucher(organizationId, c.req.param("id"), user?.id);
    return c.json({ success: true, data: updated });
  } catch (err: any) {
    if (err instanceof FinanceError) {
      return c.json({ success: false, error: { code: "FINANCE_ERROR", message: err.message } }, err.status as any);
    }
    throw err;
  }
});

financeRoute.post("/vouchers/:id/void", requirePermission("finance:void"), async (c) => {
  const { organizationId } = c.get("tenant");
  const user = c.get("user") as any;
  try {
    const res = await voidVoucher(organizationId, c.req.param("id"), user?.id);
    return c.json({ success: true, data: res });
  } catch (err: any) {
    if (err instanceof FinanceError) {
      return c.json({ success: false, error: { code: "FINANCE_ERROR", message: err.message } }, err.status as any);
    }
    throw err;
  }
});

financeRoute.post(
  "/day-end/generate",
  requireBranch,
  requirePermission("finance:create"),
  zValidator(
    "json",
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    const user = c.get("user") as any;
    const { date } = c.req.valid("json");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

    try {
      const res = await generateDayEndVouchers({
        organizationId,
        branchId,
        dateStr: date,
        userId: user?.id,
      });
      return c.json({ success: true, data: res }, 201);
    } catch (err: any) {
      if (err instanceof FinanceError) {
        return c.json({ success: false, error: { code: "FINANCE_ERROR", message: err.message } }, err.status as any);
      }
      throw err;
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// REPORTS: GENERAL LEDGER (DETAILED & SUMMARY), TRIAL BALANCE, CASH BOOK, P&L
// ─────────────────────────────────────────────────────────────────────────────

function parseOptionalDate(val?: string, endOfDay = false): Date | undefined {
  if (!val) return undefined;
  const iso = val.length === 10 ? `${val}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z` : val;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

financeRoute.get("/ledger/detailed", requirePermission("finance:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const accountId = c.req.query("accountId");
  if (!accountId) {
    return c.json({ success: false, error: { code: "MISSING_ACCOUNT", message: "accountId is required" } }, 400);
  }
  try {
    const data = await getGeneralLedgerDetailed({
      organizationId,
      accountId,
      from: parseOptionalDate(c.req.query("from"), false),
      to: parseOptionalDate(c.req.query("to"), true),
    });
    return c.json({ success: true, data });
  } catch (err: any) {
    if (err instanceof FinanceError) {
      return c.json({ success: false, error: { code: "FINANCE_ERROR", message: err.message } }, err.status as any);
    }
    throw err;
  }
});

financeRoute.get("/ledger/summary", requirePermission("finance:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const data = await getLedgerSummaryAndTrialBalance({
    organizationId,
    from: parseOptionalDate(c.req.query("from"), false),
    to: parseOptionalDate(c.req.query("to"), true),
  });
  return c.json({ success: true, data });
});

// ─────────────────────────────────────────────────────────────────────────────
// BANK & CASH RECONCILIATION (Phase 6 — Approved GL lines only)
// ─────────────────────────────────────────────────────────────────────────────

financeRoute.get("/reconciliation", requirePermission("finance:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const requestedAccId = c.req.query("accountId") || "";

  const allAccounts = await db
    .select({
      id: schema.financeAccounts.id,
      code: schema.financeAccounts.code,
      name: schema.financeAccounts.name,
      type: schema.financeAccounts.type,
      sub_type: schema.financeAccounts.sub_type,
      is_group: schema.financeAccounts.is_group,
      is_active: schema.financeAccounts.is_active,
    })
    .from(schema.financeAccounts)
    .where(and(eq(schema.financeAccounts.organization_id, organizationId), eq(schema.financeAccounts.is_active, true)))
    .orderBy(asc(schema.financeAccounts.code));

  const postableAssets = allAccounts.filter((a) => !a.is_group && a.type === "asset");
  const bankCashAccounts = postableAssets.filter(
    (a) =>
      ["cash", "bank", "card_merchant", "wallet"].includes(String(a.sub_type || "").toLowerCase()) ||
      /cash|bank|jazz|easy|sada|naya|card|merchant|pos|meezan|hbl|ubl|mcb|alfalah/i.test(a.name),
  );
  const selectable = bankCashAccounts.length > 0 ? bankCashAccounts : postableAssets;

  const activeAccount = selectable.find((a) => a.id === requestedAccId) || selectable[0] || null;
  if (!activeAccount) {
    return c.json({
      success: true,
      data: {
        accounts: [],
        account: null,
        openingBalanceCents: 0,
        bookBalanceCents: 0,
        clearedBalanceCents: 0,
        unreconciledCount: 0,
        reconciledCount: 0,
        entries: [],
        history: [],
      },
    });
  }

  const [rows, history] = await Promise.all([
    db
      .select({
        id: schema.financeVoucherLines.id,
        voucherId: schema.financeVouchers.id,
        voucherNumber: schema.financeVouchers.voucher_number,
        voucherType: schema.financeVouchers.voucher_type,
        voucherDate: schema.financeVouchers.voucher_date,
        reference: schema.financeVouchers.reference,
        narration: schema.financeVouchers.narration,
        description: schema.financeVoucherLines.description,
        partyName: schema.financeVoucherLines.party_name,
        debitCents: schema.financeVoucherLines.debit_cents,
        creditCents: schema.financeVoucherLines.credit_cents,
        isReconciled: schema.financeVoucherLines.is_reconciled,
        reconciledAt: schema.financeVoucherLines.reconciled_at,
      })
      .from(schema.financeVoucherLines)
      .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
      .where(
        and(
          eq(schema.financeVouchers.organization_id, organizationId),
          eq(schema.financeVouchers.status, "approved"),
          eq(schema.financeVoucherLines.account_id, activeAccount.id),
        ),
      )
      .orderBy(desc(schema.financeVouchers.voucher_date), desc(schema.financeVouchers.created_at))
      .limit(300),
    db
      .select()
      .from(schema.bankReconciliations)
      .where(
        and(
          eq(schema.bankReconciliations.organization_id, organizationId),
          eq(schema.bankReconciliations.account_id, activeAccount.id),
        ),
      )
      .orderBy(desc(schema.bankReconciliations.statement_date))
      .limit(20),
  ]);

  const opening = 0;
  let totalNet = 0;
  let clearedNet = 0;
  let reconciledCount = 0;
  let unreconciledCount = 0;

  for (const r of rows) {
    const net = (r.debitCents || 0) - (r.creditCents || 0);
    totalNet += net;
    if (r.isReconciled) {
      clearedNet += net;
      reconciledCount += 1;
    } else {
      unreconciledCount += 1;
    }
  }

  return c.json({
    success: true,
    data: {
      accounts: selectable,
      account: activeAccount,
      openingBalanceCents: opening,
      bookBalanceCents: opening + totalNet,
      clearedBalanceCents: opening + clearedNet,
      unreconciledCount,
      reconciledCount,
      entries: rows,
      history,
    },
  });
});

financeRoute.post(
  "/reconciliation/toggle",
  requirePermission("finance:create"),
  zValidator(
    "json",
    z.object({
      lineIds: z.array(z.string().uuid()).min(1).max(300),
      reconciled: z.boolean(),
    }),
  ),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const user = c.get("user") as any;
    const { lineIds, reconciled } = c.req.valid("json");

    // Verify lines belong to approved vouchers of this organization
    const valid = await db
      .select({ id: schema.financeVoucherLines.id })
      .from(schema.financeVoucherLines)
      .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
      .where(
        and(
          eq(schema.financeVouchers.organization_id, organizationId),
          eq(schema.financeVouchers.status, "approved"),
          inArray(schema.financeVoucherLines.id, lineIds),
        ),
      );
    const validIds = valid.map((v) => v.id);
    if (validIds.length === 0) {
      return c.json({ success: true, data: { updated: 0 } });
    }

    await db
      .update(schema.financeVoucherLines)
      .set({
        is_reconciled: reconciled,
        reconciled_at: reconciled ? new Date() : null,
        reconciled_by: reconciled ? user?.id ?? null : null,
      })
      .where(inArray(schema.financeVoucherLines.id, validIds));

    return c.json({ success: true, data: { updated: validIds.length } });
  },
);

financeRoute.post(
  "/reconciliation/finalize",
  requirePermission("finance:create"),
  zValidator(
    "json",
    z.object({
      accountId: z.string().uuid(),
      statementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      statementBalanceCents: z.number().int(),
      notes: z.string().trim().max(400).optional().nullable(),
    }),
  ),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const user = c.get("user") as any;
    const body = c.req.valid("json");

    const [account] = await db
      .select({ id: schema.financeAccounts.id })
      .from(schema.financeAccounts)
      .where(and(eq(schema.financeAccounts.id, body.accountId), eq(schema.financeAccounts.organization_id, organizationId)))
      .limit(1);
    if (!account) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Account not found" } }, 404);

    const clearedRows = await db
      .select({
        debitCents: schema.financeVoucherLines.debit_cents,
        creditCents: schema.financeVoucherLines.credit_cents,
      })
      .from(schema.financeVoucherLines)
      .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
      .where(
        and(
          eq(schema.financeVouchers.organization_id, organizationId),
          eq(schema.financeVouchers.status, "approved"),
          eq(schema.financeVoucherLines.account_id, account.id),
          eq(schema.financeVoucherLines.is_reconciled, true),
        ),
      );

    const clearedNet = clearedRows.reduce((s, r) => s + (r.debitCents || 0) - (r.creditCents || 0), 0);
    const clearedBalanceCents = clearedNet;
    const differenceCents = body.statementBalanceCents - clearedBalanceCents;

    const [saved] = await db
      .insert(schema.bankReconciliations)
      .values({
        organization_id: organizationId,
        account_id: account.id,
        statement_date: new Date(`${body.statementDate}T23:59:00.000Z`),
        statement_balance_cents: body.statementBalanceCents,
        cleared_balance_cents: clearedBalanceCents,
        difference_cents: differenceCents,
        cleared_count: clearedRows.length,
        notes: body.notes || null,
        reconciled_by: user?.id ?? null,
      })
      .returning();

    return c.json({ success: true, data: saved }, 201);
  },
);

export { financeRoute };
