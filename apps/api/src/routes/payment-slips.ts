import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { formatMoney } from "@restai/config";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { realtime } from "../infrastructure/container.js";
import { publishOrderUpdate } from "../lib/order-live-bus.js";
import { normalizePhone, sendWhatsAppMessage } from "../services/whatsapp.service.js";
import { auditFromContext } from "../lib/audit.js";

const paymentSlipsRoute = new Hono<AppEnv>();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PaymentAccountConfig {
  id: string;
  provider: string;
  title: string;
  accountNumber: string;
  bankName?: string;
  iban?: string;
  instructions?: string;
  isActive: boolean;
}

function readPaymentAccounts(settings: unknown): PaymentAccountConfig[] {
  const root = (settings as Record<string, unknown> | null) || {};
  const list = root.payment_accounts;
  if (!Array.isArray(list)) return [];
  return list.filter((x): x is PaymentAccountConfig => Boolean(x && typeof x === "object" && (x as any).accountNumber));
}

function extractWhatsAppPhone(notes?: string | null): string | null {
  if (!notes) return null;
  const m = notes.match(/\[WhatsApp:\s*\+?([0-9]{7,18})\]/i);
  return m ? m[1] : null;
}

const PROVIDER_LABELS: Record<string, string> = {
  jazzcash: "JazzCash",
  easypaisa: "EasyPaisa",
  sadapay: "SadaPay",
  nayapay: "NayaPay",
  ibft: "Bank IBFT",
  bank_transfer: "Bank Transfer",
  other: "Other",
};

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC ENDPOINTS (Customer App & Tracking Page — No Auth Required)
// ─────────────────────────────────────────────────────────────────────────────

paymentSlipsRoute.get("/public/order/:orderId", async (c) => {
  const orderId = c.req.param("orderId");
  if (!UUID_RE.test(orderId)) {
    return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid order ID" } }, 400);
  }

  const [order] = await db
    .select({
      id: schema.orders.id,
      branch_id: schema.orders.branch_id,
      order_number: schema.orders.order_number,
      total: schema.orders.total,
    })
    .from(schema.orders)
    .where(eq(schema.orders.id, orderId))
    .limit(1);

  if (!order) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);
  }

  const [[branch], slips] = await Promise.all([
    db
      .select({
        currency: schema.branches.currency,
        settings: schema.branches.settings,
      })
      .from(schema.branches)
      .where(eq(schema.branches.id, order.branch_id))
      .limit(1),
    db
      .select({
        id: schema.paymentSlips.id,
        provider: schema.paymentSlips.provider,
        transaction_ref: schema.paymentSlips.transaction_ref,
        amount_cents: schema.paymentSlips.amount_cents,
        status: schema.paymentSlips.status,
        review_note: schema.paymentSlips.review_note,
        created_at: schema.paymentSlips.created_at,
        reviewed_at: schema.paymentSlips.reviewed_at,
      })
      .from(schema.paymentSlips)
      .where(eq(schema.paymentSlips.order_id, order.id))
      .orderBy(desc(schema.paymentSlips.created_at)),
  ]);

  const accounts = readPaymentAccounts(branch?.settings).filter((a) => a.isActive !== false);

  return c.json({
    success: true,
    data: {
      currency: branch?.currency || "USD",
      accounts,
      slips,
    },
  });
});

const uploadSlipSchema = z.object({
  provider: z.enum(["jazzcash", "easypaisa", "sadapay", "nayapay", "ibft", "bank_transfer", "other"]).default("ibft"),
  senderName: z.string().trim().max(160).optional().nullable(),
  senderPhone: z.string().trim().max(40).optional().nullable(),
  transactionRef: z.string().trim().max(120).optional().nullable(),
  amountCents: z.number().int().min(1),
  imageDataUrl: z
    .string()
    .min(30)
    .max(3_000_000)
    .refine((v) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(v), {
      message: "Must be a valid PNG, JPEG, or WebP image",
    }),
});

