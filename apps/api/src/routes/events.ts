import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { formatMoney } from "@restai/config";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { auditFromContext } from "../lib/audit.js";
import { createOrder, OrderValidationError } from "../services/order.service.js";
import { realtime } from "../infrastructure/container.js";
import { getOrCreateWhatsAppSettings, sendWhatsAppMessage } from "../services/whatsapp.service.js";

const eventsRoute = new Hono<AppEnv>();

eventsRoute.use("*", authMiddleware);
eventsRoute.use("*", tenantMiddleware);
eventsRoute.use("*", requireBranch);

const DEFAULT_EQUIPMENT = [
  { label: "Chafing dishes & fuel sternos", done: false },
  { label: "Biryani degs & heavy serving spoons", done: false },
  { label: "Charcoal BBQ grill & seekh skewers", done: false },
  { label: "Portable Tandoor & naan station", done: false },
  { label: "Plates, cups, napkins & cutlery", done: false },
];

const eventMenuItemInput = z.object({
  menuItemId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(255),
  categoryLabel: z.string().trim().min(1).max(100).default("Main Course"),
  unitLabel: z.string().trim().min(1).max(50).default("tray"),
  quantity: z.number().int().min(1).max(500).default(1),
  unitPriceCents: z.number().int().min(0).default(0),
  prepNotes: z.string().max(500).optional().nullable(),
});

const staffAssignInput = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(40).optional(),
});

const equipmentItemInput = z.object({
  label: z.string().trim().min(1).max(200),
  done: z.boolean().default(false),
});

const createEventSchema = z.object({
  title: z.string().trim().min(1, "Event title is required").max(255),
  eventType: z
    .enum([
      "wedding",
      "mehndi_sangeet",
      "walima",
      "nikkah",
      "corporate",
      "birthday",
      "eid_gathering",
      "catering_drop",
      "other",
    ])
    .default("wedding"),
  status: z
    .enum(["inquiry", "quoted", "confirmed", "in_prep", "completed", "cancelled"])
    .default("inquiry"),
  eventDate: z.string().min(1),
  endDate: z.string().nullable().optional(),
  guestCount: z.number().int().min(1).max(50000).default(50),
  venueId: z.string().uuid().nullable().optional(),
  venueName: z.string().trim().max(255).nullable().optional(),
  venueAddress: z.string().max(1000).nullable().optional(),
  serviceStyle: z
    .enum([
      "full_theka",
      "live_bbq_tandoor",
      "buffet_setup",
      "drop_off_trays",
      "in_house_banquet",
    ])
    .default("full_theka"),
  hostName: z.string().trim().min(1, "Client name is required").max(255),
  hostPhone: z.string().trim().max(40).nullable().optional(),
  hostEmail: z.string().trim().max(255).nullable().optional(),
  packageId: z.string().uuid().nullable().optional(),
  packageName: z.string().trim().max(255).nullable().optional(),
  pricePerGuestCents: z.number().int().min(0).default(0),
  setupFeeCents: z.number().int().min(0).default(0),
  serviceChargeCents: z.number().int().min(0).default(0),
  discountCents: z.number().int().min(0).default(0),
  depositDueCents: z.number().int().min(0).default(0),
  dietaryNotes: z.string().max(2000).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  staffAssigned: z.array(staffAssignInput).max(50).optional(),
  equipmentChecklist: z.array(equipmentItemInput).max(50).optional(),
  items: z.array(eventMenuItemInput).max(100).optional(),
});

const updateEventSchema = createEventSchema.partial();

const recordPaymentSchema = z.object({
  amountCents: z.number().int().min(1, "Payment amount must be positive"),
  method: z.enum(["card", "cash", "zelle", "transfer", "check", "other"]).default("card"),
  milestone: z.enum(["deposit", "installment", "final_balance"]).default("deposit"),
  reference: z.string().trim().max(255).optional(),
  notes: z.string().max(1000).optional(),
});

