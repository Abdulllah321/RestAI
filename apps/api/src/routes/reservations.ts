import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { normalizePhone, sendWhatsAppMessage } from "../services/whatsapp.service.js";
import { logger } from "../lib/logger.js";

const reservationsRoute = new Hono<AppEnv>();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC BOOKING ENDPOINT (Customer App / QR)
// ─────────────────────────────────────────────────────────────────────────────

const publicBookSchema = z.object({
  customerName: z.string().trim().min(1).max(160),
  customerPhone: z.string().trim().min(7).max(40),
  partySize: z.number().int().min(1).max(50).default(2),
  reservedFor: z.string().min(8),
  notes: z.string().trim().max(400).optional().nullable(),
});

reservationsRoute.post("/public/:branchSlug", zValidator("json", publicBookSchema), async (c) => {
  const slug = c.req.param("branchSlug");
  const isUuid = UUID_RE.test(slug);
  const [branch] = await db
    .select()
    .from(schema.branches)
    .where(isUuid ? eq(schema.branches.id, slug) : eq(schema.branches.slug, slug))
    .limit(1);
  if (!branch) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Branch not found" } }, 404);

  const b = c.req.valid("json");
  const when = new Date(b.reservedFor);
  if (Number.isNaN(when.getTime())) {
    return c.json({ success: false, error: { code: "INVALID_DATE", message: "Invalid reservation time" } }, 400);
  }
  const phone = normalizePhone(b.customerPhone);

  const [created] = await db
    .insert(schema.tableReservations)
    .values({
      organization_id: branch.organization_id,
      branch_id: branch.id,
      customer_name: b.customerName,
      customer_phone: phone,
      party_size: b.partySize,
      reserved_for: when,
      kind: "reservation",
      status: "confirmed",
      notes: b.notes || null,
    })
    .returning();

  void sendWhatsAppMessage({
    organizationId: branch.organization_id,
    branchId: branch.id,
    phoneNumber: phone,
    customerName: b.customerName,
    body: [
      `🍽️ *Table Reservation Confirmed — ${branch.name}*`,
      `Guest: *${b.customerName}* (${b.partySize} ${b.partySize === 1 ? "guest" : "guests"})`,
      `📅 Time: *${when.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}*`,
      branch.address ? `📍 ${branch.address}` : null,
      "",
      `We look forward to hosting you! We'll send a reminder 1 hour before.`,
    ]
      .filter((l): l is string => l !== null)
      .join("\n"),
    messageType: "reservation_confirmed",
  }).catch(() => {});

  return c.json({ success: true, data: created }, 201);
});

// ─────────────────────────────────────────────────────────────────────────────
// PROTECTED STAFF ROUTES
// ─────────────────────────────────────────────────────────────────────────────

reservationsRoute.use("*", authMiddleware, tenantMiddleware, requireBranch);

reservationsRoute.get("/", requirePermission("tables:read"), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const dateFilter = c.req.query("date") || "";
  const kindFilter = c.req.query("kind") || "all";

  const rows = await db
    .select({
      res: schema.tableReservations,
      tableNumber: schema.tables.number,
      tableCapacity: schema.tables.capacity,
    })
    .from(schema.tableReservations)
    .leftJoin(schema.tables, eq(schema.tableReservations.table_id, schema.tables.id))
    .where(and(eq(schema.tableReservations.organization_id, organizationId), eq(schema.tableReservations.branch_id, branchId)))
    .orderBy(asc(schema.tableReservations.reserved_for))
    .limit(200);

  const todayYmd = new Date().toISOString().slice(0, 10);
  const summary = {
    todayConfirmed: rows.filter((r) => r.res.status === "confirmed" && new Date(r.res.reserved_for).toISOString().startsWith(todayYmd)).length,
    todayGuests: rows
      .filter((r) => (r.res.status === "confirmed" || r.res.status === "seated") && new Date(r.res.reserved_for).toISOString().startsWith(todayYmd))
      .reduce((s, r) => s + r.res.party_size, 0),
    waitlistCount: rows.filter((r) => r.res.kind === "waitlist" && r.res.status === "waiting").length,
    seatedCount: rows.filter((r) => r.res.status === "seated").length,
  };

  const filtered = rows.filter((r) => {
    if (kindFilter !== "all" && r.res.kind !== kindFilter) return false;
    if (dateFilter && r.res.kind === "reservation") {
      return new Date(r.res.reserved_for).toISOString().startsWith(dateFilter);
    }
    return true;
  });

  return c.json({
    success: true,
    data: {
      summary,
      reservations: filtered.map((r) => ({
        ...r.res,
        table_number: r.tableNumber,
        table_capacity: r.tableCapacity,
      })),
    },
  });
});

const createResSchema = z.object({
  tableId: z.string().uuid().optional().nullable(),
  customerName: z.string().trim().min(1).max(160),
  customerPhone: z.string().trim().max(40).optional().nullable(),
  partySize: z.number().int().min(1).max(50).default(2),
  reservedFor: z.string().optional().nullable(),
  kind: z.enum(["reservation", "waitlist"]).default("reservation"),
  notes: z.string().trim().max(400).optional().nullable(),
});

