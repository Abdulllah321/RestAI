import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { createVoucher } from "../services/finance.service.js";

const hrRoute = new Hono<AppEnv>();
hrRoute.use("*", authMiddleware, tenantMiddleware, requireBranch);

async function resolvePayrollAccounts(organizationId: string, method: string, isAdvance = false) {
  const [mappings, accounts] = await Promise.all([
    db.select().from(schema.financeAccountMappings).where(eq(schema.financeAccountMappings.organization_id, organizationId)),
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

  const debitAcc = isAdvance
    ? mapByKey.get("asset:staff_advances") ||
      postable.find((a) => a.type === "asset" && /advance|loan|receivable/i.test(a.name))?.id ||
      postable.find((a) => a.type === "expense" && /salary|salaries|payroll|wage/i.test(a.name))?.id ||
      null
    : mapByKey.get("expense:payroll") ||
      postable.find((a) => a.type === "expense" && /salary|salaries|payroll|wage|staff/i.test(a.name))?.id ||
      null;

  const creditAcc =
    mapByKey.get(`payment:${method}`) ||
    mapByKey.get(method === "cash" ? "payment:cash" : "payment:transfer") ||
    mapByKey.get("payment:cash") ||
    postable.find((a) => a.type === "asset" && (method === "cash" ? /cash/i.test(a.name) : /bank/i.test(a.name)))?.id ||
    null;

  return { debitAcc, creditAcc };
}

hrRoute.get("/overview", requirePermission("staff:read"), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const now = new Date();
  const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const month = /^\d{4}-\d{2}$/.test(c.req.query("month") || "") ? c.req.query("month")! : defaultYm;
  const [yr, mo] = month.split("-").map(Number);
  const start = new Date(Date.UTC(yr, mo - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(yr, mo, 1, 0, 0, 0));

  const [orgUsers, ridersList, profiles, monthShifts, openShifts, monthDeliveries, advances, runs] = await Promise.all([
    db
      .select({
        id: schema.users.id,
        name: schema.users.name,
        email: schema.users.email,
        role: schema.users.role,
        is_active: schema.users.is_active,
      })
      .from(schema.users)
      .where(eq(schema.users.organization_id, organizationId))
      .orderBy(asc(schema.users.name)),
    db
      .select()
      .from(schema.riders)
      .where(and(eq(schema.riders.organization_id, organizationId), eq(schema.riders.branch_id, branchId)))
      .orderBy(asc(schema.riders.name)),
    db
      .select()
      .from(schema.staffPayProfiles)
      .where(and(eq(schema.staffPayProfiles.organization_id, organizationId), eq(schema.staffPayProfiles.branch_id, branchId))),
    db
      .select()
      .from(schema.shifts)
      .where(and(eq(schema.shifts.branch_id, branchId), gte(schema.shifts.start_time, start), lt(schema.shifts.start_time, end))),
    db
      .select({ id: schema.shifts.id, user_id: schema.shifts.user_id, start_time: schema.shifts.start_time })
      .from(schema.shifts)
      .where(and(eq(schema.shifts.branch_id, branchId), isNull(schema.shifts.end_time))),
    db
      .select({ rider_id: schema.deliveries.rider_id })
      .from(schema.deliveries)
      .where(
        and(
          eq(schema.deliveries.branch_id, branchId),
          eq(schema.deliveries.status, "delivered"),
          gte(schema.deliveries.delivered_at, start),
          lt(schema.deliveries.delivered_at, end),
        ),
      ),
    db
      .select()
      .from(schema.staffAdvances)
      .where(and(eq(schema.staffAdvances.organization_id, organizationId), eq(schema.staffAdvances.branch_id, branchId)))
      .orderBy(desc(schema.staffAdvances.given_at))
      .limit(80),
    db
      .select()
      .from(schema.payrollRuns)
      .where(and(eq(schema.payrollRuns.organization_id, organizationId), eq(schema.payrollRuns.branch_id, branchId)))
      .orderBy(desc(schema.payrollRuns.paid_at))
      .limit(80),
  ]);

  const profileByUser = new Map(profiles.filter((p) => p.user_id).map((p) => [p.user_id!, p]));
  const profileByRider = new Map(profiles.filter((p) => p.rider_id).map((p) => [p.rider_id!, p]));
  const openShiftByUser = new Map(openShifts.map((s) => [s.user_id, s]));

  const hoursByUser = new Map<string, number>();
  for (const s of monthShifts) {
    const sEnd = s.end_time ? new Date(s.end_time).getTime() : Date.now();
    const hrs = Math.max(0, (sEnd - new Date(s.start_time).getTime()) / 3_600_000);
    hoursByUser.set(s.user_id, (hoursByUser.get(s.user_id) || 0) + hrs);
  }

  const deliveriesByRider = new Map<string, number>();
  for (const d of monthDeliveries) {
    if (d.rider_id) deliveriesByRider.set(d.rider_id, (deliveriesByRider.get(d.rider_id) || 0) + 1);
  }

  const openAdvByUser = new Map<string, number>();
  const openAdvByRider = new Map<string, number>();
  let totalOpenAdvancesCents = 0;
  for (const a of advances) {
    if (!a.is_deducted) {
      totalOpenAdvancesCents += a.amount_cents;
      if (a.user_id) openAdvByUser.set(a.user_id, (openAdvByUser.get(a.user_id) || 0) + a.amount_cents);
      if (a.rider_id) openAdvByRider.set(a.rider_id, (openAdvByRider.get(a.rider_id) || 0) + a.amount_cents);
    }
  }

  const monthRuns = runs.filter((r) => r.period_ym === month);
  const runByUser = new Map(monthRuns.filter((r) => r.user_id).map((r) => [r.user_id!, r]));
  const runByRider = new Map(monthRuns.filter((r) => r.rider_id).map((r) => [r.rider_id!, r]));

  const staffSheet = orgUsers
    .filter((u) => u.is_active)
    .map((u) => {
      const prof = profileByUser.get(u.id);
      const baseSalaryCents = prof?.monthly_salary_cents || 0;
      const allowanceCents = prof?.fuel_allowance_cents || 0;
      const openAdvanceCents = openAdvByUser.get(u.id) || 0;
      const paidRun = runByUser.get(u.id) || null;
      return {
        personType: "staff" as const,
        id: u.id,
        name: u.name,
        subtitle: u.role.replace("_", " "),
        clockedIn: openShiftByUser.has(u.id),
        hoursWorked: Math.round((hoursByUser.get(u.id) || 0) * 10) / 10,
        deliveriesCount: 0,
        baseSalaryCents,
        perDeliveryCommissionCents: 0,
        commissionCents: 0,
        allowanceCents,
        openAdvanceCents,
        netPayableCents: Math.max(0, baseSalaryCents + allowanceCents - openAdvanceCents),
        paidRun,
      };
    });

  const riderSheet = ridersList.map((r) => {
    const prof = profileByRider.get(r.id);
    const baseSalaryCents = prof?.monthly_salary_cents || 0;
    const perDeliveryCommissionCents = prof?.per_delivery_commission_cents || 0;
    const allowanceCents = prof?.fuel_allowance_cents || 0;
    const deliveriesCount = deliveriesByRider.get(r.id) || 0;
    const commissionCents = deliveriesCount * perDeliveryCommissionCents;
    const openAdvanceCents = openAdvByRider.get(r.id) || 0;
    const paidRun = runByRider.get(r.id) || null;
    return {
      personType: "rider" as const,
      id: r.id,
      name: r.name,
      subtitle: `Rider · ${r.vehicle_type}`,
      clockedIn: r.status !== "offline",
      hoursWorked: 0,
      deliveriesCount,
      baseSalaryCents,
      perDeliveryCommissionCents,
      commissionCents,
      allowanceCents,
      openAdvanceCents,
      netPayableCents: Math.max(0, baseSalaryCents + commissionCents + allowanceCents - openAdvanceCents),
      paidRun,
    };
  });

  const sheet = [...staffSheet, ...riderSheet];
  const summary = {
    totalPayrollDueCents: sheet.filter((s) => !s.paidRun).reduce((sum, s) => sum + s.netPayableCents, 0),
    totalRiderCommissionCents: riderSheet.reduce((sum, r) => sum + r.commissionCents, 0),
    openAdvancesCents: totalOpenAdvancesCents,
    paidThisMonthCents: monthRuns.reduce((sum, r) => sum + r.net_paid_cents, 0),
  };

  return c.json({
    success: true,
    data: {
      month,
      summary,
      sheet,
      advances,
      runs,
    },
  });
});

hrRoute.put(
  "/profile",
  requirePermission("staff:update"),
  zValidator(
    "json",
    z.object({
      personType: z.enum(["staff", "rider"]),
      personId: z.string().uuid(),
      monthlySalaryCents: z.number().int().min(0),
      perDeliveryCommissionCents: z.number().int().min(0).default(0),
      fuelAllowanceCents: z.number().int().min(0).default(0),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const b = c.req.valid("json");

    const whereCond =
      b.personType === "staff"
        ? and(eq(schema.staffPayProfiles.branch_id, branchId), eq(schema.staffPayProfiles.user_id, b.personId))
        : and(eq(schema.staffPayProfiles.branch_id, branchId), eq(schema.staffPayProfiles.rider_id, b.personId));

    const [existing] = await db.select().from(schema.staffPayProfiles).where(whereCond).limit(1);
    if (existing) {
      const [updated] = await db
        .update(schema.staffPayProfiles)
        .set({
          monthly_salary_cents: b.monthlySalaryCents,
          per_delivery_commission_cents: b.perDeliveryCommissionCents,
          fuel_allowance_cents: b.fuelAllowanceCents,
          updated_at: new Date(),
        })
        .where(eq(schema.staffPayProfiles.id, existing.id))
        .returning();
      return c.json({ success: true, data: updated });
    }

    const [created] = await db
      .insert(schema.staffPayProfiles)
      .values({
        organization_id: organizationId,
        branch_id: branchId,
        user_id: b.personType === "staff" ? b.personId : null,
        rider_id: b.personType === "rider" ? b.personId : null,
        monthly_salary_cents: b.monthlySalaryCents,
        per_delivery_commission_cents: b.perDeliveryCommissionCents,
        fuel_allowance_cents: b.fuelAllowanceCents,
      })
      .returning();
    return c.json({ success: true, data: created }, 201);
  },
);

hrRoute.post(
  "/advances",
  requirePermission("staff:update"),
  zValidator(
    "json",
    z.object({
      personType: z.enum(["staff", "rider"]),
      personId: z.string().uuid(),
      personName: z.string().trim().min(1).max(160),
      amountCents: z.number().int().min(1),
      method: z.enum(["cash", "bank", "transfer"]).default("cash"),
      notes: z.string().trim().max(300).optional().nullable(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const user = c.get("user") as any;
    const b = c.req.valid("json");

    let voucherId: string | null = null;
    let voucherNumber: string | null = null;
    try {
      const { debitAcc, creditAcc } = await resolvePayrollAccounts(organizationId, b.method, true);
      if (debitAcc && creditAcc) {
        const res = await createVoucher({
          organizationId,
          branchId,
          voucherType: "PV",
          voucherDate: new Date(),
          status: "pending_approval",
          reference: `ADV-${b.personName.slice(0, 10).toUpperCase().replace(/\s+/g, "")}`,
          narration: `Salary Advance — ${b.personName}${b.notes ? ` · ${b.notes}` : ""}`,
          sourceType: "staff_advance",
          createdBy: user?.id ?? null,
          lines: [
            { accountId: debitAcc, description: `Advance to ${b.personName}`, partyName: b.personName, debitCents: b.amountCents, creditCents: 0 },
            { accountId: creditAcc, description: `Paid via ${b.method}`, partyName: b.personName, debitCents: 0, creditCents: b.amountCents },
          ],
        });
        voucherId = res.voucher.id;
        voucherNumber = res.voucher.voucher_number;
      }
    } catch {
      // Non-blocking
    }

    const [created] = await db
      .insert(schema.staffAdvances)
      .values({
        organization_id: organizationId,
        branch_id: branchId,
        user_id: b.personType === "staff" ? b.personId : null,
        rider_id: b.personType === "rider" ? b.personId : null,
        person_name: b.personName,
        amount_cents: b.amountCents,
        method: b.method,
        notes: b.notes || null,
        voucher_id: voucherId,
        voucher_number: voucherNumber,
        given_by: user?.id ?? null,
      })
      .returning();
    return c.json({ success: true, data: created }, 201);
  },
);

hrRoute.post(
  "/payroll",
  requirePermission("staff:update"),
  zValidator(
    "json",
    z.object({
      periodYm: z.string().regex(/^\d{4}-\d{2}$/),
      personType: z.enum(["staff", "rider"]),
      personId: z.string().uuid(),
      personName: z.string().trim().min(1).max(160),
      baseSalaryCents: z.number().int().min(0),
      deliveriesCount: z.number().int().min(0).default(0),
      commissionCents: z.number().int().min(0).default(0),
      allowanceCents: z.number().int().min(0).default(0),
      bonusCents: z.number().int().min(0).default(0),
      method: z.enum(["cash", "bank", "transfer"]).default("cash"),
      notes: z.string().trim().max(300).optional().nullable(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const user = c.get("user") as any;
    const b = c.req.valid("json");

    const openAdvWhere =
      b.personType === "staff"
        ? and(eq(schema.staffAdvances.branch_id, branchId), eq(schema.staffAdvances.user_id, b.personId), eq(schema.staffAdvances.is_deducted, false))
        : and(eq(schema.staffAdvances.branch_id, branchId), eq(schema.staffAdvances.rider_id, b.personId), eq(schema.staffAdvances.is_deducted, false));

    const openAdvs = await db.select().from(schema.staffAdvances).where(openAdvWhere);
    const advancesDeductedCents = openAdvs.reduce((s, a) => s + a.amount_cents, 0);
    const grossCents = b.baseSalaryCents + b.commissionCents + b.allowanceCents + b.bonusCents;
    const netPaidCents = Math.max(0, grossCents - advancesDeductedCents);

    let voucherId: string | null = null;
    let voucherNumber: string | null = null;
    try {
      const { debitAcc, creditAcc } = await resolvePayrollAccounts(organizationId, b.method, false);
      if (debitAcc && creditAcc && netPaidCents > 0) {
        const res = await createVoucher({
          organizationId,
          branchId,
          voucherType: "PV",
          voucherDate: new Date(),
          status: "pending_approval",
          reference: `PAY-${b.periodYm}-${b.personName.slice(0, 8).toUpperCase().replace(/\s+/g, "")}`,
          narration: `Payroll (${b.periodYm}) — ${b.personName} (${b.personType})${b.deliveriesCount ? ` · ${b.deliveriesCount} deliveries` : ""}`,
          sourceType: "payroll",
          createdBy: user?.id ?? null,
          lines: [
            { accountId: debitAcc, description: `Salary/Commission ${b.periodYm} — ${b.personName}`, partyName: b.personName, debitCents: netPaidCents, creditCents: 0 },
            { accountId: creditAcc, description: `Paid via ${b.method}`, partyName: b.personName, debitCents: 0, creditCents: netPaidCents },
          ],
        });
        voucherId = res.voucher.id;
        voucherNumber = res.voucher.voucher_number;
      }
    } catch {
      // Non-blocking
    }

    const [run] = await db
      .insert(schema.payrollRuns)
      .values({
        organization_id: organizationId,
        branch_id: branchId,
        period_ym: b.periodYm,
        user_id: b.personType === "staff" ? b.personId : null,
        rider_id: b.personType === "rider" ? b.personId : null,
        person_name: b.personName,
        person_type: b.personType,
        base_salary_cents: b.baseSalaryCents,
        deliveries_count: b.deliveriesCount,
        commission_cents: b.commissionCents,
        allowance_cents: b.allowanceCents,
        bonus_cents: b.bonusCents,
        advances_deducted_cents: advancesDeductedCents,
        net_paid_cents: netPaidCents,
        method: b.method,
        notes: b.notes || null,
        voucher_id: voucherId,
        voucher_number: voucherNumber,
        paid_by: user?.id ?? null,
      })
      .returning();

    if (openAdvs.length > 0) {
      await db
        .update(schema.staffAdvances)
        .set({ is_deducted: true, payroll_id: run.id })
        .where(inArray(schema.staffAdvances.id, openAdvs.map((a) => a.id)));
    }

    return c.json({ success: true, data: run }, 201);
  },
);

hrRoute.post(
  "/clock-toggle",
  requirePermission("staff:update"),
  zValidator("json", z.object({ userId: z.string().uuid() })),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const { userId } = c.req.valid("json");

    const [open] = await db
      .select()
      .from(schema.shifts)
      .where(and(eq(schema.shifts.branch_id, branchId), eq(schema.shifts.user_id, userId), isNull(schema.shifts.end_time)))
      .limit(1);

    if (open) {
      await db.update(schema.shifts).set({ end_time: new Date() }).where(eq(schema.shifts.id, open.id));
      return c.json({ success: true, data: { clockedIn: false } });
    }
    await db.insert(schema.shifts).values({
      organization_id: organizationId,
      branch_id: branchId,
      user_id: userId,
      start_time: new Date(),
    });
    return c.json({ success: true, data: { clockedIn: true } });
  },
);

export { hrRoute };