function computeTotals(params: {
  guestCount: number;
  pricePerGuestCents: number;
  setupFeeCents: number;
  serviceChargeCents: number;
  discountCents: number;
  taxRateBps: number;
  items: Array<{ quantity: number; unitPriceCents: number }>;
}) {
  const packageTotal = params.guestCount * params.pricePerGuestCents;
  const itemsTotal = params.items.reduce(
    (sum, it) => sum + it.quantity * it.unitPriceCents,
    0,
  );
  const taxableBase = Math.max(
    0,
    packageTotal + itemsTotal + params.setupFeeCents + params.serviceChargeCents - params.discountCents,
  );
  const taxCents = Math.round((taxableBase * params.taxRateBps) / 10000);
  const totalCents = taxableBase + taxCents;
  return { taxCents, totalCents };
}

function generateEventNumber(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `EVT-${yy}${mm}${dd}-${rand}`;
}

// GET /api/events — List events & contracts for the branch
eventsRoute.get("/", requirePermission("events:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const status = c.req.query("status");
  const q = (c.req.query("q") || "").trim();
  const upcomingOnly = c.req.query("upcoming") === "true";

  const conditions = [
    eq(schema.events.organization_id, tenant.organizationId),
    eq(schema.events.branch_id, tenant.branchId),
  ];

  if (status && status !== "all") {
    conditions.push(eq(schema.events.status, status));
  }
  if (upcomingOnly) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    conditions.push(gte(schema.events.event_date, startOfToday));
  }
  if (q) {
    const pat = `%${q.toLowerCase()}%`;
    conditions.push(
      or(
        sql`lower(${schema.events.title}) like ${pat}`,
        sql`lower(${schema.events.host_name}) like ${pat}`,
        sql`lower(coalesce(${schema.events.host_phone}, '')) like ${pat}`,
        sql`lower(${schema.events.event_number}) like ${pat}`,
        sql`lower(coalesce(${schema.events.venue_name}, '')) like ${pat}`,
      )!,
    );
  }

  const rows = await db
    .select()
    .from(schema.events)
    .where(and(...conditions))
    .orderBy(asc(schema.events.event_date), desc(schema.events.created_at));

  const itemCounts = new Map<string, number>();
  if (rows.length > 0) {
    const counts = await db
      .select({
        event_id: schema.eventMenuItems.event_id,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.eventMenuItems)
      .where(
        inArray(
          schema.eventMenuItems.event_id,
          rows.map((r) => r.id),
        ),
      )
      .groupBy(schema.eventMenuItems.event_id);
    for (const row of counts) {
      itemCounts.set(row.event_id, row.count);
    }
  }

  const activeRows = rows.filter((r) => r.status !== "cancelled");
  const now = new Date();
  const in14Days = new Date(now.getTime() + 14 * 86_400_000);

  const summary = {
    total: rows.length,
    upcoming14d: activeRows.filter(
      (r) => r.event_date >= now && r.event_date <= in14Days && r.status !== "completed",
    ).length,
    confirmedCount: rows.filter((r) => r.status === "confirmed" || r.status === "in_prep").length,
    contractedTotalCents: activeRows.reduce((s, r) => s + r.total_cents, 0),
    collectedCents: activeRows.reduce((s, r) => s + r.paid_cents, 0),
    balanceDueCents: activeRows.reduce(
      (s, r) => s + Math.max(0, r.total_cents - r.paid_cents),
      0,
    ),
    upcomingGuests: activeRows
      .filter((r) => r.event_date >= now && r.status !== "completed")
      .reduce((s, r) => s + r.guest_count, 0),
  };

  return c.json({
    success: true,
    data: {
      events: rows.map((r) => ({
        ...r,
        item_count: itemCounts.get(r.id) ?? 0,
        balance_due_cents: Math.max(0, r.total_cents - r.paid_cents),
      })),
      summary,
    },
  });
});

// GET /api/events/:id — Full contract detail with menu items and payment ledger
eventsRoute.get("/:id", requirePermission("events:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const id = c.req.param("id");

  const [ev] = await db
    .select()
    .from(schema.events)
    .where(
      and(
        eq(schema.events.id, id),
        eq(schema.events.organization_id, tenant.organizationId),
        eq(schema.events.branch_id, tenant.branchId),
      ),
    )
    .limit(1);

  if (!ev) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);
  }

  const [items, payments] = await Promise.all([
    db
      .select()
      .from(schema.eventMenuItems)
      .where(eq(schema.eventMenuItems.event_id, ev.id)),
    db
      .select()
      .from(schema.eventPayments)
      .where(eq(schema.eventPayments.event_id, ev.id))
      .orderBy(desc(schema.eventPayments.paid_at)),
  ]);

  return c.json({
    success: true,
    data: {
      ...ev,
      balance_due_cents: Math.max(0, ev.total_cents - ev.paid_cents),
      items,
      payments,
    },
  });
});