reservationsRoute.post("/", requirePermission("tables:update"), zValidator("json", createResSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const b = c.req.valid("json");
  const phone = b.customerPhone ? normalizePhone(b.customerPhone) : null;
  const when = b.reservedFor ? new Date(b.reservedFor) : new Date();

  const [created] = await db
    .insert(schema.tableReservations)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      table_id: b.tableId || null,
      customer_name: b.customerName,
      customer_phone: phone,
      party_size: b.partySize,
      reserved_for: Number.isNaN(when.getTime()) ? new Date() : when,
      kind: b.kind,
      status: b.kind === "waitlist" ? "waiting" : "confirmed",
      notes: b.notes || null,
    })
    .returning();

  return c.json({ success: true, data: created }, 201);
});

reservationsRoute.patch(
  "/:id",
  requirePermission("tables:update"),
  zValidator(
    "json",
    z.object({
      tableId: z.string().uuid().optional().nullable(),
      status: z.enum(["confirmed", "waiting", "seated", "completed", "cancelled", "no_show"]).optional(),
      notes: z.string().trim().max(400).optional().nullable(),
    }),
  ),
  async (c) => {
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
    const { branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const b = c.req.valid("json");

    const updates: Record<string, unknown> = { updated_at: new Date() };
    if (b.tableId !== undefined) updates.table_id = b.tableId;
    if (b.status !== undefined) updates.status = b.status;
    if (b.notes !== undefined) updates.notes = b.notes;

    const [updated] = await db
      .update(schema.tableReservations)
      .set(updates)
      .where(and(eq(schema.tableReservations.id, id), eq(schema.tableReservations.branch_id, branchId)))
      .returning();
    if (!updated) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Reservation not found" } }, 404);
    return c.json({ success: true, data: updated });
  },
);

reservationsRoute.post("/:id/notify", requirePermission("tables:update"), async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const [[res], [branch]] = await Promise.all([
    db.select().from(schema.tableReservations).where(and(eq(schema.tableReservations.id, id), eq(schema.tableReservations.branch_id, branchId))).limit(1),
    db.select({ name: schema.branches.name }).from(schema.branches).where(eq(schema.branches.id, branchId)).limit(1),
  ]);
  if (!res) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Reservation not found" } }, 404);
  if (!res.customer_phone) {
    return c.json({ success: false, error: { code: "NO_PHONE", message: "No phone number on this booking" } }, 400);
  }

  const msg =
    res.kind === "waitlist"
      ? `🍽️ *Your Table is Ready — ${branch?.name || "RestAI"}!*\nHi ${res.customer_name}, please check in with our host for your party of ${res.party_size}.`
      : `⏰ *Reservation Reminder — ${branch?.name || "RestAI"}*\nHi ${res.customer_name}, your table for *${res.party_size}* is reserved for *${new Date(res.reserved_for).toLocaleString("en-US", { timeStyle: "short" })}*. See you soon!`;

  await sendWhatsAppMessage({
    organizationId,
    branchId,
    phoneNumber: res.customer_phone,
    customerName: res.customer_name,
    body: msg,
    messageType: "reservation_reminder",
  });

  await db
    .update(schema.tableReservations)
    .set({ reminder_sent: true, updated_at: new Date() })
    .where(eq(schema.tableReservations.id, res.id));

  return c.json({ success: true, data: { sent: true } });
});

reservationsRoute.delete("/:id", requirePermission("tables:update"), async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ success: false, error: { code: "INVALID_ID", message: "Invalid ID" } }, 400);
  const { branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const [deleted] = await db
    .delete(schema.tableReservations)
    .where(and(eq(schema.tableReservations.id, id), eq(schema.tableReservations.branch_id, branchId)))
    .returning();
  if (!deleted) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Reservation not found" } }, 404);
  return c.json({ success: true, data: { id: deleted.id } });
});

export async function processDueReservationReminders(): Promise<void> {
  try {
    const now = new Date();
    const in65Min = new Date(now.getTime() + 65 * 60 * 1000);
    const due = await db
      .select({
        res: schema.tableReservations,
        branchName: schema.branches.name,
      })
      .from(schema.tableReservations)
      .innerJoin(schema.branches, eq(schema.tableReservations.branch_id, schema.branches.id))
      .where(
        and(
          eq(schema.tableReservations.kind, "reservation"),
          eq(schema.tableReservations.status, "confirmed"),
          eq(schema.tableReservations.reminder_sent, false),
          gte(schema.tableReservations.reserved_for, now),
          lte(schema.tableReservations.reserved_for, in65Min),
        ),
      );

    for (const row of due) {
      if (!row.res.customer_phone) continue;
      await sendWhatsAppMessage({
        organizationId: row.res.organization_id,
        branchId: row.res.branch_id,
        phoneNumber: row.res.customer_phone,
        customerName: row.res.customer_name,
        body: `⏰ *1-Hour Reminder — ${row.branchName}*\nHi ${row.res.customer_name}, we're holding your table for *${row.res.party_size}* at *${new Date(row.res.reserved_for).toLocaleTimeString("en-US", { timeStyle: "short" })}*. See you shortly!`,
        messageType: "reservation_reminder",
      }).catch(() => {});
      await db
        .update(schema.tableReservations)
        .set({ reminder_sent: true, updated_at: new Date() })
        .where(eq(schema.tableReservations.id, row.res.id));
    }
  } catch (err: any) {
    logger.warn("Reservation reminder tick failed", { error: err?.message });
  }
}

export { reservationsRoute };
