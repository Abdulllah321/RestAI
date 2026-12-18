import { and, asc, desc, eq, gte, inArray, lt, lte, ne, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";

export class FinanceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function defaultNormalBalance(type: string): "debit" | "credit" {
  return type === "asset" || type === "expense" ? "debit" : "credit";
}

function signedBalance(normalBalance: string, debit: number, credit: number): number {
  return normalBalance === "debit" ? debit - credit : credit - debit;
}

/**
 * Optional 1-click starter Chart of Accounts template saved directly into PostgreSQL
 * (100% editable, hierarchical, and customizable afterward).
 */
export async function seedStarterCoa(organizationId: string) {
  const existing = await db
    .select({ id: schema.financeAccounts.id })
    .from(schema.financeAccounts)
    .where(eq(schema.financeAccounts.organization_id, organizationId))
    .limit(1);

  if (existing.length > 0) {
    throw new FinanceError("Chart of Accounts already has accounts. Add sub-accounts manually instead.", 409);
  }

  const insertAcc = async (p: {
    code: string;
    name: string;
    type: string;
    sub_type?: string;
    parent_id?: string | null;
    is_group?: boolean;
    description?: string;
  }) => {
    const [row] = await db
      .insert(schema.financeAccounts)
      .values({
        organization_id: organizationId,
        parent_id: p.parent_id ?? null,
        code: p.code,
        name: p.name,
        type: p.type,
        sub_type: p.sub_type ?? null,
        normal_balance: defaultNormalBalance(p.type),
        is_group: Boolean(p.is_group),
        description: p.description ?? null,
      })
      .returning();
    return row;
  };

  // Level 1: Root Account Groups
  const assets = await insertAcc({ code: "1000", name: "Assets", type: "asset", is_group: true });
  const liabilities = await insertAcc({ code: "2000", name: "Liabilities", type: "liability", is_group: true });
  const equity = await insertAcc({ code: "3000", name: "Equity", type: "equity", is_group: true });
  const revenue = await insertAcc({ code: "4000", name: "Revenue", type: "revenue", is_group: true });
  const cogs = await insertAcc({ code: "5000", name: "Cost of Goods Sold", type: "expense", is_group: true });
  const expenses = await insertAcc({ code: "6000", name: "Operating Expenses", type: "expense", is_group: true });

  // Level 2 & 3: Assets -> Cash & Bank Hierarchy
  const cashAndBanks = await insertAcc({
    code: "1100",
    name: "Cash & Bank Accounts",
    type: "asset",
    parent_id: assets.id,
    is_group: true,
  });
  const cashInHand = await insertAcc({
    code: "1110",
    name: "Cash in Hand (POS Register)",
    type: "asset",
    sub_type: "cash",
    parent_id: cashAndBanks.id,
  });
  const banksGroup = await insertAcc({
    code: "1120",
    name: "Bank Accounts",
    type: "asset",
    parent_id: cashAndBanks.id,
    is_group: true,
  });
  const bankPrimary = await insertAcc({
    code: "1121",
    name: "Bank of America — Operating Checking",
    type: "asset",
    sub_type: "bank",
    parent_id: banksGroup.id,
  });
  const cardMerchant = await insertAcc({
    code: "1122",
    name: "Card Merchant Settlement (POS Terminal)",
    type: "asset",
    sub_type: "card_merchant",
    parent_id: banksGroup.id,
  });
  const walletBank = await insertAcc({
    code: "1123",
    name: "Digital Wallets (Zelle / Transfer)",
    type: "asset",
    sub_type: "bank",
    parent_id: banksGroup.id,
  });
  await insertAcc({
    code: "1200",
    name: "Accounts Receivable (Events & Clients)",
    type: "asset",
    sub_type: "receivable",
    parent_id: assets.id,
  });
  const inventoryAsset = await insertAcc({
    code: "1300",
    name: "Kitchen & Food Inventory",
    type: "asset",
    sub_type: "inventory",
    parent_id: assets.id,
  });

  // Liabilities
  await insertAcc({
    code: "2100",
    name: "Accounts Payable (Suppliers & Vendors)",
    type: "liability",
    sub_type: "payable",
    parent_id: liabilities.id,
  });
  const salesTax = await insertAcc({
    code: "2200",
    name: "Sales Tax / GST Payable",
    type: "liability",
    sub_type: "tax_payable",
    parent_id: liabilities.id,
  });
  await insertAcc({
    code: "2300",
    name: "Event Customer Deposits (Unearned)",
    type: "liability",
    sub_type: "unearned_deposit",
    parent_id: liabilities.id,
  });

  // Equity
  await insertAcc({
    code: "3100",
    name: "Owner's Capital",
    type: "equity",
    parent_id: equity.id,
  });

  // Revenue
  const posSales = await insertAcc({
    code: "4100",
    name: "POS & Online Food Sales",
    type: "revenue",
    sub_type: "sales",
    parent_id: revenue.id,
  });
  const eventRevenue = await insertAcc({
    code: "4200",
    name: "Events & Catering Revenue",
    type: "revenue",
    sub_type: "catering_revenue",
    parent_id: revenue.id,
  });

  // COGS & Operating Expenses
  const foodCogs = await insertAcc({
    code: "5100",
    name: "Food & Raw Ingredients COGS",
    type: "expense",
    sub_type: "cogs",
    parent_id: cogs.id,
  });
  await insertAcc({
    code: "6100",
    name: "Staff Salaries & Wages",
    type: "expense",
    sub_type: "operating_expense",
    parent_id: expenses.id,
  });
  await insertAcc({
    code: "6200",
    name: "Rider & Delivery Payouts",
    type: "expense",
    sub_type: "operating_expense",
    parent_id: expenses.id,
  });
  await insertAcc({
    code: "6300",
    name: "Catering Crew & Vendor Payouts",
    type: "expense",
    sub_type: "operating_expense",
    parent_id: expenses.id,
  });
  await insertAcc({
    code: "6400",
    name: "Rent, Gas & Utilities",
    type: "expense",
    sub_type: "operating_expense",
    parent_id: expenses.id,
  });

  // Seed default DB-driven Account Mappings (all customizable in UI!)
  const defaultMappings = [
    { key: "payment:cash", label: "POS / Event Cash Payments", account_id: cashInHand.id },
    { key: "payment:card", label: "Card Merchant Settlements", account_id: cardMerchant.id },
    { key: "payment:transfer", label: "Bank Transfer Payments", account_id: bankPrimary.id },
    { key: "payment:zelle", label: "Zelle / Digital Wallet Payments", account_id: walletBank.id },
    { key: "payment:yape", label: "Yape / Mobile Wallet Payments", account_id: walletBank.id },
    { key: "payment:plin", label: "Plin / Mobile Wallet Payments", account_id: walletBank.id },
    { key: "revenue:pos_sales", label: "POS & Online Food Sales Revenue", account_id: posSales.id },
    { key: "revenue:events", label: "Events & Catering Revenue", account_id: eventRevenue.id },
    { key: "liability:sales_tax", label: "Sales Tax / GST Payable", account_id: salesTax.id },
    { key: "asset:inventory", label: "Kitchen Inventory Asset", account_id: inventoryAsset.id },
    { key: "expense:cogs", label: "Food COGS Expense", account_id: foodCogs.id },
  ];

  for (const m of defaultMappings) {
    await db
      .insert(schema.financeAccountMappings)
      .values({
        organization_id: organizationId,
        mapping_key: m.key,
        label: m.label,
        account_id: m.account_id,
      })
      .onConflictDoNothing();
  }

  return { seeded: true };
}

/**
 * Lists all DB accounts with live balances computed STRICTLY from approved vouchers,
 * plus recursive rollup totals for parent group accounts.
 */
export async function listAccountsWithBalances(organizationId: string) {
  const accounts = await db
    .select()
    .from(schema.financeAccounts)
    .where(eq(schema.financeAccounts.organization_id, organizationId))
    .orderBy(asc(schema.financeAccounts.code));

  const totals = await db
    .select({
      account_id: schema.financeVoucherLines.account_id,
      debit: sql<number>`coalesce(sum(${schema.financeVoucherLines.debit_cents}), 0)::int`,
      credit: sql<number>`coalesce(sum(${schema.financeVoucherLines.credit_cents}), 0)::int`,
    })
    .from(schema.financeVoucherLines)
    .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
    .where(
      and(
        eq(schema.financeVouchers.organization_id, organizationId),
        eq(schema.financeVouchers.status, "approved"),
      ),
    )
    .groupBy(schema.financeVoucherLines.account_id);

  const directByAcc = new Map(totals.map((t) => [t.account_id, { debit: t.debit, credit: t.credit }]));
  const childrenByParent = new Map<string, string[]>();
  const byId = new Map(accounts.map((a) => [a.id, a]));

  for (const a of accounts) {
    if (a.parent_id) {
      const arr = childrenByParent.get(a.parent_id) || [];
      arr.push(a.id);
      childrenByParent.set(a.parent_id, arr);
    }
  }

  const rollupCache = new Map<string, { debit: number; credit: number }>();
  const computeRollup = (id: string, visited = new Set<string>()): { debit: number; credit: number } => {
    if (rollupCache.has(id)) return rollupCache.get(id)!;
    if (visited.has(id)) return { debit: 0, credit: 0 };
    visited.add(id);

    const direct = directByAcc.get(id) || { debit: 0, credit: 0 };
    let debit = direct.debit;
    let credit = direct.credit;
    for (const childId of childrenByParent.get(id) || []) {
      const sub = computeRollup(childId, visited);
      debit += sub.debit;
      credit += sub.credit;
    }
    const res = { debit, credit };
    rollupCache.set(id, res);
    return res;
  };

  return accounts.map((a) => {
    const r = computeRollup(a.id);
    const parent = a.parent_id ? byId.get(a.parent_id) : null;
    return {
      ...a,
      parent_code: parent?.code ?? null,
      parent_name: parent?.name ?? null,
      debit_cents: r.debit,
      credit_cents: r.credit,
      balance_cents: signedBalance(a.normal_balance, r.debit, r.credit),
    };
  });
}

async function nextVoucherNumber(organizationId: string, type: "JV" | "PV" | "RV"): Promise<string> {
  const yy = String(new Date().getFullYear()).slice(-2);
  const prefix = `${type}-${yy}-`;
  const existing = await db
    .select({ num: schema.financeVouchers.voucher_number })
    .from(schema.financeVouchers)
    .where(
      and(
        eq(schema.financeVouchers.organization_id, organizationId),
        eq(schema.financeVouchers.voucher_type, type),
      ),
    )
    .orderBy(desc(schema.financeVouchers.created_at))
    .limit(1);

  let seq = 1;
  if (existing[0]?.num?.startsWith(prefix)) {
    const parsed = parseInt(existing[0].num.slice(prefix.length), 10);
    if (Number.isFinite(parsed)) seq = parsed + 1;
  } else {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.financeVouchers)
      .where(
        and(
          eq(schema.financeVouchers.organization_id, organizationId),
          eq(schema.financeVouchers.voucher_type, type),
        ),
      );
    seq = (count || 0) + 1;
  }
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

export async function createVoucher(params: {
  organizationId: string;
  branchId?: string | null;
  voucherType: "JV" | "PV" | "RV";
  voucherDate: Date;
  status?: "draft" | "pending_approval";
  reference?: string | null;
  narration: string;
  sourceType?: string;
  sourceKey?: string | null;
  createdBy?: string | null;
  lines: Array<{
    accountId: string;
    description?: string | null;
    partyName?: string | null;
    debitCents: number;
    creditCents: number;
  }>;
}) {
  if (!params.lines || params.lines.length < 2) {
    throw new FinanceError("A voucher requires at least 2 balanced lines (Debit & Credit).");
  }

  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of params.lines) {
    if (line.debitCents < 0 || line.creditCents < 0) {
      throw new FinanceError("Debit and credit amounts must be non-negative.");
    }
    if (line.debitCents === 0 && line.creditCents === 0) {
      throw new FinanceError("Each voucher line must have either a debit or credit amount.");
    }
    if (line.debitCents > 0 && line.creditCents > 0) {
      throw new FinanceError("A single line cannot have both debit and credit values.");
    }
    totalDebit += line.debitCents;
    totalCredit += line.creditCents;
  }

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new FinanceError(
      `Voucher is unbalanced: Debits ($${(totalDebit / 100).toFixed(2)}) != Credits ($${(totalCredit / 100).toFixed(2)}).`,
    );
  }

  // Verify every account exists in this org and is a postable leaf account (is_group = false)
  const accIds = [...new Set(params.lines.map((l) => l.accountId))];
  const accRows = await db
    .select()
    .from(schema.financeAccounts)
    .where(
      and(
        eq(schema.financeAccounts.organization_id, params.organizationId),
        inArray(schema.financeAccounts.id, accIds),
      ),
    );
  const accMap = new Map(accRows.map((a) => [a.id, a]));
  for (const id of accIds) {
    const a = accMap.get(id);
    if (!a) throw new FinanceError("One or more selected accounts do not exist in your Chart of Accounts.");
    if (a.is_group) {
      throw new FinanceError(`Account "${a.code} ${a.name}" is a Group account. Post only to leaf sub-accounts.`);
    }
  }

  const voucherNumber = await nextVoucherNumber(params.organizationId, params.voucherType);

  const [created] = await db
    .insert(schema.financeVouchers)
    .values({
      organization_id: params.organizationId,
      branch_id: params.branchId ?? null,
      voucher_number: voucherNumber,
      voucher_type: params.voucherType,
      voucher_date: params.voucherDate,
      status: params.status || "pending_approval",
      reference: params.reference ?? null,
      narration: params.narration,
      source_type: params.sourceType || "manual",
      source_key: params.sourceKey ?? null,
      total_debit_cents: totalDebit,
      total_credit_cents: totalCredit,
      created_by: params.createdBy ?? null,
    })
    .returning();

  const insertedLines = await db
    .insert(schema.financeVoucherLines)
    .values(
      params.lines.map((l, idx) => ({
        voucher_id: created.id,
        account_id: l.accountId,
        description: l.description ?? null,
        party_name: l.partyName ?? null,
        debit_cents: l.debitCents,
        credit_cents: l.creditCents,
        sort_order: idx,
      })),
    )
    .returning();

  return { voucher: created, lines: insertedLines };
}