paymentSlipsRoute.post("/public/order/:orderId", zValidator("json", uploadSlipSchema), async (c) => {
  const orderId = c.req.param("orderId");
  if (!UUID_RE.test(orderId)) {
    return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid order ID" } }, 400);
  }
  const body = c.req.valid("json");

  const [order] = await db
    .select({
      id: schema.orders.id,
      organization_id: schema.orders.organization_id,
      branch_id: schema.orders.branch_id,
      order_number: schema.orders.order_number,
      customer_name: schema.orders.customer_name,
      total: schema.orders.total,
    })
    .from(schema.orders)
    .where(eq(schema.orders.id, orderId))
    .limit(1);

  if (!order) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);
  }

  const [created] = await db
    .insert(schema.paymentSlips)
    .values({
      organization_id: order.organization_id,
      branch_id: order.branch_id,
      order_id: order.id,
      provider: body.provider,
      sender_name: body.senderName || order.customer_name || null,
      sender_phone: body.senderPhone ? normalizePhone(body.senderPhone) : null,
      transaction_ref: body.transactionRef || null,
      amount_cents: body.amountCents,
      image_data_url: body.imageDataUrl,
      status: "pending",
    })
    .returning();

  await Promise.resolve(
    realtime.publish(`branch:${order.branch_id}`, {
      type: "payment_slip:uploaded",
      payload: {
        slipId: created.id,
        orderId: order.id,
        orderNumber: order.order_number,
        provider: created.provider,
        amountCents: created.amount_cents,
      },
      timestamp: Date.now(),
    }),
  ).catch(() => {});

  return c.json(
    {
      success: true,
      data: {
        id: created.id,
        provider: created.provider,
        transaction_ref: created.transaction_ref,
        amount_cents: created.amount_cents,
        status: created.status,
        created_at: created.created_at,
      },
    },
    201,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// PROTECTED STAFF ROUTES (Cashier Verification & Receiving Accounts Config)
// ─────────────────────────────────────────────────────────────────────────────

paymentSlipsRoute.use("*", authMiddleware, tenantMiddleware, requireBranch);

paymentSlipsRoute.get("/accounts", requirePermission("payments:read"), async (c) => {
  const { branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const [branch] = await db
    .select({ settings: schema.branches.settings })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);
  return c.json({ success: true, data: readPaymentAccounts(branch?.settings) });
});

const accountsSchema = z.object({
  accounts: z.array(
    z.object({
      id: z.string().min(1).max(64),
      provider: z.enum(["jazzcash", "easypaisa", "sadapay", "nayapay", "ibft", "bank_transfer", "other"]),
      title: z.string().trim().min(1).max(140),
      accountNumber: z.string().trim().min(4).max(80),
      bankName: z.string().trim().max(120).optional().default(""),
      iban: z.string().trim().max(64).optional().default(""),
      instructions: z.string().trim().max(300).optional().default(""),
      isActive: z.boolean().default(true),
    }),
  ),
});

paymentSlipsRoute.put("/accounts", requirePermission("branch:update"), zValidator("json", accountsSchema), async (c) => {
  const { branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const { accounts } = c.req.valid("json");

  const [branch] = await db
    .select({ settings: schema.branches.settings })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);
  if (!branch) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Branch not found" } }, 404);

  const root = (branch.settings as Record<string, unknown> | null) || {};
  await db
    .update(schema.branches)
    .set({
      settings: { ...root, payment_accounts: accounts },
      updated_at: new Date(),
    })
    .where(eq(schema.branches.id, branchId));

  return c.json({ success: true, data: accounts });
});

paymentSlipsRoute.get("/", requirePermission("payments:read"), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const statusFilter = c.req.query("status") || "pending";

  const rows = await db
    .select({
      slip: schema.paymentSlips,
      orderNumber: schema.orders.order_number,
      orderTotalCents: schema.orders.total,
      orderStatus: schema.orders.status,
      orderCustomerName: schema.orders.customer_name,
    })
    .from(schema.paymentSlips)
    .innerJoin(schema.orders, eq(schema.paymentSlips.order_id, schema.orders.id))
    .where(
      and(
        eq(schema.paymentSlips.organization_id, organizationId),
        eq(schema.paymentSlips.branch_id, branchId),
      ),
    )
    .orderBy(desc(schema.paymentSlips.created_at))
    .limit(100);

  const pendingCount = rows.filter((r) => r.slip.status === "pending").length;
  const filtered =
    statusFilter === "all" ? rows : rows.filter((r) => r.slip.status === statusFilter);

  return c.json({
    success: true,
    data: {
      pendingCount,
      slips: filtered.map((r) => ({
        ...r.slip,
        order_number: r.orderNumber,
        order_total_cents: r.orderTotalCents,
        order_status: r.orderStatus,
        customer_name: r.slip.sender_name || r.orderCustomerName || "Guest",
      })),
    },
  });
});

