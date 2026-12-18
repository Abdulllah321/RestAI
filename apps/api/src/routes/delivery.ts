import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { calculateZoneQuote, matchDeliveryZone } from "@restai/config";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import {
  getOrCreateWhatsAppSettings,
  normalizePhone,
  scheduleOrderFeedback,
  sendWhatsAppMessage,
} from "../services/whatsapp.service.js";
import { calculateOrderEta } from "../lib/eta.js";
import { publishOrderUpdate, subscribeOrderUpdates } from "../lib/order-live-bus.js";
import { createVoucher } from "../services/finance.service.js";

const deliveryRoute = new Hono<AppEnv>();

function extractWhatsAppPhone(notes?: string | null): string | null {
  if (!notes) return null;
  const m = notes.match(/\[WhatsApp:\s*\+?([0-9]{7,18})\]/i);
  return m ? m[1] : null;
}

function extractAddress(notes?: string | null): string | null {
  if (!notes) return null;
  const m = notes.match(/Address:\s*([^·\n]+)/i);
  return m ? m[1].trim() : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC LIVE TRACKING & MOBILE RIDER PWA ENDPOINTS (No Auth Required)
// ─────────────────────────────────────────────────────────────────────────────

async function loadTrackSnapshot(orderId: string) {
  const [order] = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.id, orderId))
    .limit(1);

  if (!order) return null;

  const [branch] = await db
    .select({
      id: schema.branches.id,
      name: schema.branches.name,
      address: schema.branches.address,
      phone: schema.branches.phone,
      currency: schema.branches.currency,
    })
    .from(schema.branches)
    .where(eq(schema.branches.id, order.branch_id))
    .limit(1);

  const items = await db
    .select({
      id: schema.orderItems.id,
      menuItemId: schema.orderItems.menu_item_id,
      name: schema.orderItems.name,
      quantity: schema.orderItems.quantity,
      unitPriceCents: schema.orderItems.unit_price,
      notes: schema.orderItems.notes,
      preparationTimeMin: schema.menuItems.preparation_time_min,
    })
    .from(schema.orderItems)
    .leftJoin(schema.menuItems, eq(schema.orderItems.menu_item_id, schema.menuItems.id))
    .where(eq(schema.orderItems.order_id, order.id));

  const [delivery] = await db
    .select()
    .from(schema.deliveries)
    .where(eq(schema.deliveries.order_id, order.id))
    .limit(1);

  let rider: {
    id: string;
    name: string;
    phone: string;
    vehicleType: string;
    vehiclePlate: string | null;
    currentLat: number | null;
    currentLng: number | null;
    locationUpdatedAt: Date | null;
  } | null = null;

  if (delivery?.rider_id) {
    const [r] = await db.select().from(schema.riders).where(eq(schema.riders.id, delivery.rider_id)).limit(1);
    if (r) {
      rider = {
        id: r.id,
        name: r.name,
        phone: r.phone,
        vehicleType: r.vehicle_type,
        vehiclePlate: r.vehicle_plate,
        currentLat: r.current_lat,
        currentLng: r.current_lng,
        locationUpdatedAt: r.location_updated_at,
      };
    }
  }

  const lat = delivery?.last_lat ?? rider?.currentLat ?? null;
  const lng = delivery?.last_lng ?? rider?.currentLng ?? null;

  const eta = calculateOrderEta(
    items.map((i) => ({ name: i.name, preparationTimeMin: i.preparationTimeMin, quantity: i.quantity })),
    order.type,
    order.created_at,
  );

  return {
    order: {
      id: order.id,
      orderNumber: order.order_number,
      status: order.status,
      type: order.type,
      customerName: order.customer_name,
      totalCents: order.total,
      createdAt: order.created_at,
    },
    eta,
    branch: branch ?? null,
    items,
    delivery: delivery
      ? {
          id: delivery.id,
          status: delivery.status,
          deliveryAddress: delivery.delivery_address || extractAddress(order.notes),
          lastLat: lat,
          lastLng: lng,
          assignedAt: delivery.assigned_at,
          pickedUpAt: delivery.picked_up_at,
          deliveredAt: delivery.delivered_at,
          updatedAt: delivery.updated_at,
        }
      : null,
    rider,
  };
}

deliveryRoute.get("/public/track/:orderId", async (c) => {
  const orderId = c.req.param("orderId");
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
  if (!isUuid) {
    return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid order ID" } }, 400);
  }
  const snapshot = await loadTrackSnapshot(orderId);
  if (!snapshot) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);
  }
  return c.json({ success: true, data: snapshot });
});

// Real-time Server-Sent Events (SSE) push stream for live kitchen status & rider GPS coordinates
deliveryRoute.get("/public/track/:orderId/stream", async (c) => {
  const orderId = c.req.param("orderId");
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
  if (!isUuid) {
    return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid order ID" } }, 400);
  }

  return streamSSE(c, async (stream) => {
    const initial = await loadTrackSnapshot(orderId);
    if (initial) {
      await stream.writeSSE({ event: "snapshot", data: JSON.stringify(initial) });
    }

    let closed = false;
    const unsubscribe = subscribeOrderUpdates(orderId, async () => {
      if (closed) return;
      const latest = await loadTrackSnapshot(orderId);
      if (latest && !closed) {
        await stream.writeSSE({ event: "snapshot", data: JSON.stringify(latest) }).catch(() => {});
      }
    });

    stream.onAbort(() => {
      closed = true;
      unsubscribe();
    });

    // Keep connection alive with lightweight heartbeats until client disconnects
    while (!closed) {
      await stream.sleep(25_000);
      if (closed) break;
      await stream.writeSSE({ event: "ping", data: String(Date.now()) }).catch(() => {
        closed = true;
      });
    }
    unsubscribe();
  });
});

