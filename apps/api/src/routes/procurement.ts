import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { createVoucher } from "../services/finance.service.js";

const procurementRoute = new Hono<AppEnv>();
procurementRoute.use("*", authMiddleware, tenantMiddleware, requireBranch);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function makePoNumber(): string {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PO-${ym}-${rand}`;
}

async function resolveProcurementAccounts(organizationId: string, payMethod?: string) {
  const [mappings, accounts] = await Promise.all([
    db
      .select()
      .from(schema.financeAccountMappings)
      .where(eq(schema.financeAccountMappings.organization_id, organizationId)),
    db
      .select({
        id: schema.financeAccounts.id,
        name: schema.financeAccounts.name,
        type: schema.financeAccounts.type,
        is_active: schema.financeAccounts.is_active,
        is_group: schema.financeAccounts.is_group,
      })
      .from(schema.financeAccounts)
      .where(eq(schema.financeAccounts.organization_id, organizationId)),
  ]);

  const mapByKey = new Map(mappings.map((m) => [m.mapping_key, m.account_id]));
  const postable = accounts.filter((a) => a.is_active && !a.is_group);

  const inventoryAcc =
    mapByKey.get("asset:inventory") ||
    mapByKey.get("expense:cogs") ||
    postable.find((a) => a.type === "asset" && /inventor|stock/i.test(a.name))?.id ||
    postable.find((a) => a.type === "expense" && /purchase|cogs|cost of goods/i.test(a.name))?.id ||
    null;

  const payableAcc =
    mapByKey.get("liability:accounts_payable") ||
    postable.find((a) => a.type === "liability" && /payable|supplier|vendor/i.test(a.name))?.id ||
    null;

  let cashOrBankAcc: string | null = null;
  if (payMethod) {
    const key = payMethod === "cash" ? "payment:cash" : "payment:transfer";
    cashOrBankAcc =
      mapByKey.get(`payment:${payMethod}`) ||
      mapByKey.get(key) ||
      mapByKey.get("payment:cash") ||
      postable.find((a) => a.type === "asset" && (payMethod === "cash" ? /cash/i.test(a.name) : /bank/i.test(a.name)))?.id ||
      null;
  }

  return { inventoryAcc, payableAcc, cashOrBankAcc };
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPPLIERS CRUD
// ─────────────────────────────────────────────────────────────────────────────

procurementRoute.get("/suppliers", requirePermission("inventory:read"), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const [list, pos, pays] = await Promise.all([
    db
      .select()
      .from(schema.suppliers)
      .where(and(eq(schema.suppliers.organization_id, organizationId), eq(schema.suppliers.branch_id, branchId)))
      .orderBy(asc(schema.suppliers.name)),
    db
      .select({
        supplier_id: schema.purchaseOrders.supplier_id,
        status: schema.purchaseOrders.status,
        total_cents: schema.purchaseOrders.total_cents,
      })
      .from(schema.purchaseOrders)
      .where(eq(schema.purchaseOrders.branch_id, branchId)),
    db
      .select({
        supplier_id: schema.supplierPayments.supplier_id,
        amount_cents: schema.supplierPayments.amount_cents,
      })
      .from(schema.supplierPayments)
      .where(eq(schema.supplierPayments.branch_id, branchId)),
  ]);

  const purchasedBySup = new Map<string, number>();
  const poCountBySup = new Map<string, number>();
  for (const po of pos) {
    if (po.status === "received") {
      purchasedBySup.set(po.supplier_id, (purchasedBySup.get(po.supplier_id) || 0) + po.total_cents);
    }
    if (po.status !== "cancelled") {
      poCountBySup.set(po.supplier_id, (poCountBySup.get(po.supplier_id) || 0) + 1);
    }
  }

  const paidBySup = new Map<string, number>();
  for (const p of pays) {
    paidBySup.set(p.supplier_id, (paidBySup.get(p.supplier_id) || 0) + p.amount_cents);
  }

  return c.json({
    success: true,
    data: list.map((s) => {
      const totalPurchasedCents = purchasedBySup.get(s.id) || 0;
      const totalPaidCents = paidBySup.get(s.id) || 0;
      return {
        ...s,
        poCount: poCountBySup.get(s.id) || 0,
        totalPurchasedCents,
        totalPaidCents,
        balancePayableCents: s.opening_balance_cents + totalPurchasedCents - totalPaidCents,
      };
    }),
  });
});

const supplierSchema = z.object({
  name: z.string().trim().min(1).max(180),
  contactName: z.string().trim().max(140).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().max(160).optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  taxId: z.string().trim().max(64).optional().nullable(),
  category: z.string().trim().max(64).default("General"),
  paymentTerms: z.string().trim().max(40).default("Cash"),
  openingBalanceCents: z.number().int().default(0),
  notes: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
});

procurementRoute.post("/suppliers", requirePermission("inventory:update"), zValidator("json", supplierSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const b = c.req.valid("json");
  const [created] = await db
    .insert(schema.suppliers)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      name: b.name,
      contact_name: b.contactName || null,
      phone: b.phone || null,
      email: b.email || null,
      address: b.address || null,
      tax_id: b.taxId || null,
      category: b.category,
      payment_terms: b.paymentTerms,
      opening_balance_cents: b.openingBalanceCents,
      notes: b.notes || null,
      is_active: b.isActive,
    })
    .returning();
  return c.json({ success: true, data: created }, 201);
});

procurementRoute.patch(
  "/suppliers/:id",
  requirePermission("inventory:update"),
  zValidator("json", supplierSchema.partial()),
  async (c) => {
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const b = c.req.valid("json");
    const updates: Record<string, unknown> = { updated_at: new Date() };
    if (b.name !== undefined) updates.name = b.name;
    if (b.contactName !== undefined) updates.contact_name = b.contactName;
    if (b.phone !== undefined) updates.phone = b.phone;
    if (b.email !== undefined) updates.email = b.email;
    if (b.address !== undefined) updates.address = b.address;
    if (b.taxId !== undefined) updates.tax_id = b.taxId;
    if (b.category !== undefined) updates.category = b.category;
    if (b.paymentTerms !== undefined) updates.payment_terms = b.paymentTerms;
    if (b.openingBalanceCents !== undefined) updates.opening_balance_cents = b.openingBalanceCents;
    if (b.notes !== undefined) updates.notes = b.notes;
    if (b.isActive !== undefined) updates.is_active = b.isActive;

    const [updated] = await db
      .update(schema.suppliers)
      .set(updates)
      .where(
        and(
          eq(schema.suppliers.id, id),
          eq(schema.suppliers.organization_id, organizationId),
          eq(schema.suppliers.branch_id, branchId),
        ),
      )
      .returning();
    if (!updated) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Supplier not found" } }, 404);
    return c.json({ success: true, data: updated });
  },
);

procurementRoute.delete("/suppliers/:id", requirePermission("inventory:update"), async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const existingPos = await db
    .select({ id: schema.purchaseOrders.id })
    .from(schema.purchaseOrders)
    .where(and(eq(schema.purchaseOrders.supplier_id, id), eq(schema.purchaseOrders.branch_id, branchId)))
    .limit(1);
  if (existingPos.length > 0) {
    return c.json(
      { success: false, error: { code: "HAS_ORDERS", message: "Supplier has purchase orders and cannot be deleted." } },
      400,
    );
  }
  const [deleted] = await db
    .delete(schema.suppliers)
    .where(
      and(
        eq(schema.suppliers.id, id),
        eq(schema.suppliers.organization_id, organizationId),
        eq(schema.suppliers.branch_id, branchId),
      ),
    )
    .returning();
  if (!deleted) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Supplier not found" } }, 404);
  return c.json({ success: true, data: { id: deleted.id } });
});

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDERS (PO) & GOODS RECEIPT NOTE (GRN / STOCK-IN)
// ─────────────────────────────────────────────────────────────────────────────

procurementRoute.get("/orders", requirePermission("inventory:read"), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const statusFilter = c.req.query("status") || "all";

  const rows = await db
    .select({
      po: schema.purchaseOrders,
      supplierName: schema.suppliers.name,
      supplierPhone: schema.suppliers.phone,
    })
    .from(schema.purchaseOrders)
    .innerJoin(schema.suppliers, eq(schema.purchaseOrders.supplier_id, schema.suppliers.id))
    .where(and(eq(schema.purchaseOrders.organization_id, organizationId), eq(schema.purchaseOrders.branch_id, branchId)))
    .orderBy(desc(schema.purchaseOrders.created_at))
    .limit(100);

  const poIds = rows.map((r) => r.po.id);
  const items = poIds.length
    ? await db.select().from(schema.purchaseOrderItems).where(inArray(schema.purchaseOrderItems.po_id, poIds))
    : [];
  const itemsByPo = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemsByPo.get(it.po_id) || [];
    arr.push(it);
    itemsByPo.set(it.po_id, arr);
  }

  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const summary = {
    openCount: rows.filter((r) => r.po.status === "draft" || r.po.status === "ordered").length,
    receivedCount: rows.filter((r) => r.po.status === "received").length,
    receivedThisMonthCents: rows
      .filter((r) => r.po.status === "received" && r.po.received_at && new Date(r.po.received_at).toISOString().startsWith(monthPrefix))
      .reduce((s, r) => s + r.po.total_cents, 0),
    unpaidCents: rows
      .filter((r) => r.po.status === "received")
      .reduce((s, r) => s + Math.max(0, r.po.total_cents - r.po.paid_cents), 0),
  };

  const filtered = statusFilter === "all" ? rows : rows.filter((r) => r.po.status === statusFilter);

  return c.json({
    success: true,
    data: {
      summary,
      orders: filtered.map((r) => ({
        ...r.po,
        supplier_name: r.supplierName,
        supplier_phone: r.supplierPhone,
        items: itemsByPo.get(r.po.id) || [],
      })),
    },
  });
});

const createPoSchema = z.object({
  supplierId: z.string().uuid(),
  expectedDate: z.string().optional().nullable(),
  taxCents: z.number().int().min(0).default(0),
  notes: z.string().trim().max(500).optional().nullable(),
  status: z.enum(["draft", "ordered"]).default("ordered"),
  items: z
    .array(
      z.object({
        inventoryItemId: z.string().uuid().optional().nullable(),
        itemName: z.string().trim().min(1).max(255),
        unit: z.string().trim().max(50).default("kg"),
        quantity: z.number().positive(),
        unitCostCents: z.number().int().min(0),
      }),
    )
    .min(1),
});

procurementRoute.post("/orders", requirePermission("inventory:update"), zValidator("json", createPoSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const user = c.get("user") as any;
  const body = c.req.valid("json");

  const [sup] = await db
    .select({ id: schema.suppliers.id })
    .from(schema.suppliers)
    .where(and(eq(schema.suppliers.id, body.supplierId), eq(schema.suppliers.branch_id, branchId)))
    .limit(1);
  if (!sup) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Supplier not found" } }, 404);

  const lineRows = body.items.map((it) => ({
    inventory_item_id: it.inventoryItemId || null,
    item_name: it.itemName,
    unit: it.unit || "kg",
    quantity_ordered: it.quantity.toFixed(3),
    quantity_received: "0",
    unit_cost_cents: it.unitCostCents,
    line_total_cents: Math.round(it.quantity * it.unitCostCents),
  }));

  const subtotalCents = lineRows.reduce((s, l) => s + l.line_total_cents, 0);
  const totalCents = subtotalCents + body.taxCents;

  const [po] = await db
    .insert(schema.purchaseOrders)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      po_number: makePoNumber(),
      supplier_id: body.supplierId,
      status: body.status,
      expected_date: body.expectedDate ? new Date(body.expectedDate) : null,
      subtotal_cents: subtotalCents,
      tax_cents: body.taxCents,
      total_cents: totalCents,
      paid_cents: 0,
      payment_status: "unpaid",
      notes: body.notes || null,
      created_by: user?.id ?? null,
    })
    .returning();

  await db.insert(schema.purchaseOrderItems).values(lineRows.map((l) => ({ ...l, po_id: po.id })));

  return c.json({ success: true, data: po }, 201);
});

procurementRoute.patch(
  "/orders/:id/status",
  requirePermission("inventory:update"),
  zValidator("json", z.object({ status: z.enum(["draft", "ordered", "cancelled"]) })),
  async (c) => {
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
    const { branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const { status } = c.req.valid("json");

    const [existing] = await db
      .select()
      .from(schema.purchaseOrders)
      .where(and(eq(schema.purchaseOrders.id, id), eq(schema.purchaseOrders.branch_id, branchId)))
      .limit(1);
    if (!existing) return c.json({ success: false, error: { code: "NOT_FOUND", message: "PO not found" } }, 404);
    if (existing.status === "received") {
      return c.json({ success: false, error: { code: "ALREADY_RECEIVED", message: "Received PO cannot change status" } }, 400);
    }

    const [updated] = await db
      .update(schema.purchaseOrders)
      .set({ status, updated_at: new Date() })
      .where(eq(schema.purchaseOrders.id, id))
      .returning();
    return c.json({ success: true, data: updated });
  },
);

procurementRoute.post("/orders/:id/receive", requirePermission("inventory:update"), async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const user = c.get("user") as any;

  const [po] = await db
    .select()
    .from(schema.purchaseOrders)
    .where(and(eq(schema.purchaseOrders.id, id), eq(schema.purchaseOrders.branch_id, branchId)))
    .limit(1);
  if (!po) return c.json({ success: false, error: { code: "NOT_FOUND", message: "PO not found" } }, 404);
  if (po.status === "received") {
    return c.json({ success: false, error: { code: "ALREADY_RECEIVED", message: "PO already received" } }, 400);
  }
  if (po.status === "cancelled") {
    return c.json({ success: false, error: { code: "CANCELLED", message: "Cannot receive a cancelled PO" } }, 400);
  }

  const [[supplier], items] = await Promise.all([
    db.select({ name: schema.suppliers.name }).from(schema.suppliers).where(eq(schema.suppliers.id, po.supplier_id)).limit(1),
    db.select().from(schema.purchaseOrderItems).where(eq(schema.purchaseOrderItems.po_id, po.id)),
  ]);

  const now = new Date();
  let stockUpdatedCount = 0;

  for (const it of items) {
    const qty = parseFloat(String(it.quantity_ordered || "0"));
    await db
      .update(schema.purchaseOrderItems)
      .set({ quantity_received: it.quantity_ordered })
      .where(eq(schema.purchaseOrderItems.id, it.id));

    if (it.inventory_item_id && qty > 0) {
      await db
        .update(schema.inventoryItems)
        .set({
          current_stock: sql`${schema.inventoryItems.current_stock} + ${qty.toFixed(3)}::numeric`,
          ...(it.unit_cost_cents > 0 ? { cost_per_unit: it.unit_cost_cents } : {}),
        })
        .where(eq(schema.inventoryItems.id, it.inventory_item_id));

      await db.insert(schema.inventoryMovements).values({
        item_id: it.inventory_item_id,
        type: "purchase",
        quantity: qty.toFixed(3),
        reference: po.po_number,
        notes: `GRN from ${supplier?.name || "Supplier"}`,
        created_by: user?.id ?? null,
      });
      stockUpdatedCount += 1;
    }
  }

  // Auto-generate balanced Finance JV (Pending Approval) if Inventory & AP accounts exist
  let voucherId: string | null = null;
  let voucherNumber: string | null = null;
  try {
    const { inventoryAcc, payableAcc } = await resolveProcurementAccounts(organizationId);
    if (inventoryAcc && payableAcc && po.total_cents > 0) {
      const res = await createVoucher({
        organizationId,
        branchId,
        voucherType: "JV",
        voucherDate: now,
        status: "pending_approval",
        reference: po.po_number,
        narration: `Stock Purchase (GRN) — ${supplier?.name || "Supplier"} (${po.po_number}, ${items.length} items)`,
        sourceType: "purchase_grn",
        createdBy: user?.id ?? null,
        lines: [
          {
            accountId: inventoryAcc,
            description: `Inventory received (${po.po_number})`,
            partyName: supplier?.name || undefined,
            debitCents: po.total_cents,
            creditCents: 0,
          },
          {
            accountId: payableAcc,
            description: `Payable to ${supplier?.name || "Supplier"} (${po.po_number})`,
            partyName: supplier?.name || undefined,
            debitCents: 0,
            creditCents: po.total_cents,
          },
        ],
      });
      voucherId = res.voucher.id;
      voucherNumber = res.voucher.voucher_number;
    }
  } catch {
    // Non-blocking if COA not configured yet
  }

  const [updated] = await db
    .update(schema.purchaseOrders)
    .set({
      status: "received",
      received_at: now,
      voucher_id: voucherId,
      voucher_number: voucherNumber,
      updated_at: now,
    })
    .where(eq(schema.purchaseOrders.id, po.id))
    .returning();

  return c.json({
    success: true,
    data: {
      order: updated,
      stockUpdatedCount,
      voucherNumber,
    },
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUPPLIER PAYMENTS (PAY AP -> AUTO FINANCE PV VOUCHER)
// ─────────────────────────────────────────────────────────────────────────────

procurementRoute.get("/payments", requirePermission("inventory:read"), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const rows = await db
    .select({
      payment: schema.supplierPayments,
      supplierName: schema.suppliers.name,
      poNumber: schema.purchaseOrders.po_number,
    })
    .from(schema.supplierPayments)
    .innerJoin(schema.suppliers, eq(schema.supplierPayments.supplier_id, schema.suppliers.id))
    .leftJoin(schema.purchaseOrders, eq(schema.supplierPayments.po_id, schema.purchaseOrders.id))
    .where(and(eq(schema.supplierPayments.organization_id, organizationId), eq(schema.supplierPayments.branch_id, branchId)))
    .orderBy(desc(schema.supplierPayments.paid_at))
    .limit(60);

  return c.json({
    success: true,
    data: rows.map((r) => ({
      ...r.payment,
      supplier_name: r.supplierName,
      po_number: r.poNumber,
    })),
  });
});

const supplierPaymentSchema = z.object({
  supplierId: z.string().uuid(),
  poId: z.string().uuid().optional().nullable(),
  amountCents: z.number().int().min(1),
  method: z.enum(["cash", "bank", "transfer", "cheque", "other"]).default("cash"),
  reference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

procurementRoute.post("/payments", requirePermission("inventory:update"), zValidator("json", supplierPaymentSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const user = c.get("user") as any;
  const body = c.req.valid("json");

  const [supplier] = await db
    .select({ id: schema.suppliers.id, name: schema.suppliers.name })
    .from(schema.suppliers)
    .where(and(eq(schema.suppliers.id, body.supplierId), eq(schema.suppliers.branch_id, branchId)))
    .limit(1);
  if (!supplier) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Supplier not found" } }, 404);

  const now = new Date();
  let voucherId: string | null = null;
  let voucherNumber: string | null = null;
  try {
    const { payableAcc, cashOrBankAcc } = await resolveProcurementAccounts(organizationId, body.method);
    if (payableAcc && cashOrBankAcc && body.amountCents > 0) {
      const res = await createVoucher({
        organizationId,
        branchId,
        voucherType: "PV",
        voucherDate: now,
        status: "pending_approval",
        reference: body.reference || `SUP-${supplier.name.slice(0, 10).toUpperCase().replace(/\s+/g, "")}`,
        narration: `Supplier Payment — ${supplier.name} (${body.method})${body.notes ? ` · ${body.notes}` : ""}`,
        sourceType: "supplier_payment",
        createdBy: user?.id ?? null,
        lines: [
          {
            accountId: payableAcc,
            description: `Payment to ${supplier.name}`,
            partyName: supplier.name,
            debitCents: body.amountCents,
            creditCents: 0,
          },
          {
            accountId: cashOrBankAcc,
            description: `Paid via ${body.method}`,
            partyName: supplier.name,
            debitCents: 0,
            creditCents: body.amountCents,
          },
        ],
      });
      voucherId = res.voucher.id;
      voucherNumber = res.voucher.voucher_number;
    }
  } catch {
    // Non-blocking
  }

  const [payment] = await db
    .insert(schema.supplierPayments)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      supplier_id: body.supplierId,
      po_id: body.poId || null,
      amount_cents: body.amountCents,
      method: body.method,
      reference: body.reference || null,
      notes: body.notes || null,
      voucher_id: voucherId,
      voucher_number: voucherNumber,
      paid_by: user?.id ?? null,
      paid_at: now,
    })
    .returning();

  if (body.poId) {
    const [po] = await db.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, body.poId)).limit(1);
    if (po) {
      const nextPaid = po.paid_cents + body.amountCents;
      const nextStatus = nextPaid >= po.total_cents ? "paid" : "partial";
      await db
        .update(schema.purchaseOrders)
        .set({ paid_cents: nextPaid, payment_status: nextStatus, updated_at: now })
        .where(eq(schema.purchaseOrders.id, po.id));
    }
  }

  return c.json({ success: true, data: payment }, 201);
});

export { procurementRoute };
