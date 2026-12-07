import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";

const cateringRoute = new Hono<AppEnv>();

cateringRoute.use("*", authMiddleware);
cateringRoute.use("*", tenantMiddleware);
cateringRoute.use("*", requireBranch);

const packageItemSchema = z.object({
  menuItemId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(255),
  categoryLabel: z.string().trim().min(1).max(100).default("Main Course"),
  unitLabel: z.string().trim().min(1).max(50).default("tray"),
  quantity: z.number().int().min(1).max(500).default(1),
  unitPriceCents: z.number().int().min(0).default(0),
});

const createPackageSchema = z.object({
  name: z.string().trim().min(1).max(255),
  serviceStyle: z
    .enum(["full_theka", "live_bbq_tandoor", "buffet_setup", "drop_off_trays", "in_house_banquet"])
    .default("full_theka"),
  description: z.string().max(1000).nullable().optional(),
  pricePerGuestCents: z.number().int().min(0).default(0),
  minGuests: z.number().int().min(1).max(50000).default(50),
  setupFeeCents: z.number().int().min(0).default(0),
  serviceChargeCents: z.number().int().min(0).default(0),
  items: z.array(packageItemSchema).max(100).default([]),
  isActive: z.boolean().default(true),
});

const updatePackageSchema = createPackageSchema.partial();

const createVendorSchema = z.object({
  name: z.string().trim().min(1).max(255),
  specialty: z
    .enum([
      "full_catering",
      "live_bbq",
      "tandoor",
      "biryani_deg",
      "rentals_equipment",
      "hall_partner",
      "waitstaff",
      "decor",
    ])
    .default("full_catering"),
  contactName: z.string().trim().max(255).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().max(255).nullable().optional(),
  defaultRateCents: z.number().int().min(0).default(0),
  rateType: z.enum(["per_event", "per_hour", "per_guest"]).default("per_event"),
  notes: z.string().max(2000).nullable().optional(),
  isActive: z.boolean().default(true),
});

const updateVendorSchema = createVendorSchema.partial();

const createVenueSchema = z.object({
  name: z.string().trim().min(1).max(255),
  address: z.string().max(1000).nullable().optional(),
  maxCapacity: z.number().int().min(1).max(50000).default(250),
  contactName: z.string().trim().max(255).nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  outdoorGrillAllowed: z.boolean().default(true),
  notes: z.string().max(2000).nullable().optional(),
  isActive: z.boolean().default(true),
});

const updateVenueSchema = createVenueSchema.partial();

// ── Catering Packages Master ───────────────────────────────────────────────

cateringRoute.get("/packages", requirePermission("events:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const rows = await db
    .select()
    .from(schema.cateringPackages)
    .where(
      and(
        eq(schema.cateringPackages.organization_id, tenant.organizationId),
        eq(schema.cateringPackages.branch_id, tenant.branchId),
      ),
    )
    .orderBy(asc(schema.cateringPackages.name));
  return c.json({ success: true, data: rows });
});

cateringRoute.post(
  "/packages",
  requirePermission("events:create"),
  zValidator("json", createPackageSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const body = c.req.valid("json");
    const [created] = await db
      .insert(schema.cateringPackages)
      .values({
        organization_id: tenant.organizationId,
        branch_id: tenant.branchId,
        name: body.name,
        service_style: body.serviceStyle,
        description: body.description ?? null,
        price_per_guest_cents: body.pricePerGuestCents,
        min_guests: body.minGuests,
        setup_fee_cents: body.setupFeeCents,
        service_charge_cents: body.serviceChargeCents,
        items: body.items,
        is_active: body.isActive,
      })
      .returning();
    return c.json({ success: true, data: created }, 201);
  },
);

