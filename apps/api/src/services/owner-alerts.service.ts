import { and, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { formatMoney } from "@restai/config";
import { logger } from "../lib/logger.js";
import { normalizePhone, sendWhatsAppMessage } from "./whatsapp.service.js";

export interface OwnerAlertsConfig {
  enabled: boolean;
  phone: string;
  dailyDigestEnabled: boolean;
  dailyDigestTime: string; // "HH:mm"
  voidAlertEnabled: boolean;
  voidAlertMinCents: number; // 0 = alert on all voids
  discountAlertEnabled: boolean;
  discountAlertMinPct: number; // e.g. 15
  lowStockAlertEnabled: boolean;
  lastDigestDate?: string; // "YYYY-MM-DD"
}

export const DEFAULT_OWNER_ALERTS_CONFIG: OwnerAlertsConfig = {
  enabled: false,
  phone: "",
  dailyDigestEnabled: true,
  dailyDigestTime: "23:30",
  voidAlertEnabled: true,
  voidAlertMinCents: 0,
  discountAlertEnabled: true,
  discountAlertMinPct: 15,
  lowStockAlertEnabled: true,
};

export function parseOwnerAlertsConfig(branchSettings: unknown): OwnerAlertsConfig {
  const root = (branchSettings as Record<string, unknown> | null) || {};
  const raw = (root.owner_alerts as Partial<OwnerAlertsConfig> | undefined) || {};
  return {
    enabled: Boolean(raw.enabled),
    phone: typeof raw.phone === "string" ? raw.phone.trim() : "",
    dailyDigestEnabled: raw.dailyDigestEnabled !== false,
    dailyDigestTime:
      typeof raw.dailyDigestTime === "string" && /^\d{2}:\d{2}$/.test(raw.dailyDigestTime)
        ? raw.dailyDigestTime
        : "23:30",
    voidAlertEnabled: raw.voidAlertEnabled !== false,
    voidAlertMinCents:
      typeof raw.voidAlertMinCents === "number" && Number.isFinite(raw.voidAlertMinCents)
        ? Math.max(0, Math.round(raw.voidAlertMinCents))
        : 0,
    discountAlertEnabled: raw.discountAlertEnabled !== false,
    discountAlertMinPct:
      typeof raw.discountAlertMinPct === "number" && Number.isFinite(raw.discountAlertMinPct)
        ? Math.max(0, Math.min(100, Math.round(raw.discountAlertMinPct)))
        : 15,
    lowStockAlertEnabled: raw.lowStockAlertEnabled !== false,
    lastDigestDate: typeof raw.lastDigestDate === "string" ? raw.lastDigestDate : undefined,
  };
}

function formatZonedParts(date: Date, timeZone: string): { ymd: string; hhmm: string } {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "00";
    const hh = get("hour") === "24" ? "00" : get("hour");
    return {
      ymd: `${get("year")}-${get("month")}-${get("day")}`,
      hhmm: `${hh}:${get("minute")}`,
    };
  } catch {
    const iso = date.toISOString();
    return { ymd: iso.slice(0, 10), hhmm: iso.slice(11, 16) };
  }
}

export interface DailyDigestPayload {
  date: string;
  branchName: string;
  currency: string;
  stats: {
    totalOrders: number;
    cancelledOrders: number;
    grossSalesCents: number;
    discountsCents: number;
    voidedCents: number;
    collectedByMethod: Record<string, number>;
    totalCollectedCents: number;
    unsettledCodCents: number;
    unsettledCodCount: number;
    pendingVouchersCount: number;
    pendingVouchersCents: number;
    lowStockItems: Array<{ name: string; current: string; min: string; unit: string }>;
    topDishes: Array<{ name: string; qty: number }>;
  };
  message: string;
}