export async function approveVoucher(organizationId: string, voucherId: string, userId: string) {
  const [v] = await db
    .select()
    .from(schema.financeVouchers)
    .where(and(eq(schema.financeVouchers.id, voucherId), eq(schema.financeVouchers.organization_id, organizationId)))
    .limit(1);

  if (!v) throw new FinanceError("Voucher not found", 404);
  if (v.status === "approved") return v;
  if (v.status === "voided") throw new FinanceError("Cannot approve a voided voucher");

  const [updated] = await db
    .update(schema.financeVouchers)
    .set({
      status: "approved",
      approved_by: userId,
      approved_at: new Date(),
      updated_at: new Date(),
    })
    .where(eq(schema.financeVouchers.id, v.id))
    .returning();

  return updated;
}

export async function voidVoucher(organizationId: string, voucherId: string, userId: string) {
  const [v] = await db
    .select()
    .from(schema.financeVouchers)
    .where(and(eq(schema.financeVouchers.id, voucherId), eq(schema.financeVouchers.organization_id, organizationId)))
    .limit(1);

  if (!v) throw new FinanceError("Voucher not found", 404);
  if (v.status === "voided") throw new FinanceError("Voucher is already voided");

  const wasApproved = v.status === "approved";

  await db
    .update(schema.financeVouchers)
    .set({
      status: "voided",
      voided_by: userId,
      voided_at: new Date(),
      updated_at: new Date(),
    })
    .where(eq(schema.financeVouchers.id, v.id));

  // If already posted to GL, create an immutable reversing JV and approve it
  if (wasApproved) {
    const origLines = await db
      .select()
      .from(schema.financeVoucherLines)
      .where(eq(schema.financeVoucherLines.voucher_id, v.id));

    const rev = await createVoucher({
      organizationId,
      branchId: v.branch_id,
      voucherType: "JV",
      voucherDate: new Date(),
      status: "pending_approval",
      reference: `REV-${v.voucher_number}`,
      narration: `Reversal of voided voucher ${v.voucher_number}: ${v.narration}`,
      sourceType: "reversal",
      createdBy: userId,
      lines: origLines.map((l) => ({
        accountId: l.account_id,
        description: `Reversal: ${l.description || ""}`.trim(),
        partyName: l.party_name,
        debitCents: l.credit_cents,
        creditCents: l.debit_cents,
      })),
    });

    await db
      .update(schema.financeVouchers)
      .set({
        status: "approved",
        approved_by: userId,
        approved_at: new Date(),
        reversed_voucher_id: v.id,
      })
      .where(eq(schema.financeVouchers.id, rev.voucher.id));

    return { voided: v.id, reversalVoucher: rev.voucher };
  }

  return { voided: v.id, reversalVoucher: null };
}

