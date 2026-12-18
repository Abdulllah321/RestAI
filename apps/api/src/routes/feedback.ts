import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import {
  normalizePhone,
  processDueFeedbackRequests,
  scheduleOrderFeedback,
} from "../services/whatsapp.service.js";

const feedbackRoute = new Hono<AppEnv>();

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC GUEST FEEDBACK ENDPOINTS (Works for Online WhatsApp + Offline Dine-In)
// ─────────────────────────────────────────────────────────────────────────────

feedbackRoute.get("/public/:orderId", async (c) => {
  const orderId = c.req.param("orderId");
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
  if (!isUuid) {
    return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid order ID" } }, 400);
  }

  const [order] = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.id, orderId))
    .limit(1);

  if (!order) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);
  }

  const [branch] = await db
    .select({ id: schema.branches.id, name: schema.branches.name })
    .from(schema.branches)
    .where(eq(schema.branches.id, order.branch_id))
    .limit(1);

  const items = await db
    .select({ name: schema.orderItems.name, quantity: schema.orderItems.quantity })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.order_id, order.id));

  const [existing] = await db
    .select({ id: schema.customerFeedback.id, rating: schema.customerFeedback.rating })
    .from(schema.customerFeedback)
    .where(eq(schema.customerFeedback.order_id, order.id))
    .limit(1);

  return c.json({
    success: true,
    data: {
      orderId: order.id,
      orderNumber: order.order_number,
      branchName: branch?.name || "RestAI Kitchen",
      orderType: order.type,
      customerName: order.customer_name,
      totalCents: order.total,
      items,
      alreadySubmitted: Boolean(existing),
      existingRating: existing?.rating ?? null,
    },
  });
});

const publicFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  foodRating: z.number().int().min(1).max(5).optional().nullable(),
  serviceRating: z.number().int().min(1).max(5).optional().nullable(),
  comment: z.string().trim().max(1000).optional().nullable(),
  tags: z.array(z.string().trim().max(40)).max(8).optional(),
  customerName: z.string().trim().max(120).optional().nullable(),
  customerPhone: z.string().trim().max(40).optional().nullable(),
  channel: z.enum(["whatsapp", "dine_in", "takeout", "delivery", "qr", "pos"]).optional(),
});

feedbackRoute.post("/public/:orderId", zValidator("json", publicFeedbackSchema), async (c) => {
  const orderId = c.req.param("orderId");
  const body = c.req.valid("json");

  const [order] = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.id, orderId))
    .limit(1);

  if (!order) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);
  }

  const channel =
    body.channel ||
    (order.notes?.includes("[WhatsApp:") ? "whatsapp" : order.type || "dine_in");

  const [saved] = await db
    .insert(schema.customerFeedback)
    .values({
      organization_id: order.organization_id,
      branch_id: order.branch_id,
      order_id: order.id,
      channel,
      customer_name: body.customerName || order.customer_name || null,
      customer_phone: body.customerPhone ? normalizePhone(body.customerPhone) : null,
      rating: body.rating,
      food_rating: body.foodRating ?? null,
      service_rating: body.serviceRating ?? null,
      comment: body.comment || null,
      tags: body.tags || [],
      source: "web_link",
    })
    .returning();

  await db
    .update(schema.feedbackRequests)
    .set({ status: "completed" })
    .where(eq(schema.feedbackRequests.order_id, order.id));

  return c.json({ success: true, data: saved }, 201);
});

// ─────────────────────────────────────────────────────────────────────────────
// PROTECTED STAFF FEEDBACK DASHBOARD ROUTES (Online + Offline Combined)
// ─────────────────────────────────────────────────────────────────────────────

feedbackRoute.use("*", authMiddleware);
feedbackRoute.use("*", tenantMiddleware);
feedbackRoute.use("*", requireBranch);