// Customer Order History by Phone (DB-backed live statuses)
deliveryRoute.get("/public/customer-orders", async (c) => {
  const rawPhone = c.req.query("phone") || "";
  const digits = normalizePhone(rawPhone);
  if (digits.length < 7) {
    return c.json({ success: true, data: [] });
  }
  const tail = digits.slice(-9);

  const recentOrders = await db
    .select()
    .from(schema.orders)
    .orderBy(desc(schema.orders.created_at))
    .limit(120);

  const matched = recentOrders
    .filter((o) => {
      const p = extractWhatsAppPhone(o.notes);
      if (!p) return false;
      const norm = normalizePhone(p);
      return norm === digits || norm.endsWith(tail) || digits.endsWith(norm.slice(-9));
    })
    .slice(0, 20);

  if (!matched.length) {
    return c.json({ success: true, data: [] });
  }

  const orderIds = matched.map((o) => o.id);
  const [itemsRows, deliveryRows] = await Promise.all([
    db
      .select({
        orderId: schema.orderItems.order_id,
        name: schema.orderItems.name,
        quantity: schema.orderItems.quantity,
        preparationTimeMin: schema.menuItems.preparation_time_min,
      })
      .from(schema.orderItems)
      .leftJoin(schema.menuItems, eq(schema.orderItems.menu_item_id, schema.menuItems.id))
      .where(inArray(schema.orderItems.order_id, orderIds)),
    db
      .select({
        delivery: schema.deliveries,
        riderName: schema.riders.name,
        riderPhone: schema.riders.phone,
        riderVehicle: schema.riders.vehicle_type,
      })
      .from(schema.deliveries)
      .leftJoin(schema.riders, eq(schema.deliveries.rider_id, schema.riders.id))
      .where(inArray(schema.deliveries.order_id, orderIds)),
  ]);

  const itemsByOrder = new Map<string, typeof itemsRows>();
  for (const it of itemsRows) {
    const arr = itemsByOrder.get(it.orderId) || [];
    arr.push(it);
    itemsByOrder.set(it.orderId, arr);
  }
  const deliveryByOrder = new Map(deliveryRows.map((d) => [d.delivery.order_id, d]));

  return c.json({
    success: true,
    data: matched.map((o) => {
      const its = itemsByOrder.get(o.id) || [];
      const del = deliveryByOrder.get(o.id);
      const eta = calculateOrderEta(
        its.map((i) => ({ name: i.name, preparationTimeMin: i.preparationTimeMin, quantity: i.quantity })),
        o.type,
        o.created_at,
      );
      return {
        orderId: o.id,
        orderNumber: o.order_number,
        type: o.type,
        status: o.status,
        deliveryStatus: del?.delivery.status || null,
        totalCents: o.total,
        createdAt: o.created_at,
        itemsSummary: its.map((i) => `${i.quantity}× ${i.name}`).join(", "),
        eta,
        rider: del?.riderName
          ? { name: del.riderName, phone: del.riderPhone, vehicleType: del.riderVehicle }
          : null,
        lastLat: del?.delivery.last_lat ?? null,
        lastLng: del?.delivery.last_lng ?? null,
      };
    }),
  });
});

deliveryRoute.post(
  "/public/rider/login",
  zValidator(
    "json",
    z.object({
      phone: z.string().trim().min(6).max(40),
    }),
  ),
  async (c) => {
    const { phone } = c.req.valid("json");
    const digits = normalizePhone(phone);
    if (digits.length < 6) {
      return c.json({ success: false, error: { code: "INVALID_PHONE", message: "Enter a valid phone number" } }, 400);
    }

    const tail = digits.slice(-9);
    const allRiders = await db
      .select()
      .from(schema.riders)
      .where(eq(schema.riders.is_active, true))
      .orderBy(desc(schema.riders.created_at));

    const match = allRiders.find((r) => {
      const rDigits = normalizePhone(r.phone);
      return rDigits === digits || (tail.length >= 7 && rDigits.endsWith(tail));
    });

    if (!match) {
      return c.json(
        {
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "No active rider found with this phone number. Ask your manager to add you in Riders & Delivery.",
          },
        },
        404,
      );
    }

    return c.json({
      success: true,
      data: {
        riderId: match.id,
        name: match.name,
        phone: match.phone,
        vehicleType: match.vehicle_type,
      },
    });
  },
);

deliveryRoute.post(
  "/public/rider/:riderId/availability",
  zValidator(
    "json",
    z.object({
      status: z.enum(["available", "offline"]),
    }),
  ),
  async (c) => {
    const riderId = c.req.param("riderId");
    const { status } = c.req.valid("json");
    const [updated] = await db
      .update(schema.riders)
      .set({ status, updated_at: new Date() })
      .where(eq(schema.riders.id, riderId))
      .returning();

    if (!updated) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);
    }
    return c.json({ success: true, data: { status: updated.status } });
  },
);