/**
 * Day-End Batch Voucher Generator:
 * Reads completed POS Payments (grouped by payment method -> mapped Bank/Card Merchant/Cash account)
 * and Event Payments for the selected date, creating balanced `pending_approval` Vouchers.
 * NOTHING enters the GL until an accountant approves these vouchers!
 */
export async function generateDayEndVouchers(params: {
  organizationId: string;
  branchId: string;
  dateStr: string; // YYYY-MM-DD
  userId: string;
}) {
  const dayStart = new Date(`${params.dateStr}T00:00:00.000Z`);
  const dayEnd = new Date(`${params.dateStr}T23:59:59.999Z`);
  if (Number.isNaN(dayStart.getTime())) {
    throw new FinanceError("Invalid date format. Expected YYYY-MM-DD.");
  }

  const mappings = await db
    .select()
    .from(schema.financeAccountMappings)
    .where(eq(schema.financeAccountMappings.organization_id, params.organizationId));

  const mapByKey = new Map(mappings.map((m) => [m.mapping_key, m.account_id]));

  const createdVouchers: Array<{ id: string; voucher_number: string; voucher_type: string; total_debit_cents: number }> = [];
  const skipped: string[] = [];

  // 1. POS & Online Sales Day-End RV (grouped by payment method -> specific bank/merchant/cash account)
  const salesKey = `day_end_sales:${params.branchId}:${params.dateStr}`;
  const existingSales = await db
    .select({ id: schema.financeVouchers.id })
    .from(schema.financeVouchers)
    .where(
      and(
        eq(schema.financeVouchers.organization_id, params.organizationId),
        eq(schema.financeVouchers.source_key, salesKey),
        ne(schema.financeVouchers.status, "voided"),
      ),
    )
    .limit(1);

  if (existingSales.length > 0) {
    skipped.push(`POS Sales voucher already generated for ${params.dateStr}`);
  } else {
    const payRows = await db
      .select({
        amount: schema.payments.amount,
        method: schema.payments.method,
        orderTax: schema.orders.tax,
        orderTotal: schema.orders.total,
      })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.order_id, schema.orders.id))
      .where(
        and(
          eq(schema.orders.organization_id, params.organizationId),
          eq(schema.orders.branch_id, params.branchId),
          eq(schema.payments.status, "completed"),
          gte(schema.payments.created_at, dayStart),
          lte(schema.payments.created_at, dayEnd),
        ),
      );

    if (payRows.length > 0) {
      const salesRevAcc = mapByKey.get("revenue:pos_sales");
      const taxAcc = mapByKey.get("liability:sales_tax");
      const fallbackCashAcc = mapByKey.get("payment:cash");

      if (!salesRevAcc || !fallbackCashAcc) {
        throw new FinanceError(
          "Configure Account Mappings first (at minimum 'payment:cash' and 'revenue:pos_sales', or seed the Starter COA).",
        );
      }

      const byMethod = new Map<string, number>();
      let totalCollected = 0;
      let totalTax = 0;

      for (const p of payRows) {
        const mKey = (p.method || "cash").toLowerCase();
        byMethod.set(mKey, (byMethod.get(mKey) || 0) + p.amount);
        totalCollected += p.amount;
        if (p.orderTotal > 0 && p.orderTax > 0) {
          totalTax += Math.round((p.amount / p.orderTotal) * p.orderTax);
        }
      }

      const netSales = Math.max(0, totalCollected - (taxAcc ? totalTax : 0));
      const lines: Array<{
        accountId: string;
        description: string;
        debitCents: number;
        creditCents: number;
      }> = [];

      // Debit each mapped payment method / bank / card merchant account
      for (const [method, cents] of byMethod.entries()) {
        if (cents <= 0) continue;
        const targetAcc = mapByKey.get(`payment:${method}`) || fallbackCashAcc;
        lines.push({
          accountId: targetAcc,
          description: `Day-End POS Receipts (${method.toUpperCase()}) — ${params.dateStr}`,
          debitCents: cents,
          creditCents: 0,
        });
      }

      if (netSales > 0) {
        lines.push({
          accountId: salesRevAcc,
          description: `Day-End POS & Online Food Sales — ${params.dateStr}`,
          debitCents: 0,
          creditCents: netSales,
        });
      }
      if (taxAcc && totalTax > 0) {
        lines.push({
          accountId: taxAcc,
          description: `Sales Tax Collected — ${params.dateStr}`,
          debitCents: 0,
          creditCents: totalTax,
        });
      }

      const res = await createVoucher({
        organizationId: params.organizationId,
        branchId: params.branchId,
        voucherType: "RV",
        voucherDate: dayEnd,
        status: "pending_approval",
        reference: `DAYEND-POS-${params.dateStr}`,
        narration: `Day-End POS & Online Sales Summary (${payRows.length} payments) for ${params.dateStr}`,
        sourceType: "day_end_sales",
        sourceKey: salesKey,
        createdBy: params.userId,
        lines,
      });
      createdVouchers.push({
        id: res.voucher.id,
        voucher_number: res.voucher.voucher_number,
        voucher_type: res.voucher.voucher_type,
        total_debit_cents: res.voucher.total_debit_cents,
      });
    } else {
      skipped.push(`No completed POS payments found on ${params.dateStr}`);
    }
  }

  // 2. Events & Catering Payments Day-End RV
  const eventsKey = `day_end_events:${params.branchId}:${params.dateStr}`;
  const existingEv = await db
    .select({ id: schema.financeVouchers.id })
    .from(schema.financeVouchers)
    .where(
      and(
        eq(schema.financeVouchers.organization_id, params.organizationId),
        eq(schema.financeVouchers.source_key, eventsKey),
        ne(schema.financeVouchers.status, "voided"),
      ),
    )
    .limit(1);

  if (existingEv.length > 0) {
    skipped.push(`Events voucher already generated for ${params.dateStr}`);
  } else {
    const evPays = await db
      .select({
        amount: schema.eventPayments.amount_cents,
        method: schema.eventPayments.method,
        eventNumber: schema.events.event_number,
        hostName: schema.events.host_name,
      })
      .from(schema.eventPayments)
      .innerJoin(schema.events, eq(schema.eventPayments.event_id, schema.events.id))
      .where(
        and(
          eq(schema.events.organization_id, params.organizationId),
          eq(schema.events.branch_id, params.branchId),
          gte(schema.eventPayments.paid_at, dayStart),
          lte(schema.eventPayments.paid_at, dayEnd),
        ),
      );

    if (evPays.length > 0) {
      const evRevAcc = mapByKey.get("revenue:events") || mapByKey.get("revenue:pos_sales");
      const fallbackCash = mapByKey.get("payment:cash");
      if (evRevAcc && fallbackCash) {
        const lines: Array<{
          accountId: string;
          description: string;
          partyName?: string;
          debitCents: number;
          creditCents: number;
        }> = [];
        let totalEv = 0;

        for (const ep of evPays) {
          const targetAcc = mapByKey.get(`payment:${(ep.method || "cash").toLowerCase()}`) || fallbackCash;
          lines.push({
            accountId: targetAcc,
            description: `Event Payment ${ep.eventNumber} (${ep.method})`,
            partyName: ep.hostName,
            debitCents: ep.amount,
            creditCents: 0,
          });
          totalEv += ep.amount;
        }
        lines.push({
          accountId: evRevAcc,
          description: `Day-End Events & Catering Receipts — ${params.dateStr}`,
          debitCents: 0,
          creditCents: totalEv,
        });

        const res = await createVoucher({
          organizationId: params.organizationId,
          branchId: params.branchId,
          voucherType: "RV",
          voucherDate: dayEnd,
          status: "pending_approval",
          reference: `DAYEND-EVT-${params.dateStr}`,
          narration: `Day-End Events & Catering Receipts (${evPays.length} payments) for ${params.dateStr}`,
          sourceType: "day_end_events",
          sourceKey: eventsKey,
          createdBy: params.userId,
          lines,
        });
        createdVouchers.push({
          id: res.voucher.id,
          voucher_number: res.voucher.voucher_number,
          voucher_type: res.voucher.voucher_type,
          total_debit_cents: res.voucher.total_debit_cents,
        });
      }
    } else {
      skipped.push(`No event payments found on ${params.dateStr}`);
    }
  }

  return { date: params.dateStr, created: createdVouchers, skipped };
}