// POST /api/events — Create a new event / catering theka contract
eventsRoute.post(
  "/",
  requirePermission("events:create"),
  zValidator("json", createEventSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const body = c.req.valid("json");

    const parsedDate = new Date(body.eventDate);
    if (Number.isNaN(parsedDate.getTime())) {
      return c.json(
        { success: false, error: { code: "BAD_REQUEST", message: "Invalid event date" } },
        400,
      );
    }

    const [branch] = await db
      .select({ tax_rate: schema.branches.tax_rate })
      .from(schema.branches)
      .where(eq(schema.branches.id, tenant.branchId))
      .limit(1);

    const items = body.items ?? [];
    const { taxCents, totalCents } = computeTotals({
      guestCount: body.guestCount,
      pricePerGuestCents: body.pricePerGuestCents,
      setupFeeCents: body.setupFeeCents,
      serviceChargeCents: body.serviceChargeCents,
      discountCents: body.discountCents,
      taxRateBps: branch?.tax_rate ?? 825,
      items,
    });

    const depositDueCents =
      body.depositDueCents > 0 ? body.depositDueCents : Math.round(totalCents * 0.3);

    const created = await db.transaction(async (tx) => {
      const [ev] = await tx
        .insert(schema.events)
        .values({
          organization_id: tenant.organizationId,
          branch_id: tenant.branchId,
          event_number: generateEventNumber(),
          title: body.title,
          event_type: body.eventType,
          status: body.status,
          event_date: parsedDate,
          end_date: body.endDate ? new Date(body.endDate) : null,
          guest_count: body.guestCount,
          venue_id: body.venueId ?? null,
          venue_name: body.venueName ?? null,
          venue_address: body.venueAddress ?? null,
          service_style: body.serviceStyle,
          host_name: body.hostName,
          host_phone: body.hostPhone ?? null,
          host_email: body.hostEmail ?? null,
          package_id: body.packageId ?? null,
          package_name: body.packageName ?? null,
          price_per_guest_cents: body.pricePerGuestCents,
          setup_fee_cents: body.setupFeeCents,
          service_charge_cents: body.serviceChargeCents,
          discount_cents: body.discountCents,
          tax_cents: taxCents,
          total_cents: totalCents,
          deposit_due_cents: depositDueCents,
          staff_assigned: body.staffAssigned ?? [],
          equipment_checklist:
            body.equipmentChecklist && body.equipmentChecklist.length > 0
              ? body.equipmentChecklist
              : DEFAULT_EQUIPMENT,
          dietary_notes: body.dietaryNotes ?? null,
          notes: body.notes ?? null,
          created_by: tenant.userId ?? null,
        })
        .returning();

      if (items.length > 0) {
        await tx.insert(schema.eventMenuItems).values(
          items.map((it) => ({
            event_id: ev.id,
            menu_item_id: it.menuItemId ?? null,
            name: it.name,
            category_label: it.categoryLabel,
            unit_label: it.unitLabel,
            quantity: it.quantity,
            unit_price_cents: it.unitPriceCents,
            total_cents: it.quantity * it.unitPriceCents,
            prep_notes: it.prepNotes ?? null,
          })),
        );
      }

      return ev;
    });

    await auditFromContext(c, {
      action: "event.create",
      entityType: "event",
      entityId: created.id,
      summary: `Created event "${created.title}" (${created.guest_count} guests)`,
      after: { event_number: created.event_number, total_cents: created.total_cents },
    });

    return c.json({ success: true, data: created }, 201);
  },
);