paymentSlipsRoute.post(
  "/:id/verify",
  requirePermission("payments:create"),
  zValidator("json", z.object({ note: z.string().trim().max(300).optional().nullable() }).optional()),
  async (c) => {
    const slipId = c.req.param("id");
    if (!UUID_RE.test(slipId)) {
      return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid slip ID" } }, 400);
    }
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const user = c.get("user") as any;
    const body = c.req.valid("json") || {};

    const [slip] = await db
      .select()
      .from(schema.paymentSlips)
      .where(
        and(
          eq(schema.paymentSlips.id, slipId),
          eq(schema.paymentSlips.organization_id, organizationId),
          eq(schema.paymentSlips.branch_id, branchId),
        ),
      )
      .limit(1);

    if (!slip) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Payment slip not found" } }, 404);
    if (slip.status === "verified") {
      return c.json({ success: true, data: { slip, alreadyVerified: true } });
    }

    const [[order], [branch]] = await Promise.all([
      db.select().from(schema.orders).where(eq(schema.orders.id, slip.order_id)).limit(1),
      db
        .select({ name: schema.branches.name, currency: schema.branches.currency })
        .from(schema.branches)
        .where(eq(schema.branches.id, branchId))
        .limit(1),
    ]);

    if (!order) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);

    const providerLabel = PROVIDER_LABELS[slip.provider] || slip.provider.toUpperCase();
    const refText = slip.transaction_ref ? `${providerLabel} · ${slip.transaction_ref}` : providerLabel;
    const now = new Date();

    const [payment] = await db
      .insert(schema.payments)
      .values({
        order_id: order.id,
        organization_id: organizationId,
        branch_id: branchId,
        method: "transfer",
        amount: slip.amount_cents,
        reference: refText.slice(0, 255),
        tip: 0,
        status: "completed",
        user_id: user?.id ?? null,
      })
      .returning();

    const [updatedSlip] = await db
      .update(schema.paymentSlips)
      .set({
        status: "verified",
        reviewed_by: user?.id ?? null,
        reviewed_at: now,
        review_note: body.note || "Verified by cashier",
        payment_id: payment.id,
      })
      .where(eq(schema.paymentSlips.id, slip.id))
      .returning();

    // If order is still pending, move to confirmed; mark delivery non-COD so rider doesn't double-collect
    if (order.status === "pending") {
      await db
        .update(schema.orders)
        .set({ status: "confirmed", updated_at: now })
        .where(eq(schema.orders.id, order.id));
    }
    await db
      .update(schema.deliveries)
      .set({ is_cod: false, cod_collected_cents: 0, updated_at: now })
      .where(eq(schema.deliveries.order_id, order.id));

    await auditFromContext(c, {
      action: "payment.create",
      entityType: "payment_slip",
      entityId: slip.id,
      summary: `Verified ${providerLabel} slip of ${formatMoney(slip.amount_cents, branch?.currency)} for order ${order.order_number}`,
      after: { payment_id: payment.id, provider: slip.provider, transaction_ref: slip.transaction_ref },
    });

    publishOrderUpdate(order.id, "status", { slipId: slip.id, paymentVerified: true, amountCents: slip.amount_cents });

    // Notify customer on WhatsApp asynchronously via anti-ban queue
    const phone = extractWhatsAppPhone(order.notes) || slip.sender_phone;
    if (phone) {
      void sendWhatsAppMessage({
        organizationId,
        branchId,
        phoneNumber: phone,
        customerName: order.customer_name || slip.sender_name || undefined,
        body: [
          `✅ *Payment Verified — ${branch?.name || "RestAI"}*`,
          `Order #: *${order.order_number}*`,
          `Amount: *${formatMoney(slip.amount_cents, branch?.currency)}* (${providerLabel})`,
          slip.transaction_ref ? `Ref: ${slip.transaction_ref}` : null,
          "",
          `Thank you! Your order is marked paid (no cash needed on delivery).`,
        ]
          .filter((l): l is string => l !== null)
          .join("\n"),
        messageType: "payment_verified",
        orderId: order.id,
      }).catch(() => {});
    }

    return c.json({ success: true, data: { slip: updatedSlip, payment } });
  },
);

paymentSlipsRoute.post(
  "/:id/reject",
  requirePermission("payments:create"),
  zValidator("json", z.object({ reason: z.string().trim().min(2).max(300) })),
  async (c) => {
    const slipId = c.req.param("id");
    if (!UUID_RE.test(slipId)) {
      return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid slip ID" } }, 400);
    }
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const user = c.get("user") as any;
    const { reason } = c.req.valid("json");

    const [slip] = await db
      .select()
      .from(schema.paymentSlips)
      .where(
        and(
          eq(schema.paymentSlips.id, slipId),
          eq(schema.paymentSlips.organization_id, organizationId),
          eq(schema.paymentSlips.branch_id, branchId),
        ),
      )
      .limit(1);

    if (!slip) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Payment slip not found" } }, 404);
    if (slip.status === "verified") {
      return c.json({ success: false, error: { code: "ALREADY_VERIFIED", message: "Cannot reject an already verified slip" } }, 400);
    }

    const [updatedSlip] = await db
      .update(schema.paymentSlips)
      .set({
        status: "rejected",
        reviewed_by: user?.id ?? null,
        reviewed_at: new Date(),
        review_note: reason,
      })
      .where(eq(schema.paymentSlips.id, slip.id))
      .returning();

    const [order] = await db
      .select({ order_number: schema.orders.order_number, customer_name: schema.orders.customer_name, notes: schema.orders.notes })
      .from(schema.orders)
      .where(eq(schema.orders.id, slip.order_id))
      .limit(1);

    publishOrderUpdate(slip.order_id, "status", { slipId: slip.id, paymentRejected: true, reason });

    const phone = extractWhatsAppPhone(order?.notes) || slip.sender_phone;
    if (phone && order) {
      void sendWhatsAppMessage({
        organizationId,
        branchId,
        phoneNumber: phone,
        customerName: order.customer_name || slip.sender_name || undefined,
        body: [
          `⚠️ *Payment Slip Needs Re-Upload — Order #${order.order_number}*`,
          `Reason: ${reason}`,
          "",
          `Please open your order tracking page to upload a clear screenshot, or pay cash on delivery.`,
        ].join("\n"),
        messageType: "payment_rejected",
        orderId: slip.order_id,
      }).catch(() => {});
    }

    return c.json({ success: true, data: updatedSlip });
  },
);

export { paymentSlipsRoute };