deliveryRoute.get("/public/rider/:riderId", async (c) => {
  const riderId = c.req.param("riderId");
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(riderId);
  if (!isUuid) {
    return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid rider ID" } }, 400);
  }

  const [rider] = await db
    .select()
    .from(schema.riders)
    .where(eq(schema.riders.id, riderId))
    .limit(1);

  if (!rider) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);
  }

  const [branch] = await db
    .select({
      name: schema.branches.name,
      address: schema.branches.address,
      phone: schema.branches.phone,
      currency: schema.branches.currency,
    })
    .from(schema.branches)
    .where(eq(schema.branches.id, rider.branch_id))
    .limit(1);

  const assignedDeliveries = await db
    .select({
      delivery: schema.deliveries,
      orderNumber: schema.orders.order_number,
      orderStatus: schema.orders.status,
      orderTotalCents: schema.orders.total,
      orderNotes: schema.orders.notes,
      orderCustomerName: schema.orders.customer_name,
    })
    .from(schema.deliveries)
    .innerJoin(schema.orders, eq(schema.deliveries.order_id, schema.orders.id))
    .where(
      and(
        eq(schema.deliveries.rider_id, rider.id),
        inArray(schema.deliveries.status, ["assigned", "picked_up", "on_the_way"]),
      ),
    )
    .orderBy(desc(schema.deliveries.assigned_at));

  const activeOrderIds = assignedDeliveries.map((d) => d.delivery.order_id);
  const activeItems = activeOrderIds.length
    ? await db
        .select({
          orderId: schema.orderItems.order_id,
          name: schema.orderItems.name,
          quantity: schema.orderItems.quantity,
          notes: schema.orderItems.notes,
        })
        .from(schema.orderItems)
        .where(inArray(schema.orderItems.order_id, activeOrderIds))
    : [];

  const itemsByOrder = new Map<string, Array<{ name: string; quantity: number; notes: string | null }>>();
  for (const it of activeItems) {
    const arr = itemsByOrder.get(it.orderId) || [];
    arr.push({ name: it.name, quantity: it.quantity, notes: it.notes });
    itemsByOrder.set(it.orderId, arr);
  }

  const completedDeliveries = await db
    .select({
      delivery: schema.deliveries,
      orderNumber: schema.orders.order_number,
      orderTotalCents: schema.orders.total,
      orderCustomerName: schema.orders.customer_name,
    })
    .from(schema.deliveries)
    .innerJoin(schema.orders, eq(schema.deliveries.order_id, schema.orders.id))
    .where(
      and(
        eq(schema.deliveries.rider_id, rider.id),
        eq(schema.deliveries.status, "delivered"),
      ),
    )
    .orderBy(desc(schema.deliveries.delivered_at))
    .limit(25);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const deliveredTodayRows = completedDeliveries.filter(
    (r) => r.delivery.delivered_at && new Date(r.delivery.delivered_at) >= startOfToday,
  );

  return c.json({
    success: true,
    data: {
      rider: {
        id: rider.id,
        name: rider.name,
        phone: rider.phone,
        vehicleType: rider.vehicle_type,
        vehiclePlate: rider.vehicle_plate,
        status: rider.status,
        currentLat: rider.current_lat,
        currentLng: rider.current_lng,
        locationUpdatedAt: rider.location_updated_at,
      },
      branch: branch ?? null,
      stats: {
        activeCount: assignedDeliveries.length,
        deliveredToday: deliveredTodayRows.length,
        totalDelivered: completedDeliveries.length,
        todayOrderValueCents: deliveredTodayRows.reduce((s, r) => s + r.orderTotalCents, 0),
      },
      deliveries: assignedDeliveries.map((row) => ({
        id: row.delivery.id,
        orderId: row.delivery.order_id,
        orderNumber: row.orderNumber,
        orderTotalCents: row.orderTotalCents,
        status: row.delivery.status,
        customerName: row.delivery.customer_name || row.orderCustomerName || "Guest",
        customerPhone: row.delivery.customer_phone || extractWhatsAppPhone(row.orderNotes),
        deliveryAddress: row.delivery.delivery_address || extractAddress(row.orderNotes),
        assignedAt: row.delivery.assigned_at,
        pickedUpAt: row.delivery.picked_up_at,
        items: itemsByOrder.get(row.delivery.order_id) || [],
      })),
      history: completedDeliveries.map((row) => ({
        id: row.delivery.id,
        orderNumber: row.orderNumber,
        customerName: row.delivery.customer_name || row.orderCustomerName || "Guest",
        orderTotalCents: row.orderTotalCents,
        deliveredAt: row.delivery.delivered_at,
        deliveryAddress: row.delivery.delivery_address,
      })),
    },
  });
});

deliveryRoute.post(
  "/public/rider/:riderId/location",
  zValidator(
    "json",
    z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    }),
  ),
  async (c) => {
    const riderId = c.req.param("riderId");
    const { lat, lng } = c.req.valid("json");
    const now = new Date();

    const [updated] = await db
      .update(schema.riders)
      .set({
        current_lat: lat,
        current_lng: lng,
        location_updated_at: now,
        updated_at: now,
      })
      .where(eq(schema.riders.id, riderId))
      .returning();

    if (!updated) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);
    }

    const updatedDeliveries = await db
      .update(schema.deliveries)
      .set({ last_lat: lat, last_lng: lng, updated_at: now })
      .where(
        and(
          eq(schema.deliveries.rider_id, riderId),
          inArray(schema.deliveries.status, ["assigned", "picked_up", "on_the_way"]),
        ),
      )
      .returning({ order_id: schema.deliveries.order_id });

    // Push live GPS coordinates immediately to every watching Customer App SSE stream
    for (const d of updatedDeliveries) {
      publishOrderUpdate(d.order_id, "location", { lat, lng });
    }

    return c.json({ success: true, data: { lat, lng, updatedAt: now } });
  },
);