// PATCH /api/events/:id — Update contract details, checklist, staff, or menu items
eventsRoute.patch(
  "/:id",
  requirePermission("events:update"),
  zValidator("json", updateEventSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const [existing] = await db
      .select()
      .from(schema.events)
      .where(
        and(
          eq(schema.events.id, id),
          eq(schema.events.organization_id, tenant.organizationId),
          eq(schema.events.branch_id, tenant.branchId),
        ),
      )
      .limit(1);

    if (!existing) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);
    }

    const [branch] = await db
      .select({ tax_rate: schema.branches.tax_rate })
      .from(schema.branches)
      .where(eq(schema.branches.id, tenant.branchId))
      .limit(1);

    const existingItems = await db
      .select()
      .from(schema.eventMenuItems)
      .where(eq(schema.eventMenuItems.event_id, existing.id));

    const nextItems =
      body.items !== undefined
        ? body.items
        : existingItems.map((it) => ({
            menuItemId: it.menu_item_id,
            name: it.name,
            categoryLabel: it.category_label,
            unitLabel: it.unit_label,
            quantity: it.quantity,
            unitPriceCents: it.unit_price_cents,
            prepNotes: it.prep_notes,
          }));

    const guestCount = body.guestCount ?? existing.guest_count;
    const pricePerGuestCents = body.pricePerGuestCents ?? existing.price_per_guest_cents;
    const setupFeeCents = body.setupFeeCents ?? existing.setup_fee_cents;
    const serviceChargeCents = body.serviceChargeCents ?? existing.service_charge_cents;
    const discountCents = body.discountCents ?? existing.discount_cents;

    const { taxCents, totalCents } = computeTotals({
      guestCount,
      pricePerGuestCents,
      setupFeeCents,
      serviceChargeCents,
      discountCents,
      taxRateBps: branch?.tax_rate ?? 825,
      items: nextItems,
    });

    const updated = await db.transaction(async (tx) => {
      const updatePayload: Record<string, unknown> = {
        updated_at: new Date(),
        tax_cents: taxCents,
        total_cents: totalCents,
      };
      if (body.title !== undefined) updatePayload.title = body.title;
      if (body.eventType !== undefined) updatePayload.event_type = body.eventType;
      if (body.status !== undefined) updatePayload.status = body.status;
      if (body.eventDate !== undefined) updatePayload.event_date = new Date(body.eventDate);
      if (body.endDate !== undefined) {
        updatePayload.end_date = body.endDate ? new Date(body.endDate) : null;
      }
      if (body.guestCount !== undefined) updatePayload.guest_count = body.guestCount;
      if (body.venueId !== undefined) updatePayload.venue_id = body.venueId;
      if (body.venueName !== undefined) updatePayload.venue_name = body.venueName;
      if (body.venueAddress !== undefined) updatePayload.venue_address = body.venueAddress;
      if (body.serviceStyle !== undefined) updatePayload.service_style = body.serviceStyle;
      if (body.hostName !== undefined) updatePayload.host_name = body.hostName;
      if (body.hostPhone !== undefined) updatePayload.host_phone = body.hostPhone;
      if (body.hostEmail !== undefined) updatePayload.host_email = body.hostEmail;
      if (body.packageId !== undefined) updatePayload.package_id = body.packageId;
      if (body.packageName !== undefined) updatePayload.package_name = body.packageName;
      if (body.pricePerGuestCents !== undefined) {
        updatePayload.price_per_guest_cents = body.pricePerGuestCents;
      }
      if (body.setupFeeCents !== undefined) updatePayload.setup_fee_cents = body.setupFeeCents;
      if (body.serviceChargeCents !== undefined) {
        updatePayload.service_charge_cents = body.serviceChargeCents;
      }
      if (body.discountCents !== undefined) updatePayload.discount_cents = body.discountCents;
      if (body.depositDueCents !== undefined) updatePayload.deposit_due_cents = body.depositDueCents;
      if (body.dietaryNotes !== undefined) updatePayload.dietary_notes = body.dietaryNotes;
      if (body.notes !== undefined) updatePayload.notes = body.notes;
      if (body.staffAssigned !== undefined) updatePayload.staff_assigned = body.staffAssigned;
      if (body.equipmentChecklist !== undefined) {
        updatePayload.equipment_checklist = body.equipmentChecklist;
      }

      const [row] = await tx
        .update(schema.events)
        .set(updatePayload)
        .where(eq(schema.events.id, existing.id))
        .returning();

      if (body.items !== undefined) {
        await tx
          .delete(schema.eventMenuItems)
          .where(eq(schema.eventMenuItems.event_id, existing.id));
        if (body.items.length > 0) {
          await tx.insert(schema.eventMenuItems).values(
            body.items.map((it) => ({
              event_id: existing.id,
              menu_item_id: it.menuItemId ?? null,
              name: it.name,
              category_label: it.categoryLabel,
              unit_label: it.unitLabel,
              quantity: it.quantity,
              unit_price_cents: it.unitPriceCents,
              total_cents: it.quantity * it.unitPriceCents,
              prep_notes: it.prepNotes ?? null,
            })),
          );
        }
      }

      return row;
    });

    return c.json({ success: true, data: updated });
  },
);