/**
 * General Ledger — Detailed Mode (Single Account with Opening, Running & Closing Balance).
 * Strictly reads ONLY status = 'approved' vouchers!
 */
export async function getGeneralLedgerDetailed(params: {
  organizationId: string;
  accountId: string;
  from?: Date;
  to?: Date;
}) {
  const [account] = await db
    .select()
    .from(schema.financeAccounts)
    .where(
      and(
        eq(schema.financeAccounts.id, params.accountId),
        eq(schema.financeAccounts.organization_id, params.organizationId),
      ),
    )
    .limit(1);

  if (!account) throw new FinanceError("Account not found", 404);

  let openingBalanceCents = 0;
  if (params.from) {
    const [op] = await db
      .select({
        debit: sql<number>`coalesce(sum(${schema.financeVoucherLines.debit_cents}), 0)::int`,
        credit: sql<number>`coalesce(sum(${schema.financeVoucherLines.credit_cents}), 0)::int`,
      })
      .from(schema.financeVoucherLines)
      .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
      .where(
        and(
          eq(schema.financeVouchers.organization_id, params.organizationId),
          eq(schema.financeVouchers.status, "approved"),
          eq(schema.financeVoucherLines.account_id, account.id),
          lt(schema.financeVouchers.voucher_date, params.from),
        ),
      );
    openingBalanceCents = signedBalance(account.normal_balance, op?.debit || 0, op?.credit || 0);
  }

  const conds = [
    eq(schema.financeVouchers.organization_id, params.organizationId),
    eq(schema.financeVouchers.status, "approved"),
    eq(schema.financeVoucherLines.account_id, account.id),
  ];
  if (params.from) conds.push(gte(schema.financeVouchers.voucher_date, params.from));
  if (params.to) conds.push(lte(schema.financeVouchers.voucher_date, params.to));

  const rows = await db
    .select({
      lineId: schema.financeVoucherLines.id,
      voucherId: schema.financeVouchers.id,
      voucherNumber: schema.financeVouchers.voucher_number,
      voucherType: schema.financeVouchers.voucher_type,
      voucherDate: schema.financeVouchers.voucher_date,
      narration: schema.financeVouchers.narration,
      description: schema.financeVoucherLines.description,
      partyName: schema.financeVoucherLines.party_name,
      debitCents: schema.financeVoucherLines.debit_cents,
      creditCents: schema.financeVoucherLines.credit_cents,
    })
    .from(schema.financeVoucherLines)
    .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
    .where(and(...conds))
    .orderBy(asc(schema.financeVouchers.voucher_date), asc(schema.financeVouchers.created_at));

  let running = openingBalanceCents;
  let periodDebitCents = 0;
  let periodCreditCents = 0;

  const entries = rows.map((r) => {
    periodDebitCents += r.debitCents;
    periodCreditCents += r.creditCents;
    running += signedBalance(account.normal_balance, r.debitCents, r.creditCents);
    return {
      ...r,
      runningBalanceCents: running,
    };
  });

  return {
    account,
    openingBalanceCents,
    periodDebitCents,
    periodCreditCents,
    closingBalanceCents: running,
    entries,
  };
}