deliveryRoute.post(
  "/public/delivery/:deliveryId/status",
  zValidator(
    "json",
    z.object({
      riderId: z.string().uuid(),
      status: z.enum(["picked_up", "on_the_way", "delivered"]),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    }),
  ),
  async (c) => {
    const deliveryId = c.req.param("deliveryId");
    const body = c.req.valid("json");

    const [existing] = await db
      .select()
      .from(schema.deliveries)
      .where(and(eq(schema.deliveries.id, deliveryId), eq(schema.deliveries.rider_id, body.riderId)))
      .limit(1);

    if (!existing) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Delivery not found" } }, 404);
    }

    const now = new Date();
    const [updated] = await db
      .update(schema.deliveries)
      .set({
        status: body.status,
        ...(body.status === "picked_up" ? { picked_up_at: now } : {}),
        ...(body.status === "delivered" ? { delivered_at: now } : {}),
        ...(body.lat !== undefined && body.lng !== undefined ? { last_lat: body.lat, last_lng: body.lng } : {}),
        updated_at: now,
      })
      .where(eq(schema.deliveries.id, deliveryId))
      .returning();

    const [rider] = await db.select().from(schema.riders).where(eq(schema.riders.id, body.riderId)).limit(1);
    const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, existing.order_id)).limit(1);

    if (body.status === "delivered") {
      const codAmount = existing.is_cod ? (order?.total || 0) + (existing.delivery_fee_cents || 0) : 0;
      await db
        .update(schema.deliveries)
        .set({ cod_collected_cents: codAmount })
        .where(eq(schema.deliveries.id, deliveryId));

      await db
        .update(schema.orders)
        .set({ status: "completed", updated_at: now })
        .where(eq(schema.orders.id, existing.order_id));

      // Free up rider if they have no other active deliveries
      const otherActive = await db
        .select({ id: schema.deliveries.id })
        .from(schema.deliveries)
        .where(
          and(
            eq(schema.deliveries.rider_id, body.riderId),
            inArray(schema.deliveries.status, ["assigned", "picked_up", "on_the_way"]),
          ),
        );
      if (otherActive.length === 0) {
        await db
          .update(schema.riders)
          .set({ status: "available", updated_at: now })
          .where(eq(schema.riders.id, body.riderId));
      }
    }

    // Push real-time WhatsApp update to customer
    const phone = existing.customer_phone || extractWhatsAppPhone(order?.notes);
    if (phone && order) {
      const settings = await getOrCreateWhatsAppSettings(existing.organization_id, existing.branch_id);
      const baseUrl = (settings.menu_base_url || "http://localhost:4000").replace(/\/+$/, "");
      const trackUrl = `${baseUrl}/track/${order.id}`;
      const riderLabel = rider
        ? `${rider.name} (${rider.vehicle_type}${rider.vehicle_plate ? ` · ${rider.vehicle_plate}` : ""})`
        : "Your rider";

      let msg = "";
      if (body.status === "picked_up") {
        msg = [
          `📦 *Order #${order.order_number} Picked Up!*`,
          `${riderLabel} has picked up your freshly prepared order.`,
          rider?.phone ? `📞 Rider Phone: ${rider.phone}` : null,
          `📍 Track live location: ${trackUrl}`,
        ]
          .filter(Boolean)
          .join("\n");
      } else if (body.status === "on_the_way") {
        msg = [
          `🛵 *Order #${order.order_number} is On the Way!*`,
          `${riderLabel} is heading to your location right now.`,
          rider?.phone ? `📞 Rider Phone: ${rider.phone}` : null,
          `📍 Live GPS Tracker: ${trackUrl}`,
        ]
          .filter(Boolean)
          .join("\n");
      } else if (body.status === "delivered") {
        msg = [
          `🎉 *Order #${order.order_number} Delivered!*`,
          `Thank you for ordering with *${settings.business_name || "us"}*. Enjoy your meal!`,
          `⭐ Share a quick rating: ${baseUrl}/feedback/${order.id}`,
        ].join("\n");

        // Ensure 30-min post-delivery feedback is scheduled
        await scheduleOrderFeedback({
          organizationId: existing.organization_id,
          branchId: existing.branch_id,
          orderId: order.id,
          customerPhone: phone,
          customerName: existing.customer_name || order.customer_name || undefined,
          channel: "whatsapp",
        });
      }

      if (msg) {
        // Enqueue asynchronously into anti-ban paced WhatsApp queue (never blocks rider HTTP tap)
        void sendWhatsAppMessage({
          organizationId: existing.organization_id,
          branchId: existing.branch_id,
          phoneNumber: phone,
          customerName: existing.customer_name || order.customer_name || undefined,
          body: msg,
          messageType: "delivery_update",
          orderId: order.id,
        }).catch(() => {});
      }
    }

    publishOrderUpdate(existing.order_id, "status", { deliveryStatus: body.status });

    return c.json({ success: true, data: updated });
  },
);

// Public Delivery Zones & Dynamic Fee Quote (No Auth Required)
deliveryRoute.get("/public/zones/:branchSlug", async (c) => {
  const slug = c.req.param("branchSlug");
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
  const [branch] = await db
    .select({ id: schema.branches.id })
    .from(schema.branches)
    .where(isUuid ? eq(schema.branches.id, slug) : eq(schema.branches.slug, slug))
    .limit(1);
  if (!branch) return c.json({ success: true, data: [] });

  const zones = await db
    .select()
    .from(schema.deliveryZones)
    .where(and(eq(schema.deliveryZones.branch_id, branch.id), eq(schema.deliveryZones.is_active, true)))
    .orderBy(asc(schema.deliveryZones.sort_order), asc(schema.deliveryZones.fee_cents));

  return c.json({ success: true, data: zones });
});