// POST /api/events/:id/payments — Record a deposit, installment, or final balance payment
eventsRoute.post(
  "/:id/payments",
  requirePermission("events:update"),
  zValidator("json", recordPaymentSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const result = await db.transaction(async (tx) => {
      const [ev] = await tx
        .select()
        .from(schema.events)
        .where(
          and(
            eq(schema.events.id, id),
            eq(schema.events.organization_id, tenant.organizationId),
            eq(schema.events.branch_id, tenant.branchId),
          ),
        )
        .limit(1)
        .for("update");

      if (!ev) return null;

      const [payment] = await tx
        .insert(schema.eventPayments)
        .values({
          event_id: ev.id,
          organization_id: tenant.organizationId,
          amount_cents: body.amountCents,
          method: body.method,
          milestone: body.milestone,
          reference: body.reference ?? null,
          notes: body.notes ?? null,
          recorded_by: tenant.userId ?? null,
        })
        .returning();

      const nextPaid = ev.paid_cents + body.amountCents;
      const nextStatus =
        ev.status === "inquiry" || ev.status === "quoted" ? "confirmed" : ev.status;

      const [updatedEvent] = await tx
        .update(schema.events)
        .set({
          paid_cents: nextPaid,
          status: nextStatus,
          updated_at: new Date(),
        })
        .where(eq(schema.events.id, ev.id))
        .returning();

      return { payment, event: updatedEvent };
    });

    if (!result) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);
    }

    await auditFromContext(c, {
      action: "event.payment",
      entityType: "event",
      entityId: result.event.id,
      summary: `Recorded $${(body.amountCents / 100).toFixed(2)} ${body.milestone} for "${result.event.title}"`,
    });

    return c.json({ success: true, data: result }, 201);
  },
);