feedbackRoute.get("/", async (c) => {
  const { branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const channelFilter = c.req.query("channel");

  const whereClause =
    channelFilter && channelFilter !== "all"
      ? and(eq(schema.customerFeedback.branch_id, branchId), eq(schema.customerFeedback.channel, channelFilter))
      : eq(schema.customerFeedback.branch_id, branchId);

  const items = await db
    .select()
    .from(schema.customerFeedback)
    .where(whereClause)
    .orderBy(desc(schema.customerFeedback.created_at))
    .limit(100);

  const allBranch = await db
    .select({
      rating: schema.customerFeedback.rating,
      channel: schema.customerFeedback.channel,
    })
    .from(schema.customerFeedback)
    .where(eq(schema.customerFeedback.branch_id, branchId));

  const totalCount = allBranch.length;
  const avgRating =
    totalCount > 0
      ? Number((allBranch.reduce((acc, r) => acc + r.rating, 0) / totalCount).toFixed(2))
      : 0;
  const fiveStarPct =
    totalCount > 0
      ? Math.round((allBranch.filter((r) => r.rating === 5).length / totalCount) * 100)
      : 0;

  const byChannel: Record<string, number> = {};
  for (const r of allBranch) {
    byChannel[r.channel] = (byChannel[r.channel] || 0) + 1;
  }

  const [{ count: pendingScheduled }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.feedbackRequests)
    .where(and(eq(schema.feedbackRequests.branch_id, branchId), eq(schema.feedbackRequests.status, "pending")));

  const recentRequests = await db
    .select()
    .from(schema.feedbackRequests)
    .where(eq(schema.feedbackRequests.branch_id, branchId))
    .orderBy(desc(schema.feedbackRequests.created_at))
    .limit(20);

  return c.json({
    success: true,
    data: {
      summary: {
        totalCount,
        averageRating: avgRating,
        fiveStarPct,
        byChannel,
        pendingScheduled,
      },
      items,
      recentRequests,
    },
  });
});

// Staff can log offline dine-in/walk-in feedback directly OR schedule a WhatsApp 30-min request
feedbackRoute.post(
  "/",
  zValidator(
    "json",
    z.object({
      orderId: z.string().uuid().optional().nullable(),
      channel: z.enum(["whatsapp", "dine_in", "takeout", "delivery", "qr", "pos"]).default("dine_in"),
      customerName: z.string().trim().max(120).optional().nullable(),
      customerPhone: z.string().trim().max(40).optional().nullable(),
      rating: z.number().int().min(1).max(5),
      foodRating: z.number().int().min(1).max(5).optional().nullable(),
      serviceRating: z.number().int().min(1).max(5).optional().nullable(),
      comment: z.string().trim().max(1000).optional().nullable(),
      tags: z.array(z.string().trim().max(40)).max(8).optional(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const body = c.req.valid("json");

    const [created] = await db
      .insert(schema.customerFeedback)
      .values({
        organization_id: organizationId,
        branch_id: branchId,
        order_id: body.orderId ?? null,
        channel: body.channel,
        customer_name: body.customerName || null,
        customer_phone: body.customerPhone ? normalizePhone(body.customerPhone) : null,
        rating: body.rating,
        food_rating: body.foodRating ?? null,
        service_rating: body.serviceRating ?? null,
        comment: body.comment || null,
        tags: body.tags || [],
        source: "staff_entry",
      })
      .returning();

    return c.json({ success: true, data: created }, 201);
  },
);

feedbackRoute.post(
  "/schedule",
  zValidator(
    "json",
    z.object({
      orderId: z.string().uuid(),
      customerPhone: z.string().trim().min(7).max(40),
      customerName: z.string().trim().max(120).optional().nullable(),
      channel: z.enum(["whatsapp", "dine_in", "takeout", "delivery", "qr", "pos"]).default("dine_in"),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const body = c.req.valid("json");

    const scheduled = await scheduleOrderFeedback({
      organizationId,
      branchId,
      orderId: body.orderId,
      customerPhone: body.customerPhone,
      customerName: body.customerName,
      channel: body.channel,
    });

    return c.json({ success: true, data: scheduled }, 201);
  },
);

feedbackRoute.post("/process-due", async (c) => {
  const sentCount = await processDueFeedbackRequests();
  return c.json({ success: true, data: { sentCount } });
});

export { feedbackRoute };