deliveryRoute.post(
  "/public/quote",
  zValidator(
    "json",
    z.object({
      branchSlug: z.string().min(1),
      zoneId: z.string().uuid().optional().nullable(),
      address: z.string().optional().nullable(),
      lat: z.number().min(-90).max(90).optional().nullable(),
      lng: z.number().min(-180).max(180).optional().nullable(),
      subtotalCents: z.number().int().min(0),
    }),
  ),
  async (c) => {
    const body = c.req.valid("json");
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.branchSlug);
    const [branch] = await db
      .select({ id: schema.branches.id, settings: schema.branches.settings })
      .from(schema.branches)
      .where(isUuid ? eq(schema.branches.id, body.branchSlug) : eq(schema.branches.slug, body.branchSlug))
      .limit(1);
    if (!branch) {
      return c.json({
        success: true,
        data: { zone: null, deliveryFeeCents: 0, freeDeliveryApplied: false, remainingForFreeCents: 0, estimatedExtraMin: 0 },
      });
    }

    const zones = await db
      .select()
      .from(schema.deliveryZones)
      .where(and(eq(schema.deliveryZones.branch_id, branch.id), eq(schema.deliveryZones.is_active, true)))
      .orderBy(asc(schema.deliveryZones.sort_order), asc(schema.deliveryZones.fee_cents));

    const branchLoc = (branch.settings as Record<string, any> | null)?.location;
    const match = matchDeliveryZone(zones, {
      zoneId: body.zoneId ?? null,
      address: body.address ?? null,
      customerLat: body.lat ?? null,
      customerLng: body.lng ?? null,
      branchLat: typeof branchLoc?.lat === "number" ? branchLoc.lat : null,
      branchLng: typeof branchLoc?.lng === "number" ? branchLoc.lng : null,
    });
    const matched = match?.zone ?? null;
    const quote = calculateZoneQuote(matched, body.subtotalCents);

    return c.json({
      success: true,
      data: {
        zone: matched,
        matchedRule: match?.matchedRule ?? null,
        matchedDetail: match?.matchedDetail ?? null,
        matchType: match?.matchType ?? null,
        distanceKm: match?.distanceKm ?? null,
        ...quote,
      },
    });
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// PROTECTED STAFF RIDERS & DISPATCH ROUTES
// ─────────────────────────────────────────────────────────────────────────────

deliveryRoute.use("*", authMiddleware);
deliveryRoute.use("*", tenantMiddleware);
deliveryRoute.use("*", requireBranch);

deliveryRoute.get("/riders", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const ridersList = await db
    .select()
    .from(schema.riders)
    .where(and(eq(schema.riders.organization_id, organizationId), eq(schema.riders.branch_id, branchId)))
    .orderBy(desc(schema.riders.created_at));

  const activeDeliveries = await db
    .select()
    .from(schema.deliveries)
    .where(
      and(
        eq(schema.deliveries.branch_id, branchId),
        inArray(schema.deliveries.status, ["assigned", "picked_up", "on_the_way"]),
      ),
    );

  const countByRider = new Map<string, number>();
  for (const d of activeDeliveries) {
    if (d.rider_id) countByRider.set(d.rider_id, (countByRider.get(d.rider_id) || 0) + 1);
  }

  return c.json({
    success: true,
    data: ridersList.map((r) => ({
      ...r,
      active_deliveries: countByRider.get(r.id) || 0,
    })),
  });
});

const riderCreateSchema = z.object({
  name: z.string().trim().min(1).max(140),
  phone: z.string().trim().min(7).max(40),
  vehicleType: z.enum(["motorbike", "car", "bicycle", "scooter"]).default("motorbike"),
  vehiclePlate: z.string().trim().max(40).optional().nullable(),
});

deliveryRoute.post("/riders", zValidator("json", riderCreateSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const body = c.req.valid("json");

  const [created] = await db
    .insert(schema.riders)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      name: body.name,
      phone: body.phone,
      vehicle_type: body.vehicleType,
      vehicle_plate: body.vehiclePlate || null,
      status: "available",
    })
    .returning();

  return c.json({ success: true, data: created }, 201);
});

deliveryRoute.patch(
  "/riders/:id",
  zValidator(
    "json",
    z.object({
      name: z.string().trim().min(1).max(140).optional(),
      phone: z.string().trim().min(7).max(40).optional(),
      vehicleType: z.enum(["motorbike", "car", "bicycle", "scooter"]).optional(),
      vehiclePlate: z.string().trim().max(40).optional().nullable(),
      status: z.enum(["available", "on_delivery", "offline"]).optional(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const [updated] = await db
      .update(schema.riders)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.vehicleType !== undefined ? { vehicle_type: body.vehicleType } : {}),
        ...(body.vehiclePlate !== undefined ? { vehicle_plate: body.vehiclePlate } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        updated_at: new Date(),
      })
      .where(
        and(
          eq(schema.riders.id, id),
          eq(schema.riders.organization_id, organizationId),
          eq(schema.riders.branch_id, branchId),
        ),
      )
      .returning();

    if (!updated) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);
    }
    return c.json({ success: true, data: updated });
  },
);

deliveryRoute.delete("/riders/:id", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const id = c.req.param("id");

  const [deleted] = await db
    .delete(schema.riders)
    .where(
      and(
        eq(schema.riders.id, id),
        eq(schema.riders.organization_id, organizationId),
        eq(schema.riders.branch_id, branchId),
      ),
    )
    .returning();

  if (!deleted) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);
  }
  return c.json({ success: true, data: { id: deleted.id } });
});