// POST /api/events/:id/send-to-kitchen — Create scheduled kitchen prep order from linked event menu items
eventsRoute.post("/:id/send-to-kitchen", requirePermission("orders:create"), async (c) => {
  const tenant = c.get("tenant") as any;
  const id = c.req.param("id");

  const [ev] = await db
    .select()
    .from(schema.events)
    .where(
      and(
        eq(schema.events.id, id),
        eq(schema.events.organization_id, tenant.organizationId),
        eq(schema.events.branch_id, tenant.branchId),
      ),
    )
    .limit(1);

  if (!ev) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);
  }

  if (ev.linked_order_id) {
    return c.json(
      {
        success: false,
        error: { code: "CONFLICT", message: "Kitchen prep order has already been created for this event" },
      },
      409,
    );
  }

  const eventItems = await db
    .select()
    .from(schema.eventMenuItems)
    .where(eq(schema.eventMenuItems.event_id, ev.id));

  const linkedItems = eventItems.filter((it) => Boolean(it.menu_item_id));
  if (linkedItems.length === 0) {
    return c.json(
      {
        success: false,
        error: {
          code: "BAD_REQUEST",
          message: "Link at least one dish from your menu before sending to the kitchen",
        },
      },
      400,
    );
  }

  // Resolve required modifier groups for linked menu items so kitchen prep orders
  // automatically include default/first available options (e.g. default spice level).
  const linkedMenuItemIds = [...new Set(linkedItems.map((it) => it.menu_item_id!))];
  const requiredGroupLinks = await db
    .select({
      item_id: schema.menuItemModifierGroups.item_id,
      group_id: schema.modifierGroups.id,
      is_required: schema.modifierGroups.is_required,
      min_selections: schema.modifierGroups.min_selections,
    })
    .from(schema.menuItemModifierGroups)
    .innerJoin(
      schema.modifierGroups,
      eq(schema.menuItemModifierGroups.group_id, schema.modifierGroups.id),
    )
    .where(
      and(
        inArray(schema.menuItemModifierGroups.item_id, linkedMenuItemIds),
        eq(schema.modifierGroups.organization_id, tenant.organizationId),
        eq(schema.modifierGroups.branch_id, tenant.branchId),
        or(eq(schema.modifierGroups.is_required, true), gte(schema.modifierGroups.min_selections, 1)),
      ),
    );

  const defaultModsByItem = new Map<string, Array<{ modifierId: string }>>();
  if (requiredGroupLinks.length > 0) {
    const groupIds = [...new Set(requiredGroupLinks.map((g) => g.group_id))];
    const availableMods = await db
      .select({
        id: schema.modifiers.id,
        group_id: schema.modifiers.group_id,
      })
      .from(schema.modifiers)
      .where(
        and(
          inArray(schema.modifiers.group_id, groupIds),
          eq(schema.modifiers.is_available, true),
        ),
      )
      .orderBy(desc(schema.modifiers.is_default), asc(schema.modifiers.sort_order));

    const modsByGroup = new Map<string, string[]>();
    for (const m of availableMods) {
      const list = modsByGroup.get(m.group_id) ?? [];
      list.push(m.id);
      modsByGroup.set(m.group_id, list);
    }

    for (const link of requiredGroupLinks) {
      const needed = link.is_required ? Math.max(link.min_selections, 1) : link.min_selections;
      const picked = (modsByGroup.get(link.group_id) ?? []).slice(0, needed);
      if (picked.length > 0) {
        const list = defaultModsByItem.get(link.item_id) ?? [];
        for (const modifierId of picked) list.push({ modifierId });
        defaultModsByItem.set(link.item_id, list);
      }
    }
  }

  let created;
  try {
    created = await createOrder({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      type: "takeout",
      customerName: `${ev.host_name} · ${ev.title}`,
      customerPhone: ev.host_phone ?? undefined,
      scheduledFor: ev.event_date.toISOString(),
      notes: `EVENT ${ev.event_number} (${ev.guest_count} guests)${ev.venue_name ? ` @ ${ev.venue_name}` : ""}${ev.dietary_notes ? ` | Dietary: ${ev.dietary_notes}` : ""}`,
      items: linkedItems.map((it) => ({
        menuItemId: it.menu_item_id!,
        quantity: it.quantity,
        notes: `[${it.unit_label}]${it.prep_notes ? ` ${it.prep_notes}` : ""}`,
        modifiers: defaultModsByItem.get(it.menu_item_id!) ?? [],
      })),
    });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return c.json({ success: false, error: { code: "BAD_REQUEST", message: err.message } }, 400);
    }
    throw err;
  }

  const [updatedEvent] = await db
    .update(schema.events)
    .set({
      linked_order_id: created.order.id,
      status: ev.status === "completed" ? "completed" : "in_prep",
      updated_at: new Date(),
    })
    .where(eq(schema.events.id, ev.id))
    .returning();

  const wsMsg = {
    type: "order:new",
    payload: {
      orderId: created.order.id,
      orderNumber: created.order.order_number,
      status: created.order.status,
      items: created.items,
    },
    timestamp: Date.now(),
  };
  try {
    await realtime.publish(`branch:${tenant.branchId}`, wsMsg);
    await realtime.publish(`branch:${tenant.branchId}:kitchen`, wsMsg);
  } catch {
    // Non-blocking notification
  }

  return c.json({ success: true, data: { event: updatedEvent, order: created.order } }, 201);
});