cateringRoute.patch(
  "/packages/:id",
  requirePermission("events:update"),
  zValidator("json", updatePackageSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const patch: Record<string, unknown> = { updated_at: new Date() };
    if (body.name !== undefined) patch.name = body.name;
    if (body.serviceStyle !== undefined) patch.service_style = body.serviceStyle;
    if (body.description !== undefined) patch.description = body.description;
    if (body.pricePerGuestCents !== undefined) patch.price_per_guest_cents = body.pricePerGuestCents;
    if (body.minGuests !== undefined) patch.min_guests = body.minGuests;
    if (body.setupFeeCents !== undefined) patch.setup_fee_cents = body.setupFeeCents;
    if (body.serviceChargeCents !== undefined) patch.service_charge_cents = body.serviceChargeCents;
    if (body.items !== undefined) patch.items = body.items;
    if (body.isActive !== undefined) patch.is_active = body.isActive;

    const [updated] = await db
      .update(schema.cateringPackages)
      .set(patch)
      .where(
        and(
          eq(schema.cateringPackages.id, id),
          eq(schema.cateringPackages.organization_id, tenant.organizationId),
          eq(schema.cateringPackages.branch_id, tenant.branchId),
        ),
      )
      .returning();

    if (!updated) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Package not found" } }, 404);
    }
    return c.json({ success: true, data: updated });
  },
);

cateringRoute.delete("/packages/:id", requirePermission("events:delete"), async (c) => {
  const tenant = c.get("tenant") as any;
  const id = c.req.param("id");
  const [deleted] = await db
    .delete(schema.cateringPackages)
    .where(
      and(
        eq(schema.cateringPackages.id, id),
        eq(schema.cateringPackages.organization_id, tenant.organizationId),
        eq(schema.cateringPackages.branch_id, tenant.branchId),
      ),
    )
    .returning();
  if (!deleted) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Package not found" } }, 404);
  }
  return c.json({ success: true, data: { id: deleted.id } });
});

// ── Caterers & Vendors Master ──────────────────────────────────────────────

cateringRoute.get("/vendors", requirePermission("events:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const rows = await db
    .select()
    .from(schema.cateringVendors)
    .where(
      and(
        eq(schema.cateringVendors.organization_id, tenant.organizationId),
        eq(schema.cateringVendors.branch_id, tenant.branchId),
      ),
    )
    .orderBy(asc(schema.cateringVendors.name));
  return c.json({ success: true, data: rows });
});

cateringRoute.post(
  "/vendors",
  requirePermission("events:create"),
  zValidator("json", createVendorSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const body = c.req.valid("json");
    const [created] = await db
      .insert(schema.cateringVendors)
      .values({
        organization_id: tenant.organizationId,
        branch_id: tenant.branchId,
        name: body.name,
        specialty: body.specialty,
        contact_name: body.contactName ?? null,
        phone: body.phone ?? null,
        email: body.email ?? null,
        default_rate_cents: body.defaultRateCents,
        rate_type: body.rateType,
        notes: body.notes ?? null,
        is_active: body.isActive,
      })
      .returning();
    return c.json({ success: true, data: created }, 201);
  },
);

cateringRoute.patch(
  "/vendors/:id",
  requirePermission("events:update"),
  zValidator("json", updateVendorSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.specialty !== undefined) patch.specialty = body.specialty;
    if (body.contactName !== undefined) patch.contact_name = body.contactName;
    if (body.phone !== undefined) patch.phone = body.phone;
    if (body.email !== undefined) patch.email = body.email;
    if (body.defaultRateCents !== undefined) patch.default_rate_cents = body.defaultRateCents;
    if (body.rateType !== undefined) patch.rate_type = body.rateType;
    if (body.notes !== undefined) patch.notes = body.notes;
    if (body.isActive !== undefined) patch.is_active = body.isActive;

    const [updated] = await db
      .update(schema.cateringVendors)
      .set(patch)
      .where(
        and(
          eq(schema.cateringVendors.id, id),
          eq(schema.cateringVendors.organization_id, tenant.organizationId),
          eq(schema.cateringVendors.branch_id, tenant.branchId),
        ),
      )
      .returning();
    if (!updated) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Vendor not found" } }, 404);
    }
    return c.json({ success: true, data: updated });
  },
);