deliveryRoute.get("/active", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const deliveryRows = await db
    .select({
      delivery: schema.deliveries,
      orderNumber: schema.orders.order_number,
      orderTotalCents: schema.orders.total,
      orderStatus: schema.orders.status,
      orderCustomerName: schema.orders.customer_name,
      orderNotes: schema.orders.notes,
      riderName: schema.riders.name,
      riderPhone: schema.riders.phone,
      riderVehicle: schema.riders.vehicle_type,
    })
    .from(schema.deliveries)
    .innerJoin(schema.orders, eq(schema.deliveries.order_id, schema.orders.id))
    .leftJoin(schema.riders, eq(schema.deliveries.rider_id, schema.riders.id))
    .where(and(eq(schema.deliveries.organization_id, organizationId), eq(schema.deliveries.branch_id, branchId)))
    .orderBy(desc(schema.deliveries.updated_at))
    .limit(40);

  const assignedOrderIds = new Set(deliveryRows.map((d) => d.delivery.order_id));

  const openOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.organization_id, organizationId),
        eq(schema.orders.branch_id, branchId),
        inArray(schema.orders.type, ["delivery", "takeout"]),
        inArray(schema.orders.status, ["pending", "confirmed", "preparing", "ready"]),
      ),
    )
    .orderBy(desc(schema.orders.created_at))
    .limit(30);

  const unassignedOrders = openOrders
    .filter((o) => !assignedOrderIds.has(o.id))
    .map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      type: o.type,
      status: o.status,
      totalCents: o.total,
      customerName: o.customer_name || "Guest",
      customerPhone: extractWhatsAppPhone(o.notes),
      deliveryAddress: extractAddress(o.notes),
      createdAt: o.created_at,
    }));

  return c.json({
    success: true,
    data: {
      deliveries: deliveryRows.map((r) => ({
        ...r.delivery,
        order_number: r.orderNumber,
        order_total_cents: r.orderTotalCents,
        order_status: r.orderStatus,
        customer_name: r.delivery.customer_name || r.orderCustomerName || "Guest",
        customer_phone: r.delivery.customer_phone || extractWhatsAppPhone(r.orderNotes),
        delivery_address: r.delivery.delivery_address || extractAddress(r.orderNotes),
        rider_name: r.riderName,
        rider_phone: r.riderPhone,
        rider_vehicle: r.riderVehicle,
      })),
      unassignedOrders,
    },
  });
});

deliveryRoute.post(
  "/assign",
  zValidator(
    "json",
    z.object({
      orderId: z.string().uuid(),
      riderId: z.string().uuid(),
      customerPhone: z.string().trim().max(40).optional(),
      deliveryAddress: z.string().trim().max(400).optional(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const body = c.req.valid("json");

    const [order] = await db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.id, body.orderId), eq(schema.orders.branch_id, branchId)))
      .limit(1);
    if (!order) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Order not found" } }, 404);

    const [rider] = await db
      .select()
      .from(schema.riders)
      .where(and(eq(schema.riders.id, body.riderId), eq(schema.riders.branch_id, branchId)))
      .limit(1);
    if (!rider) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);

    const phone = body.customerPhone ? normalizePhone(body.customerPhone) : extractWhatsAppPhone(order.notes);
    const address = body.deliveryAddress || extractAddress(order.notes);

    const [existing] = await db
      .select()
      .from(schema.deliveries)
      .where(eq(schema.deliveries.order_id, order.id))
      .limit(1);

    const now = new Date();
    let delivery;
    if (existing) {
      [delivery] = await db
        .update(schema.deliveries)
        .set({
          rider_id: rider.id,
          customer_name: order.customer_name || existing.customer_name,
          customer_phone: phone || existing.customer_phone,
          delivery_address: address || existing.delivery_address,
          status: existing.status === "delivered" ? "delivered" : "assigned",
          last_lat: rider.current_lat ?? existing.last_lat,
          last_lng: rider.current_lng ?? existing.last_lng,
          updated_at: now,
        })
        .where(eq(schema.deliveries.id, existing.id))
        .returning();
    } else {
      [delivery] = await db
        .insert(schema.deliveries)
        .values({
          organization_id: organizationId,
          branch_id: branchId,
          order_id: order.id,
          rider_id: rider.id,
          customer_name: order.customer_name,
          customer_phone: phone,
          delivery_address: address,
          status: "assigned",
          last_lat: rider.current_lat,
          last_lng: rider.current_lng,
        })
        .returning();
    }

    await db
      .update(schema.riders)
      .set({ status: "on_delivery", updated_at: now })
      .where(eq(schema.riders.id, rider.id));

    let whatsappSent = false;
    if (phone) {
      const settings = await getOrCreateWhatsAppSettings(organizationId, branchId);
      const baseUrl = (settings.menu_base_url || "http://localhost:4000").replace(/\/+$/, "");
      const trackUrl = `${baseUrl}/track/${order.id}`;

      const msg = [
        `🛵 *Rider Assigned — Order #${order.order_number}*`,
        `Rider: *${rider.name}* (${rider.vehicle_type}${rider.vehicle_plate ? ` · ${rider.vehicle_plate}` : ""})`,
        `📞 Rider Phone: ${rider.phone}`,
        `📍 Track Live Location: ${trackUrl}`,
      ].join("\n");

      void sendWhatsAppMessage({
        organizationId,
        branchId,
        phoneNumber: phone,
        customerName: order.customer_name || undefined,
        body: msg,
        messageType: "delivery_assigned",
        orderId: order.id,
      }).catch(() => {});
      whatsappSent = true;
    }

    publishOrderUpdate(order.id, "assigned", { riderId: rider.id, riderName: rider.name });

    return c.json({ success: true, data: { delivery, whatsappSent } }, 201);
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// DELIVERY ZONES & DYNAMIC FEES CRUD
// ─────────────────────────────────────────────────────────────────────────────

deliveryRoute.get("/zones", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const zones = await db
    .select()
    .from(schema.deliveryZones)
    .where(and(eq(schema.deliveryZones.organization_id, organizationId), eq(schema.deliveryZones.branch_id, branchId)))
    .orderBy(asc(schema.deliveryZones.sort_order), asc(schema.deliveryZones.fee_cents));
  return c.json({ success: true, data: zones });
});

