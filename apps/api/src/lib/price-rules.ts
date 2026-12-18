export interface PriceRule {
  id: string;
  name: string;
  discountPct: number; // 1..90
  days: number[]; // 0=Sun .. 6=Sat; empty = every day
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  categoryIds: string[]; // empty = all categories
  itemIds: string[]; // empty = all items
  isActive: boolean;
}

export function readPriceRules(branchSettings: unknown): PriceRule[] {
  const root = (branchSettings as Record<string, unknown> | null) || {};
  const list = root.price_rules;
  if (!Array.isArray(list)) return [];
  return list.filter((r): r is PriceRule => Boolean(r && typeof r === "object" && typeof (r as any).name === "string"));
}

export function isPriceRuleActiveNow(rule: PriceRule, timeZone: string, now = new Date()): boolean {
  if (!rule.isActive) return false;
  let day = now.getUTCDay();
  let hhmm = now.toISOString().slice(11, 16);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
    const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    if (get("weekday") in wkMap) day = wkMap[get("weekday")];
    const hh = get("hour") === "24" ? "00" : get("hour");
    hhmm = `${hh}:${get("minute")}`;
  } catch {
    // fallback UTC
  }

  if (Array.isArray(rule.days) && rule.days.length > 0 && !rule.days.includes(day)) {
    return false;
  }

  const start = rule.startTime || "00:00";
  const end = rule.endTime || "23:59";
  if (start <= end) {
    return hhmm >= start && hhmm <= end;
  }
  // Overnight window (e.g. 22:00 - 02:00)
  return hhmm >= start || hhmm <= end;
}

export function applyBestPriceRule(
  basePriceCents: number,
  itemId: string,
  categoryId: string,
  activeRules: PriceRule[],
): { priceCents: number; originalPriceCents: number | null; dealLabel: string | null } {
  let bestPct = 0;
  let bestName: string | null = null;

  for (const r of activeRules) {
    const matchesItem = r.itemIds.length > 0 ? r.itemIds.includes(itemId) : true;
    const matchesCat = r.categoryIds.length > 0 ? r.categoryIds.includes(categoryId) : true;
    if (r.itemIds.length > 0 && r.categoryIds.length > 0) {
      if (!r.itemIds.includes(itemId) && !r.categoryIds.includes(categoryId)) continue;
    } else if (!matchesItem || !matchesCat) {
      continue;
    }
    if (r.discountPct > bestPct) {
      bestPct = r.discountPct;
      bestName = `${r.name} (-${r.discountPct}%)`;
    }
  }

  if (bestPct <= 0) {
    return { priceCents: basePriceCents, originalPriceCents: null, dealLabel: null };
  }
  const discounted = Math.max(0, Math.round((basePriceCents * (100 - bestPct)) / 100));
  return { priceCents: discounted, originalPriceCents: basePriceCents, dealLabel: bestName };
}