export async function buildDailyDigest(params: {
  organizationId: string;
  branchId: string;
  dateStr?: string;
}): Promise<DailyDigestPayload | null> {
  const [branch] = await db
    .select({
      id: schema.branches.id,
      name: schema.branches.name,
      currency: schema.branches.currency,
      timezone: schema.branches.timezone,
      settings: schema.branches.settings,
    })
    .from(schema.branches)
    .where(and(eq(schema.branches.id, params.branchId), eq(schema.branches.organization_id, params.organizationId)))
    .limit(1);

  if (!branch) return null;

  const currency = branch.currency || "USD";
  const tz = branch.timezone || "UTC";
  const cfg = parseOwnerAlertsConfig(branch.settings);
  const targetYmd = params.dateStr || formatZonedParts(new Date(), tz).ymd;

  // Query last 36 hours of orders/payments to accurately cover any timezone day boundary
  const now = new Date();
  const windowStart = new Date(now.getTime() - 36 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 12 * 60 * 60 * 1000);

  const [ordersRows, paymentRows, codRows, pendingVouchers, invRows] = await Promise.all([
    db
      .select({
        id: schema.orders.id,
        status: schema.orders.status,
        total: schema.orders.total,
        discount: schema.orders.discount,
        created_at: schema.orders.created_at,
      })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.branch_id, branch.id),
          gte(schema.orders.created_at, windowStart),
          lte(schema.orders.created_at, windowEnd),
        ),
      ),
    db
      .select({
        method: schema.payments.method,
        amount: schema.payments.amount,
        status: schema.payments.status,
        created_at: schema.payments.created_at,
      })
      .from(schema.payments)
      .where(
        and(
          eq(schema.payments.branch_id, branch.id),
          gte(schema.payments.created_at, windowStart),
          lte(schema.payments.created_at, windowEnd),
        ),
      ),
    db
      .select({
        cod_collected_cents: schema.deliveries.cod_collected_cents,
        order_total: schema.orders.total,
      })
      .from(schema.deliveries)
      .innerJoin(schema.orders, eq(schema.deliveries.order_id, schema.orders.id))
      .where(
        and(
          eq(schema.deliveries.branch_id, branch.id),
          eq(schema.deliveries.status, "delivered"),
          eq(schema.deliveries.is_cod, true),
          isNull(schema.deliveries.settlement_id),
        ),
      ),
    db
      .select({
        total_debit_cents: schema.financeVouchers.total_debit_cents,
      })
      .from(schema.financeVouchers)
      .where(
        and(
          eq(schema.financeVouchers.organization_id, params.organizationId),
          eq(schema.financeVouchers.status, "pending_approval"),
        ),
      ),
    db
      .select({
        name: schema.inventoryItems.name,
        current_stock: schema.inventoryItems.current_stock,
        min_stock: schema.inventoryItems.min_stock,
        unit: schema.inventoryItems.unit,
      })
      .from(schema.inventoryItems)
      .where(eq(schema.inventoryItems.branch_id, branch.id)),
  ]);

  const dayOrders = ordersRows.filter((o) => formatZonedParts(new Date(o.created_at), tz).ymd === targetYmd);
  const activeOrders = dayOrders.filter((o) => o.status !== "cancelled");
  const cancelledOrders = dayOrders.filter((o) => o.status === "cancelled");

  const grossSalesCents = activeOrders.reduce((s, o) => s + (o.total || 0), 0);
  const discountsCents = activeOrders.reduce((s, o) => s + (o.discount || 0), 0);
  const voidedCents = cancelledOrders.reduce((s, o) => s + (o.total || 0), 0);

  const dayPayments = paymentRows.filter(
    (p) => p.status === "completed" && formatZonedParts(new Date(p.created_at), tz).ymd === targetYmd,
  );
  const collectedByMethod: Record<string, number> = {};
  let totalCollectedCents = 0;
  for (const p of dayPayments) {
    const key = String(p.method || "other").toLowerCase();
    collectedByMethod[key] = (collectedByMethod[key] || 0) + (p.amount || 0);
    totalCollectedCents += p.amount || 0;
  }

  const unsettledCodCents = codRows.reduce(
    (s, d) => s + (d.cod_collected_cents > 0 ? d.cod_collected_cents : d.order_total),
    0,
  );
  const pendingVouchersCents = pendingVouchers.reduce((s, v) => s + (v.total_debit_cents || 0), 0);

  const lowStockItems = invRows
    .filter((it) => {
      const min = parseFloat(String(it.min_stock || "0"));
      const cur = parseFloat(String(it.current_stock || "0"));
      return Number.isFinite(min) && min > 0 && cur <= min;
    })
    .slice(0, 6)
    .map((it) => ({
      name: it.name,
      current: String(parseFloat(String(it.current_stock || "0"))),
      min: String(parseFloat(String(it.min_stock || "0"))),
      unit: it.unit,
    }));

  // Top 3 dishes for today
  const activeOrderIds = activeOrders.map((o) => o.id);
  const dishCounts = new Map<string, number>();
  if (activeOrderIds.length > 0) {
    const itemRows = await db
      .select({
        name: schema.orderItems.name,
        quantity: schema.orderItems.quantity,
      })
      .from(schema.orderItems)
      .where(and(inArray(schema.orderItems.order_id, activeOrderIds), ne(schema.orderItems.status, "cancelled")));
    for (const it of itemRows) {
      dishCounts.set(it.name, (dishCounts.get(it.name) || 0) + (it.quantity || 0));
    }
  }
  const topDishes = [...dishCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, qty]) => ({ name, qty }));

  const fmt = (c: number) => formatMoney(c, currency);

  const methodEntries = Object.entries(collectedByMethod)
    .sort((a, b) => b[1] - a[1])
    .map(([m, amt]) => `  • ${m.charAt(0).toUpperCase() + m.slice(1)}: *${fmt(amt)}*`);

  const lines: string[] = [
    `📊 *Daily Closing Summary — ${branch.name}*`,
    `📅 Date: ${targetYmd}`,
    "",
    `🧾 *Sales & Orders*`,
    `  • Orders: *${activeOrders.length}*${cancelledOrders.length ? ` (${cancelledOrders.length} cancelled/void)` : ""}`,
    `  • Total Sales: *${fmt(grossSalesCents)}*`,
    discountsCents > 0 ? `  • Discounts: -${fmt(discountsCents)}` : "",
    voidedCents > 0 ? `  • ⚠️ Voided: *${fmt(voidedCents)}*` : "",
    "",
    `💳 *Payments Collected (${fmt(totalCollectedCents)})*`,
    ...(methodEntries.length ? methodEntries : ["  • No completed payments recorded yet"]),
  ].filter((l, idx, arr) => !(l === "" && arr[idx - 1] === ""));

  if (codRows.length > 0) {
    lines.push("", `🛵 *Unsettled Rider COD:* *${fmt(unsettledCodCents)}* (${codRows.length} orders)`);
  }

  if (pendingVouchers.length > 0) {
    lines.push(
      "",
      `📚 *Finance Pending Approval:* *${pendingVouchers.length}* voucher${pendingVouchers.length === 1 ? "" : "s"} (${fmt(pendingVouchersCents)})`,
    );
  }

  if (topDishes.length > 0) {
    lines.push(
      "",
      `🔥 *Top Sellers Today*`,
      ...topDishes.map((d, i) => `  ${i + 1}. ${d.name} × ${d.qty}`),
    );
  }

  if (cfg.lowStockAlertEnabled && lowStockItems.length > 0) {
    lines.push(
      "",
      `📦 *Low Stock Alert (${lowStockItems.length})*`,
      ...lowStockItems.map((it) => `  • ${it.name}: ${it.current} / ${it.min} ${it.unit}`),
    );
  }

  lines.push("", `_Sent automatically by RestAI Owner Alerts_`);

  return {
    date: targetYmd,
    branchName: branch.name,
    currency,
    stats: {
      totalOrders: activeOrders.length,
      cancelledOrders: cancelledOrders.length,
      grossSalesCents,
      discountsCents,
      voidedCents,
      collectedByMethod,
      totalCollectedCents,
      unsettledCodCents,
      unsettledCodCount: codRows.length,
      pendingVouchersCount: pendingVouchers.length,
      pendingVouchersCents,
      lowStockItems,
      topDishes,
    },
    message: lines.join("\n"),
  };
}