/**
 * General Ledger — Summary Mode + Trial Balance + Financial Statements (P&L & Balance Sheet).
 * Strictly reads ONLY status = 'approved' vouchers!
 */
export async function getLedgerSummaryAndTrialBalance(params: {
  organizationId: string;
  from?: Date;
  to?: Date;
}) {
  const accounts = await db
    .select()
    .from(schema.financeAccounts)
    .where(
      and(
        eq(schema.financeAccounts.organization_id, params.organizationId),
        eq(schema.financeAccounts.is_group, false),
      ),
    )
    .orderBy(asc(schema.financeAccounts.code));

  const openingMap = new Map<string, { debit: number; credit: number }>();
  if (params.from) {
    const opRows = await db
      .select({
        accountId: schema.financeVoucherLines.account_id,
        debit: sql<number>`coalesce(sum(${schema.financeVoucherLines.debit_cents}), 0)::int`,
        credit: sql<number>`coalesce(sum(${schema.financeVoucherLines.credit_cents}), 0)::int`,
      })
      .from(schema.financeVoucherLines)
      .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
      .where(
        and(
          eq(schema.financeVouchers.organization_id, params.organizationId),
          eq(schema.financeVouchers.status, "approved"),
          lt(schema.financeVouchers.voucher_date, params.from),
        ),
      )
      .groupBy(schema.financeVoucherLines.account_id);
    for (const r of opRows) openingMap.set(r.accountId, { debit: r.debit, credit: r.credit });
  }

  const periodConds = [
    eq(schema.financeVouchers.organization_id, params.organizationId),
    eq(schema.financeVouchers.status, "approved"),
  ];
  if (params.from) periodConds.push(gte(schema.financeVouchers.voucher_date, params.from));
  if (params.to) periodConds.push(lte(schema.financeVouchers.voucher_date, params.to));

  const periodRows = await db
    .select({
      accountId: schema.financeVoucherLines.account_id,
      debit: sql<number>`coalesce(sum(${schema.financeVoucherLines.debit_cents}), 0)::int`,
      credit: sql<number>`coalesce(sum(${schema.financeVoucherLines.credit_cents}), 0)::int`,
    })
    .from(schema.financeVoucherLines)
    .innerJoin(schema.financeVouchers, eq(schema.financeVoucherLines.voucher_id, schema.financeVouchers.id))
    .where(and(...periodConds))
    .groupBy(schema.financeVoucherLines.account_id);

  const periodMap = new Map(periodRows.map((r) => [r.accountId, { debit: r.debit, credit: r.credit }]));

  let tbTotalDebitCents = 0;
  let tbTotalCreditCents = 0;
  let totalRevenueCents = 0;
  let totalCogsCents = 0;
  let totalOperatingExpenseCents = 0;
  let totalAssetsCents = 0;
  let totalLiabilitiesCents = 0;
  let totalEquityCents = 0;

  const rows = accounts.map((a) => {
    const op = openingMap.get(a.id) || { debit: 0, credit: 0 };
    const per = periodMap.get(a.id) || { debit: 0, credit: 0 };
    const openingCents = signedBalance(a.normal_balance, op.debit, op.credit);
    const totalDebit = op.debit + per.debit;
    const totalCredit = op.credit + per.credit;
    const closingCents = signedBalance(a.normal_balance, totalDebit, totalCredit);

    // Trial balance columns (net debit or net credit)
    const netDrCr = totalDebit - totalCredit;
    const tbDebitCents = netDrCr > 0 ? netDrCr : 0;
    const tbCreditCents = netDrCr < 0 ? -netDrCr : 0;
    tbTotalDebitCents += tbDebitCents;
    tbTotalCreditCents += tbCreditCents;

    if (a.type === "revenue") totalRevenueCents += closingCents;
    else if (a.type === "expense") {
      if (a.sub_type === "cogs") totalCogsCents += closingCents;
      else totalOperatingExpenseCents += closingCents;
    } else if (a.type === "asset") totalAssetsCents += closingCents;
    else if (a.type === "liability") totalLiabilitiesCents += closingCents;
    else if (a.type === "equity") totalEquityCents += closingCents;

    return {
      accountId: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      subType: a.sub_type,
      normalBalance: a.normal_balance,
      openingCents,
      periodDebitCents: per.debit,
      periodCreditCents: per.credit,
      closingCents,
      tbDebitCents,
      tbCreditCents,
    };
  });

  const grossProfitCents = totalRevenueCents - totalCogsCents;
  const netProfitCents = grossProfitCents - totalOperatingExpenseCents;

  return {
    rows,
    trialBalance: {
      totalDebitCents: tbTotalDebitCents,
      totalCreditCents: tbTotalCreditCents,
      isBalanced: tbTotalDebitCents === tbTotalCreditCents,
    },
    statements: {
      totalRevenueCents,
      totalCogsCents,
      grossProfitCents,
      totalOperatingExpenseCents,
      netProfitCents,
      totalAssetsCents,
      totalLiabilitiesCents,
      totalEquityCents,
    },
  };
}