cateringRoute.delete("/vendors/:id", requirePermission("events:delete"), async (c) => {
  const tenant = c.get("tenant") as any;
  const id = c.req.param("id");
  const [deleted] = await db
    .delete(schema.cateringVendors)
    .where(
      and(
        eq(schema.cateringVendors.id, id),
        eq(schema.cateringVendors.organization_id, tenant.organizationId),
        eq(schema.cateringVendors.branch_id, tenant.branchId),
      ),
    )
    .returning();
  if (!deleted) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Vendor not found" } }, 404);
  }
  return c.json({ success: true, data: { id: deleted.id } });
});

// ── Venues & Banquet Halls Master ──────────────────────────────────────────

cateringRoute.get("/venues", requirePermission("events:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const rows = await db
    .select()
    .from(schema.cateringVenues)
    .where(
      and(
        eq(schema.cateringVenues.organization_id, tenant.organizationId),
        eq(schema.cateringVenues.branch_id, tenant.branchId),
      ),
    )
    .orderBy(asc(schema.cateringVenues.name));
  return c.json({ success: true, data: rows });
});

cateringRoute.post(
  "/venues",
  requirePermission("events:create"),
  zValidator("json", createVenueSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const body = c.req.valid("json");
    const [created] = await db
      .insert(schema.cateringVenues)
      .values({
        organization_id: tenant.organizationId,
        branch_id: tenant.branchId,
        name: body.name,
        address: body.address ?? null,
        max_capacity: body.maxCapacity,
        contact_name: body.contactName ?? null,
        contact_phone: body.contactPhone ?? null,
        outdoor_grill_allowed: body.outdoorGrillAllowed,
        notes: body.notes ?? null,
        is_active: body.isActive,
      })
      .returning();
    return c.json({ success: true, data: created }, 201);
  },
);

cateringRoute.patch(
  "/venues/:id",
  requirePermission("events:update"),
  zValidator("json", updateVenueSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.address !== undefined) patch.address = body.address;
    if (body.maxCapacity !== undefined) patch.max_capacity = body.maxCapacity;
    if (body.contactName !== undefined) patch.contact_name = body.contactName;
    if (body.contactPhone !== undefined) patch.contact_phone = body.contactPhone;
    if (body.outdoorGrillAllowed !== undefined) patch.outdoor_grill_allowed = body.outdoorGrillAllowed;
    if (body.notes !== undefined) patch.notes = body.notes;
    if (body.isActive !== undefined) patch.is_active = body.isActive;

    const [updated] = await db
      .update(schema.cateringVenues)
      .set(patch)
      .where(
        and(
          eq(schema.cateringVenues.id, id),
          eq(schema.cateringVenues.organization_id, tenant.organizationId),
          eq(schema.cateringVenues.branch_id, tenant.branchId),
        ),
      )
      .returning();
    if (!updated) {
      return c.json({ success: false, error: { code: "NOT_FOUND", message: "Venue not found" } }, 404);
    }
    return c.json({ success: true, data: updated });
  },
);

cateringRoute.delete("/venues/:id", requirePermission("events:delete"), async (c) => {
  const tenant = c.get("tenant") as any;
  const id = c.req.param("id");
  const [deleted] = await db
    .delete(schema.cateringVenues)
    .where(
      and(
        eq(schema.cateringVenues.id, id),
        eq(schema.cateringVenues.organization_id, tenant.organizationId),
        eq(schema.cateringVenues.branch_id, tenant.branchId),
      ),
    )
    .returning();
  if (!deleted) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Venue not found" } }, 404);
  }
  return c.json({ success: true, data: { id: deleted.id } });
});

export { cateringRoute };