export async function sendDailyDigestNow(params: {
  organizationId: string;
  branchId: string;
  phoneOverride?: string;
}): Promise<{ sent: boolean; phone?: string; error?: string; digest?: DailyDigestPayload }> {
  const [branch] = await db
    .select({ settings: schema.branches.settings })
    .from(schema.branches)
    .where(and(eq(schema.branches.id, params.branchId), eq(schema.branches.organization_id, params.organizationId)))
    .limit(1);

  if (!branch) return { sent: false, error: "Branch not found" };

  const cfg = parseOwnerAlertsConfig(branch.settings);
  const rawPhone = (params.phoneOverride || cfg.phone || "").trim();
  const digits = normalizePhone(rawPhone);
  if (digits.length < 7) {
    return { sent: false, error: "Please set a valid Owner WhatsApp number first" };
  }

  const digest = await buildDailyDigest({
    organizationId: params.organizationId,
    branchId: params.branchId,
  });
  if (!digest) return { sent: false, error: "Could not build digest" };

  await sendWhatsAppMessage({
    organizationId: params.organizationId,
    branchId: params.branchId,
    phoneNumber: digits,
    customerName: "Owner",
    body: digest.message,
    messageType: "owner_digest",
  });

  return { sent: true, phone: `+${digits}`, digest };
}