// POST /api/events/:id/send-whatsapp — Share BEO contract, menu & deposit balance directly to client WhatsApp
eventsRoute.post(
  "/:id/send-whatsapp",
  requirePermission("events:update"),
  zValidator(
    "json",
    z
      .object({
        phone: z.string().trim().min(7).max(40).optional(),
      })
      .optional(),
  ),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const [ev] = await db
      .select()
      .from(schema.events)
      .where(
        and(
          eq(schema.events.id, id),
          eq(schema.events.organization_id, tenant.organizationId),
          eq(schema.events.branch_id, tenant.branchId),
        ),
      )
      .limit(1);

    if (!ev) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);
    }

    const phone = body?.phone || ev.host_phone;
    if (!phone) {
      return c.json(
        { success: false, error: { code: "NO_PHONE", message: "Client phone number is required to send via WhatsApp" } },
        400,
      );
    }

    const items = await db
      .select()
      .from(schema.eventMenuItems)
      .where(eq(schema.eventMenuItems.event_id, ev.id))
      .orderBy(asc(schema.eventMenuItems.name));

    const settings = await getOrCreateWhatsAppSettings(tenant.organizationId, tenant.branchId);
    const bizName = settings.business_name || "RestAI Catering";
    const balanceCents = Math.max(0, ev.total_cents - ev.paid_cents);
    const eventDateStr = new Date(ev.event_date).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });

    const menuLines =
      items.length > 0
        ? [
            "",
            "🍽️ *Menu & Trays:*",
            ...items.slice(0, 12).map((it) => `• ${it.quantity} ${it.unit_label} — ${it.name}`),
            items.length > 12 ? `• +${items.length - 12} more items` : null,
          ].filter(Boolean)
        : [];

    const crewList = Array.isArray(ev.staff_assigned) ? (ev.staff_assigned as Array<{ name: string; role: string }>) : [];
    const crewLines =
      crewList.length > 0
        ? ["", `👨‍🍳 *Assigned Crew:* ${crewList.map((s) => `${s.name} (${s.role})`).join(", ")}`]
        : [];

    const [branchCurrRow] = await db
      .select({ currency: schema.branches.currency })
      .from(schema.branches)
      .where(eq(schema.branches.id, tenant.branchId))
      .limit(1);
    const evCurrency = branchCurrRow?.currency || "USD";

    const message = [
      `🎉 *${bizName} — Event & Catering Contract*`,
      `Contract #: *${ev.event_number}*`,
      `Event: *${ev.title}* (${ev.status.replace("_", " ").toUpperCase()})`,
      `📅 Date: ${eventDateStr}`,
      `👥 Guests: ${ev.guest_count}`,
      ev.venue_name ? `📍 Venue: ${ev.venue_name}${ev.venue_address ? ` — ${ev.venue_address}` : ""}` : null,
      ...menuLines,
      ...crewLines,
      "",
      `💰 *Contract Total:* ${formatMoney(ev.total_cents, evCurrency)}`,
      `✅ *Paid / Deposit:* ${formatMoney(ev.paid_cents, evCurrency)}`,
      `📌 *Balance Due:* *${formatMoney(balanceCents, evCurrency)}*`,
      "",
      `Reply here anytime if you'd like to adjust guest count, menu trays, or schedule your final payment!`,
    ]
      .filter((line) => line !== null)
      .join("\n");

    const res = await sendWhatsAppMessage({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      phoneNumber: phone,
      customerName: ev.host_name,
      body: message,
      messageType: "event_contract",
    });

    return c.json({
      success: true,
      data: {
        delivered: res.delivered,
        phone,
        eventNumber: ev.event_number,
        preview: message,
      },
    });
  },
);

// DELETE /api/events/:id
eventsRoute.delete("/:id", requirePermission("events:delete"), async (c) => {
  const tenant = c.get("tenant") as any;
  const id = c.req.param("id");

  const [deleted] = await db
    .delete(schema.events)
    .where(
      and(
        eq(schema.events.id, id),
        eq(schema.events.organization_id, tenant.organizationId),
        eq(schema.events.branch_id, tenant.branchId),
      ),
    )
    .returning();

  if (!deleted) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);
  }

  return c.json({ success: true, data: { id: deleted.id } });
});

