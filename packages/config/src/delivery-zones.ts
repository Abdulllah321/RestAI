export interface DeliveryZoneLike {
  id: string;
  name: string;
  keywords: string;
  fee_cents: number;
  free_delivery_min_cents: number | null;
  estimated_extra_min: number;
  max_distance_km?: number | null;
  sort_order?: number;
  is_active?: boolean;
}

export interface ParsedRangeRule {
  raw: string;
  area: string;
  unit: string | null;
  start: number;
  end: number;
  count: number;
}

export interface ZoneMatchResult<T extends DeliveryZoneLike = DeliveryZoneLike> {
  zone: T;
  matchedRule: string;
  matchedDetail: string;
  matchType: "manual" | "range" | "distance" | "exact_keyword" | "zone_name" | "area_fallback";
  score: number;
  distanceKm?: number | null;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

const UNIT_ALIASES: Record<string, string[]> = {
  block: ["block", "blk", "bl"],
  phase: ["phase", "ph"],
  sector: ["sector", "sec"],
  street: ["street", "st"],
  zone: ["zone"],
  scheme: ["scheme"],
  stage: ["stage"],
  part: ["part"],
};

const ALL_UNIT_WORDS = Object.values(UNIT_ALIASES).flat();

const AREA_SYNONYMS: Record<string, string[]> = {
  johar: ["johar", "jauhar"],
  gulistan: ["gulistan", "glistan", "gulshan e johar"],
  gulshan: ["gulshan"],
  dha: ["dha", "defence", "defense"],
  pechs: ["pechs", "p e c h s"],
  nazimabad: ["nazimabad", "nazmabad"],
  clifton: ["clifton"],
  bahria: ["bahria", "bahria town"],
  kda: ["kda", "k d a"],
  fb: ["fb area", "federal b", "f b area"],
};

const REVERSE_UNIT = new Map<string, string>();
for (const [canonical, list] of Object.entries(UNIT_ALIASES)) {
  for (const w of list) REVERSE_UNIT.set(w, canonical);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeGeoText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/[.,/#!$%^&*;:{}=_`~()'"\\]+/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function containsWholePhrase(normalizedHaystack: string, phrase: string): boolean {
  const norm = normalizeGeoText(phrase);
  if (!norm) return false;
  const re = new RegExp(`(?:^|\\s)${escapeRegex(norm)}(?:$|\\s)`, "i");
  return re.test(normalizedHaystack);
}

function matchesArea(normalizedAddr: string, rawArea: string): boolean {
  const area = normalizeGeoText(rawArea);
  if (!area) return true;
  if (containsWholePhrase(normalizedAddr, area)) return true;

  // Check synonym expansion per token
  const tokens = area.split(" ").filter((t) => t.length > 0 && t !== "e");
  if (tokens.length === 0) return true;
  return tokens.every((tok) => {
    const syns = AREA_SYNONYMS[tok];
    if (syns) return syns.some((s) => containsWholePhrase(normalizedAddr, s));
    return containsWholePhrase(normalizedAddr, tok);
  });
}

function extractAddressUnitNumbers(normalizedAddr: string, preferredUnit: string | null, area: string): Array<{ num: number; label: string }> {
  const found: Array<{ num: number; label: string }> = [];
  const seen = new Set<string>();

  const unitList = preferredUnit && UNIT_ALIASES[preferredUnit]
    ? UNIT_ALIASES[preferredUnit]
    : ALL_UNIT_WORDS;

  const unitPattern = unitList.map(escapeRegex).join("|");
  const reUnit = new RegExp(`(?:^|\\s)(${unitPattern})\\s*(?:no\\s*)?(\\d{1,3})(?:$|\\s|[a-z](?:$|\\s))`, "gi");
  let m: RegExpExecArray | null;
  while ((m = reUnit.exec(normalizedAddr)) !== null) {
    const unitWord = REVERSE_UNIT.get(m[1].toLowerCase()) || m[1].toLowerCase();
    const num = parseInt(m[2], 10);
    if (!Number.isNaN(num)) {
      const key = `${unitWord}:${num}`;
      if (!seen.has(key)) {
        seen.add(key);
        found.push({ num, label: `${unitWord[0].toUpperCase()}${unitWord.slice(1)} ${num}` });
      }
    }
  }

  // Also allow number directly following area name, e.g. "johar 9" or "gulshan 13"
  if (area) {
    const areaTokens = normalizeGeoText(area).split(" ").filter(Boolean);
    const lastToken = areaTokens[areaTokens.length - 1];
    const variants = new Set<string>([normalizeGeoText(area)]);
    if (lastToken) {
      variants.add(lastToken);
      for (const s of AREA_SYNONYMS[lastToken] || []) variants.add(s);
    }
    const areaPat = [...variants].filter(Boolean).map(escapeRegex).join("|");
    if (areaPat) {
      const reAreaNum = new RegExp(`(?:^|\\s)(?:${areaPat})\\s+(\\d{1,3})(?:$|\\s)`, "gi");
      while ((m = reAreaNum.exec(normalizedAddr)) !== null) {
        const num = parseInt(m[1], 10);
        if (!Number.isNaN(num)) {
          const key = `area:${num}`;
          if (!seen.has(key)) {
            seen.add(key);
            found.push({ num, label: `${rawTitle(area)} ${num}` });
          }
        }
      }
    }
  }

  return found;
}

function rawTitle(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

/**
 * Parse numeric ranges like "Johar 1-10", "Johar Block 1–10", "Block 1 to 10", "DHA Phase 1-8".
 */
export function parseRangeRule(rawToken: string): ParsedRangeRule | null {
  const cleaned = rawToken
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

  const match = cleaned.match(/^(.*?)\b(\d{1,3})\s*(?:-|to)\s*(\d{1,3})\b(.*)$/i);
  if (!match) return null;

  const start = parseInt(match[2], 10);
  const end = parseInt(match[3], 10);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start || end - start > 100) return null;

  const prefix = match[1].replace(/[-,:;]+$/g, "").trim();
  const suffix = match[4].replace(/^[-,:;)]+/g, "").trim();
  if (/^(km|kms|kilometer|kilometers|m|meter|meters|mi|mile|miles|min|mins|minute|minutes|hr|hrs|hour|hours|rs|pkr|usd)\b/i.test(suffix)) {
    return null;
  }

  const prefixWords = prefix ? normalizeGeoText(prefix).split(" ").filter(Boolean) : [];
  let unit: string | null = null;
  if (prefixWords.length > 0) {
    const last = prefixWords[prefixWords.length - 1];
    if (REVERSE_UNIT.has(last)) {
      unit = REVERSE_UNIT.get(last) || null;
      prefixWords.pop();
    }
  }

  const area = [...prefixWords, ...(suffix ? normalizeGeoText(suffix).split(" ").filter(Boolean) : [])].join(" ").trim();
  if (!area && !unit) return null;

  return {
    raw: cleaned,
    area,
    unit,
    start,
    end,
    count: end - start + 1,
  };
}

export function extractRangeRules(zoneName: string, keywordsCsv: string): ParsedRangeRule[] {
  const tokens = [
    zoneName,
    ...(keywordsCsv || "").split(",").map((k) => k.trim()),
  ].filter(Boolean);

  const rules: ParsedRangeRule[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    const r = parseRangeRule(tok);
    if (r) {
      const key = `${r.area}|${r.unit || ""}|${r.start}-${r.end}`;
      if (!seen.has(key)) {
        seen.add(key);
        rules.push(r);
      }
    }
  }
  return rules;
}

/**
 * Matches a customer address (or manually chosen zoneId) against active delivery zones.
 * Supports:
 *  - Numeric range rules: "Johar 1-10", "Johar Block 1-10", "DHA Phase 1-8", "Block 1 to 5"
 *  - Whole-word / boundary matching ("Block 1" will NOT match "Block 10" or "Block 19")
 *  - Abbreviation & spelling aliases ("blk" <-> "block", "ph" <-> "phase", "jauhar" <-> "johar")
 *  - Ignores house/flat/plot numbers so "House 5, Johar Block 15" matches "Johar 11-20", not "Johar 1-10"
 *  - Specificity scoring so exact range/phrase matches beat broad fallback keywords
 */
export function matchDeliveryZone<T extends DeliveryZoneLike>(
  zones: readonly T[],
  options: {
    address?: string | null;
    zoneId?: string | null;
    customerLat?: number | null;
    customerLng?: number | null;
    branchLat?: number | null;
    branchLng?: number | null;
    includeInactive?: boolean;
  },
): ZoneMatchResult<T> | null {
  const pool = options.includeInactive ? zones : zones.filter((z) => z.is_active !== false);
  if (pool.length === 0) return null;

  const hasCoords =
    typeof options.customerLat === "number" &&
    typeof options.customerLng === "number" &&
    typeof options.branchLat === "number" &&
    typeof options.branchLng === "number" &&
    Number.isFinite(options.customerLat) &&
    Number.isFinite(options.customerLng) &&
    Number.isFinite(options.branchLat) &&
    Number.isFinite(options.branchLng);
  const distKm = hasCoords
    ? haversineKm(options.branchLat!, options.branchLng!, options.customerLat!, options.customerLng!)
    : null;

  if (options.zoneId) {
    const manual = pool.find((z) => z.id === options.zoneId);
    if (manual) {
      return {
        zone: manual,
        matchedRule: manual.name,
        matchedDetail: "Selected manually",
        matchType: "manual",
        score: 1000,
        distanceKm: distKm,
      };
    }
  }

  const rawAddress = (options.address || "").trim();
  const normAddr = rawAddress ? normalizeGeoText(rawAddress) : "";
  if (!normAddr && distKm === null) return null;

  let best: ZoneMatchResult<T> | null = null;

  const consider = (candidate: ZoneMatchResult<T>) => {
    if (!best) {
      best = candidate;
      return;
    }
    if (candidate.score !== best.score) {
      if (candidate.score > best.score) best = candidate;
      return;
    }
    const aOrder = candidate.zone.sort_order ?? 0;
    const bOrder = best.zone.sort_order ?? 0;
    if (aOrder !== bOrder) {
      if (aOrder < bOrder) best = candidate;
      return;
    }
    if (candidate.zone.fee_cents < best.zone.fee_cents) {
      best = candidate;
    }
  };

  for (const zone of pool) {
    // 0. Check GPS distance radius rule (smallest matching radius gets higher score)
    if (distKm !== null && typeof zone.max_distance_km === "number" && zone.max_distance_km > 0 && distKm <= zone.max_distance_km) {
      consider({
        zone,
        matchedRule: `≤ ${zone.max_distance_km} km`,
        matchedDetail: `${distKm.toFixed(1)} km away (within ${zone.max_distance_km} km radius)`,
        matchType: "distance",
        score: 110 + Math.max(0, 20 - zone.max_distance_km * 0.5),
        distanceKm: distKm,
      });
    }

    if (!normAddr) continue;

    const tokens = (zone.keywords || "")
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);

    // 1. Check range rules from zone name + keywords
    const allRangeSources = [zone.name, ...tokens];
    for (const src of allRangeSources) {
      const rule = parseRangeRule(src);
      if (!rule) continue;
      if (rule.area && !matchesArea(normAddr, rule.area)) continue;

      const unitNums = extractAddressUnitNumbers(normAddr, rule.unit, rule.area);
      const hit = unitNums.find((u) => u.num >= rule.start && u.num <= rule.end);
      if (hit) {
        const specificityBonus = (rule.area ? 40 : 0) + (rule.unit ? 15 : 0) - Math.min(rule.count, 50) * 0.2;
        consider({
          zone,
          matchedRule: rule.raw,
          matchedDetail: `${rule.raw} → ${hit.label}`,
          matchType: "range",
          score: 120 + specificityBonus,
        });
      }
    }

    // 2. Exact whole-phrase match on zone name (when zone name isn't purely a range)
    const nameIsRange = Boolean(parseRangeRule(zone.name));
    if (!nameIsRange && matchesArea(normAddr, zone.name)) {
      const words = normalizeGeoText(zone.name).split(" ").filter(Boolean).length;
      consider({
        zone,
        matchedRule: zone.name,
        matchedDetail: `Zone name "${zone.name}"`,
        matchType: "zone_name",
        score: 70 + words * 10 + Math.min(zone.name.length, 30) * 0.2,
      });
    }

    // 3. Exact keyword matches (with unit alias + boundary safety)
    for (const kw of tokens) {
      if (parseRangeRule(kw)) continue; // already evaluated as range above
      const normKw = normalizeGeoText(kw);
      if (!normKw) continue;

      // Expand single-unit keyword like "block 9" -> also check "blk 9"
      const unitKwMatch = normKw.match(/^([a-z]+)\s+(\d{1,3})$/);
      if (unitKwMatch && REVERSE_UNIT.has(unitKwMatch[1])) {
        const canon = REVERSE_UNIT.get(unitKwMatch[1])!;
        const num = unitKwMatch[2];
        const variants = UNIT_ALIASES[canon] || [canon];
        const hit = variants.some((v) => containsWholePhrase(normAddr, `${v} ${num}`));
        if (hit) {
          consider({
            zone,
            matchedRule: kw,
            matchedDetail: `Keyword "${kw}"`,
            matchType: "exact_keyword",
            score: 85 + Math.min(normKw.length, 30) * 0.2,
          });
        }
        continue;
      }

      if (matchesArea(normAddr, kw)) {
        const words = normKw.split(" ").filter(Boolean).length;
        const hasNumber = /\d/.test(normKw);
        const isBroadSingle = words === 1 && !hasNumber;
        consider({
          zone,
          matchedRule: kw,
          matchedDetail: isBroadSingle ? `Broad area "${kw}"` : `Keyword "${kw}"`,
          matchType: isBroadSingle ? "area_fallback" : "exact_keyword",
          score: isBroadSingle ? 40 + Math.min(normKw.length, 20) * 0.2 : 85 + words * 8 + (hasNumber ? 10 : 0),
        });
      }
    }
  }

  if (best && distKm !== null) {
    (best as ZoneMatchResult<T>).distanceKm = distKm;
  }
  return best;
}

export function calculateZoneQuote<T extends DeliveryZoneLike>(
  zone: T | null,
  subtotalCents: number,
): {
  deliveryFeeCents: number;
  freeDeliveryApplied: boolean;
  remainingForFreeCents: number;
  estimatedExtraMin: number;
} {
  if (!zone) {
    return {
      deliveryFeeCents: 0,
      freeDeliveryApplied: false,
      remainingForFreeCents: 0,
      estimatedExtraMin: 0,
    };
  }
  const freeMin = zone.free_delivery_min_cents;
  const freeApplied = typeof freeMin === "number" && freeMin > 0 && subtotalCents >= freeMin;
  const remaining = typeof freeMin === "number" && freeMin > subtotalCents ? freeMin - subtotalCents : 0;
  return {
    deliveryFeeCents: freeApplied ? 0 : zone.fee_cents,
    freeDeliveryApplied: freeApplied,
    remainingForFreeCents: remaining,
    estimatedExtraMin: zone.estimated_extra_min || 0,
  };
}