export async function notifyOwnerFraudAlert(params: {
  organizationId: string;
  branchId: string;
  kind: "order_void" | "order_cancel" | "payment_void" | "discount";
  orderNumber: string;
  amountCents: number;
  discountPct?: number;
  actorName?: string | null;
  reason?: string | null;
  extraNote?: string | null;
}): Promise<void> {
  try {
    const [branch] = await db
      .select({
        name: schema.branches.name,
        currency: schema.branches.currency,
        settings: schema.branches.settings,
      })
      .from(schema.branches)
      .where(and(eq(schema.branches.id, params.branchId), eq(schema.branches.organization_id, params.organizationId)))
      .limit(1);

    if (!branch) return;
    const cfg = parseOwnerAlertsConfig(branch.settings);
    if (!cfg.enabled || !cfg.phone) return;

    if (params.kind === "discount") {
      if (!cfg.discountAlertEnabled) return;
      if ((params.discountPct ?? 0) < cfg.discountAlertMinPct) return;
    } else {
      if (!cfg.voidAlertEnabled) return;
      if (cfg.voidAlertMinCents > 0 && params.amountCents < cfg.voidAlertMinCents) return;
    }

    const digits = normalizePhone(cfg.phone);
    if (digits.length < 7) return;

    const currency = branch.currency || "USD";
    const titleMap = {
      order_void: "🚨 *Alert: Closed Order Voided*",
      order_cancel: "⚠️ *Alert: Order Cancelled*",
      payment_void: "🚨 *Alert: Payment Voided / Refunded*",
      discount: "⚠️ *Alert: High Discount Applied*",
    };

    const lines = [
      titleMap[params.kind],
      `Branch: *${branch.name}*`,
      `Order: *#${params.orderNumber}*`,
      params.kind === "discount" && params.discountPct !== undefined
        ? `Discount: *${params.discountPct}%* (${formatMoney(params.amountCents, currency)})`
        : `Amount: *${formatMoney(params.amountCents, currency)}*`,
      params.actorName ? `By Staff: ${params.actorName}` : null,
      params.reason ? `Reason: ${params.reason}` : "Reason: _(none provided)_",
      params.extraNote || null,
    ].filter((l): l is string => Boolean(l));

    await sendWhatsAppMessage({
      organizationId: params.organizationId,
      branchId: params.branchId,
      phoneNumber: digits,
      customerName: "Owner",
      body: lines.join("\n"),
      messageType: "owner_alert",
    });
  } catch (err: any) {
    logger.warn("Owner fraud alert dispatch failed", { error: err?.message });
  }
}

export async function processDueOwnerDigests(): Promise<void> {
  try {
    const branches = await db
      .select({
        id: schema.branches.id,
        organization_id: schema.branches.organization_id,
        timezone: schema.branches.timezone,
        settings: schema.branches.settings,
      })
      .from(schema.branches)
      .where(eq(schema.branches.is_active, true))
      .orderBy(desc(schema.branches.created_at));

    const now = new Date();
    for (const b of branches) {
      const cfg = parseOwnerAlertsConfig(b.settings);
      if (!cfg.enabled || !cfg.dailyDigestEnabled || !cfg.phone) continue;

      const { ymd, hhmm } = formatZonedParts(now, b.timezone || "UTC");
      if (cfg.lastDigestDate === ymd) continue;
      if (hhmm < cfg.dailyDigestTime) continue;

      const res = await sendDailyDigestNow({
        organizationId: b.organization_id,
        branchId: b.id,
      });

      if (res.sent) {
        const root = ((b.settings as Record<string, unknown> | null) || {});
        const merged = {
          ...root,
          owner_alerts: {
            ...cfg,
            lastDigestDate: ymd,
          },
        };
        await db
          .update(schema.branches)
          .set({ settings: merged, updated_at: new Date() })
          .where(eq(schema.branches.id, b.id));
        logger.info("Sent scheduled daily owner WhatsApp digest", { branchId: b.id, date: ymd });
      }
    }
  } catch (err: any) {
    logger.warn("Owner digest scheduler tick failed", { error: err?.message });
  }
}