const zoneSchema = z.object({
  name: z.string().trim().min(1).max(160),
  keywords: z.string().trim().max(1000).default(""),
  feeCents: z.number().int().min(0),
  freeDeliveryMinCents: z.number().int().min(0).nullable().optional(),
  estimatedExtraMin: z.number().int().min(0).max(180).default(0),
  maxDistanceKm: z.number().min(0.1).max(200).nullable().optional(),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean().default(true),
});

const zoneUpdateSchema = zoneSchema.partial();

deliveryRoute.post("/zones", zValidator("json", zoneSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const body = c.req.valid("json");
  const [created] = await db
    .insert(schema.deliveryZones)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      name: body.name,
      keywords: body.keywords,
      fee_cents: body.feeCents,
      free_delivery_min_cents: body.freeDeliveryMinCents ?? null,
      estimated_extra_min: body.estimatedExtraMin,
      max_distance_km: body.maxDistanceKm ?? null,
      sort_order: body.sortOrder,
      is_active: body.isActive,
    })
    .returning();
  return c.json({ success: true, data: created }, 201);
});

deliveryRoute.patch("/zones/:id", zValidator("json", zoneUpdateSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const body = c.req.valid("json");
  const updates: Record<string, unknown> = { updated_at: new Date() };
  if (body.name !== undefined) updates.name = body.name;
  if (body.keywords !== undefined) updates.keywords = body.keywords;
  if (body.feeCents !== undefined) updates.fee_cents = body.feeCents;
  if (body.freeDeliveryMinCents !== undefined) updates.free_delivery_min_cents = body.freeDeliveryMinCents;
  if (body.estimatedExtraMin !== undefined) updates.estimated_extra_min = body.estimatedExtraMin;
  if (body.maxDistanceKm !== undefined) updates.max_distance_km = body.maxDistanceKm;
  if (body.sortOrder !== undefined) updates.sort_order = body.sortOrder;
  if (body.isActive !== undefined) updates.is_active = body.isActive;

  const [updated] = await db
    .update(schema.deliveryZones)
    .set(updates)
    .where(
      and(
        eq(schema.deliveryZones.id, c.req.param("id")),
        eq(schema.deliveryZones.organization_id, organizationId),
        eq(schema.deliveryZones.branch_id, branchId),
      ),
    )
    .returning();
  if (!updated) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Zone not found" } }, 404);
  return c.json({ success: true, data: updated });
});

deliveryRoute.delete("/zones/:id", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const [deleted] = await db
    .delete(schema.deliveryZones)
    .where(
      and(
        eq(schema.deliveryZones.id, c.req.param("id")),
        eq(schema.deliveryZones.organization_id, organizationId),
        eq(schema.deliveryZones.branch_id, branchId),
      ),
    )
    .returning();
  if (!deleted) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Zone not found" } }, 404);
  return c.json({ success: true, data: { id: deleted.id } });
});

// ─────────────────────────────────────────────────────────────────────────────
// RIDER CASH-ON-DELIVERY (COD) SETTLEMENT -> AUTO FINANCE RV VOUCHER
// ─────────────────────────────────────────────────────────────────────────────

deliveryRoute.get("/cod-summary", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const ridersList = await db
    .select()
    .from(schema.riders)
    .where(and(eq(schema.riders.organization_id, organizationId), eq(schema.riders.branch_id, branchId)))
    .orderBy(asc(schema.riders.name));

  const unsettledDeliveries = await db
    .select({
      id: schema.deliveries.id,
      rider_id: schema.deliveries.rider_id,
      cod_collected_cents: schema.deliveries.cod_collected_cents,
      order_total: schema.orders.total,
    })
    .from(schema.deliveries)
    .innerJoin(schema.orders, eq(schema.deliveries.order_id, schema.orders.id))
    .where(
      and(
        eq(schema.deliveries.branch_id, branchId),
        eq(schema.deliveries.status, "delivered"),
        eq(schema.deliveries.is_cod, true),
        isNull(schema.deliveries.settlement_id),
      ),
    );

  const unsettledByRider = new Map<string, { count: number; cents: number }>();
  for (const d of unsettledDeliveries) {
    if (!d.rider_id) continue;
    const amt = d.cod_collected_cents > 0 ? d.cod_collected_cents : d.order_total;
    const cur = unsettledByRider.get(d.rider_id) || { count: 0, cents: 0 };
    cur.count += 1;
    cur.cents += amt;
    unsettledByRider.set(d.rider_id, cur);
  }

  const settlements = await db
    .select({
      settlement: schema.riderCodSettlements,
      riderName: schema.riders.name,
    })
    .from(schema.riderCodSettlements)
    .innerJoin(schema.riders, eq(schema.riderCodSettlements.rider_id, schema.riders.id))
    .where(eq(schema.riderCodSettlements.branch_id, branchId))
    .orderBy(desc(schema.riderCodSettlements.settled_at))
    .limit(30);

  return c.json({
    success: true,
    data: {
      riders: ridersList.map((r) => {
        const u = unsettledByRider.get(r.id) || { count: 0, cents: 0 };
        return {
          riderId: r.id,
          name: r.name,
          phone: r.phone,
          unsettledCount: u.count,
          unsettledCodCents: u.cents,
        };
      }),
      settlements: settlements.map((s) => ({
        ...s.settlement,
        rider_name: s.riderName,
      })),
    },
  });
});