// GET /:id/bazar-list — Auto-calculate raw materials from event menu recipes vs current stock (Phase 8)
eventsRoute.get("/:id/bazar-list", requirePermission("events:read"), async (c) => {
  const id = c.req.param("id");
  const tenant = c.get("tenant") as any;
  const multiplier = Math.max(0.1, Math.min(500, parseFloat(c.req.query("multiplier") || "1") || 1));

  const [ev] = await db
    .select()
    .from(schema.events)
    .where(and(eq(schema.events.id, id), eq(schema.events.organization_id, tenant.organizationId), eq(schema.events.branch_id, tenant.branchId)))
    .limit(1);
  if (!ev) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Event not found" } }, 404);

  const eventItems = await db
    .select()
    .from(schema.eventMenuItems)
    .where(eq(schema.eventMenuItems.event_id, ev.id))
    .orderBy(asc(schema.eventMenuItems.name));

  const linkedMenuIds = [...new Set(eventItems.map((i) => i.menu_item_id).filter((x): x is string => Boolean(x)))];
  const recipeRows = linkedMenuIds.length
    ? await db
        .select({
          menuItemId: schema.recipeIngredients.menu_item_id,
          inventoryItemId: schema.recipeIngredients.inventory_item_id,
          quantityUsed: schema.recipeIngredients.quantity_used,
          itemName: schema.inventoryItems.name,
          unit: schema.inventoryItems.unit,
          currentStock: schema.inventoryItems.current_stock,
          costPerUnit: schema.inventoryItems.cost_per_unit,
        })
        .from(schema.recipeIngredients)
        .innerJoin(schema.inventoryItems, eq(schema.recipeIngredients.inventory_item_id, schema.inventoryItems.id))
        .where(inArray(schema.recipeIngredients.menu_item_id, linkedMenuIds))
    : [];

  const recipesByMenu = new Map<string, typeof recipeRows>();
  for (const r of recipeRows) {
    const arr = recipesByMenu.get(r.menuItemId) || [];
    arr.push(r);
    recipesByMenu.set(r.menuItemId, arr);
  }

  const requiredMap = new Map<
    string,
    {
      inventoryItemId: string;
      name: string;
      unit: string;
      requiredQty: number;
      currentStock: number;
      costPerUnitCents: number;
      dishes: string[];
    }
  >();
  const unlinkedDishes: Array<{ name: string; quantity: number; unitLabel: string; reason: string }> = [];

  for (const ei of eventItems) {
    if (!ei.menu_item_id) {
      unlinkedDishes.push({ name: ei.name, quantity: ei.quantity, unitLabel: ei.unit_label, reason: "Not linked to a menu dish" });
      continue;
    }
    const recs = recipesByMenu.get(ei.menu_item_id) || [];
    if (recs.length === 0) {
      unlinkedDishes.push({ name: ei.name, quantity: ei.quantity, unitLabel: ei.unit_label, reason: "No recipe configured yet" });
      continue;
    }
    const factor = ei.quantity * multiplier;
    for (const r of recs) {
      const addQty = parseFloat(String(r.quantityUsed || "0")) * factor;
      const existing = requiredMap.get(r.inventoryItemId);
      if (existing) {
        existing.requiredQty += addQty;
        if (!existing.dishes.includes(ei.name)) existing.dishes.push(ei.name);
      } else {
        requiredMap.set(r.inventoryItemId, {
          inventoryItemId: r.inventoryItemId,
          name: r.itemName,
          unit: r.unit,
          requiredQty: addQty,
          currentStock: parseFloat(String(r.currentStock || "0")),
          costPerUnitCents: r.costPerUnit || 0,
          dishes: [ei.name],
        });
      }
    }
  }

  const ingredients = [...requiredMap.values()]
    .map((ing) => {
      const requiredQty = Math.round(ing.requiredQty * 1000) / 1000;
      const currentStock = Math.round(ing.currentStock * 1000) / 1000;
      const shortageQty = Math.max(0, Math.round((requiredQty - currentStock) * 1000) / 1000);
      return {
        ...ing,
        requiredQty,
        currentStock,
        shortageQty,
        estimatedCostCents: Math.round(requiredQty * ing.costPerUnitCents),
        shortageCostCents: Math.round(shortageQty * ing.costPerUnitCents),
      };
    })
    .sort((a, b) => b.shortageQty - a.shortageQty || a.name.localeCompare(b.name));

  return c.json({
    success: true,
    data: {
      event: {
        id: ev.id,
        eventNumber: ev.event_number,
        title: ev.title,
        eventDate: ev.event_date,
        guestCount: ev.guest_count,
        venueName: ev.venue_name,
      },
      multiplier,
      totalEstimatedCostCents: ingredients.reduce((s, i) => s + i.estimatedCostCents, 0),
      totalShortageCostCents: ingredients.reduce((s, i) => s + i.shortageCostCents, 0),
      shortageCount: ingredients.filter((i) => i.shortageQty > 0).length,
      ingredients,
      unlinkedDishes,
    },
  });
});

export { eventsRoute };