deliveryRoute.post(
  "/cod-settle",
  zValidator(
    "json",
    z.object({
      riderId: z.string().uuid(),
      notes: z.string().trim().max(400).optional().nullable(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    const user = c.get("user") as any;
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const { riderId, notes } = c.req.valid("json");

    const [rider] = await db
      .select()
      .from(schema.riders)
      .where(and(eq(schema.riders.id, riderId), eq(schema.riders.branch_id, branchId)))
      .limit(1);
    if (!rider) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Rider not found" } }, 404);

    const pending = await db
      .select({
        id: schema.deliveries.id,
        cod_collected_cents: schema.deliveries.cod_collected_cents,
        order_total: schema.orders.total,
      })
      .from(schema.deliveries)
      .innerJoin(schema.orders, eq(schema.deliveries.order_id, schema.orders.id))
      .where(
        and(
          eq(schema.deliveries.branch_id, branchId),
          eq(schema.deliveries.rider_id, riderId),
          eq(schema.deliveries.status, "delivered"),
          eq(schema.deliveries.is_cod, true),
          isNull(schema.deliveries.settlement_id),
        ),
      );

    if (pending.length === 0) {
      return c.json({ success: false, error: { code: "NOTHING_TO_SETTLE", message: "No unsettled COD deliveries for this rider" } }, 400);
    }

    const totalCents = pending.reduce((s, d) => s + (d.cod_collected_cents > 0 ? d.cod_collected_cents : d.order_total), 0);

    // Automatically generate a balanced Finance RV (Pending Approval) if account mappings exist
    let voucherId: string | null = null;
    let voucherNumber: string | null = null;
    try {
      const mappings = await db
        .select()
        .from(schema.financeAccountMappings)
        .where(eq(schema.financeAccountMappings.organization_id, organizationId));
      const mapByKey = new Map(mappings.map((m) => [m.mapping_key, m.account_id]));
      const cashAcc = mapByKey.get("payment:cash");
      const salesAcc = mapByKey.get("revenue:pos_sales");

      if (cashAcc && salesAcc && totalCents > 0) {
        const res = await createVoucher({
          organizationId,
          branchId,
          voucherType: "RV",
          voucherDate: new Date(),
          status: "pending_approval",
          reference: `COD-${rider.name.slice(0, 12).toUpperCase().replace(/\s+/g, "")}`,
          narration: `Rider COD Cash Handover — ${rider.name} (${pending.length} deliveries)${notes ? ` · ${notes}` : ""}`,
          sourceType: "rider_cod_settlement",
          createdBy: user?.id ?? null,
          lines: [
            {
              accountId: cashAcc,
              description: `COD Cash deposited by ${rider.name}`,
              partyName: rider.name,
              debitCents: totalCents,
              creditCents: 0,
            },
            {
              accountId: salesAcc,
              description: `COD Delivery Sales settled (${pending.length} orders)`,
              partyName: rider.name,
              debitCents: 0,
              creditCents: totalCents,
            },
          ],
        });
        voucherId = res.voucher.id;
        voucherNumber = res.voucher.voucher_number;
      }
    } catch {
      // Non-blocking: settlement still records cleanly even if COA isn't mapped yet
    }

    const [settlement] = await db
      .insert(schema.riderCodSettlements)
      .values({
        organization_id: organizationId,
        branch_id: branchId,
        rider_id: riderId,
        delivery_count: pending.length,
        total_cod_cents: totalCents,
        voucher_id: voucherId,
        voucher_number: voucherNumber,
        notes: notes ?? null,
        settled_by: user?.id ?? null,
      })
      .returning();

    await db
      .update(schema.deliveries)
      .set({ settlement_id: settlement.id, updated_at: new Date() })
      .where(inArray(schema.deliveries.id, pending.map((p) => p.id)));

    return c.json({ success: true, data: settlement }, 201);
  },
);

// Branch GPS origin pin for GPS distance-based delivery zones (Phase 11)
deliveryRoute.get("/branch-location", async (c) => {
  const { branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const [branch] = await db
    .select({ settings: schema.branches.settings, address: schema.branches.address })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);
  const loc = (branch?.settings as Record<string, any> | null)?.location || null;
  return c.json({
    success: true,
    data: {
      lat: typeof loc?.lat === "number" ? loc.lat : null,
      lng: typeof loc?.lng === "number" ? loc.lng : null,
      address: branch?.address || null,
    },
  });
});

deliveryRoute.put(
  "/branch-location",
  zValidator("json", z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })),
  async (c) => {
    const { branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const { lat, lng } = c.req.valid("json");
    const [branch] = await db
      .select({ settings: schema.branches.settings })
      .from(schema.branches)
      .where(eq(schema.branches.id, branchId))
      .limit(1);
    if (!branch) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Branch not found" } }, 404);
    const root = (branch.settings as Record<string, unknown> | null) || {};
    await db
      .update(schema.branches)
      .set({ settings: { ...root, location: { lat, lng } }, updated_at: new Date() })
      .where(eq(schema.branches.id, branchId));
    return c.json({ success: true, data: { lat, lng } });
  },
);

export { deliveryRoute };
