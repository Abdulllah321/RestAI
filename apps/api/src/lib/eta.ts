export interface EtaItemInput {
  name: string;
  preparationTimeMin?: number | null;
  quantity: number;
}

export interface OrderEta {
  prepMin: number;
  minMinutes: number;
  maxMinutes: number;
  transitMin: number;
  bottleneckItem: { name: string; prepMin: number } | null;
  summaryText: string;
  estimatedArrivalIso: string;
}

const QUICK_PLATE_REGEX =
  /\b(biryani|pulao|nihari|haleem|qorma|korma|curry|dal|daal|chana|raita|chutney|salad|lassi|chai|tea|coffee|soda|cola|coke|pepsi|water|juice|drink|kheer|gulab|rasmalai|dessert|sweet|cake|ice\s*cream)\b/i;

const GRILL_FRESH_REGEX =
  /\b(kabab|kebab|seekh|tikka|boti|bbq|barbecue|karahi|handi|grill|charcoal|chapli|reshmi|bihari|chops|platter|steak|roast|broast|pizza|shawarma|tandoori\s+chicken)\b/i;

const LIGHT_PREP_REGEX = /\b(naan|roti|paratha|kulcha|samosa|pakora|roll|fries|soup|starter|appetizer)\b/i;

/**
 * Returns the configured `preparation_time_min` if set on the menu item,
 * otherwise infers realistic kitchen prep time (e.g. deg Biryani ~5m vs fresh Seekh Kabab ~20m).
 */
export function effectiveDishPrepMin(name: string, configuredMin?: number | null): number {
  if (typeof configuredMin === "number" && Number.isFinite(configuredMin) && configuredMin > 0) {
    return Math.round(configuredMin);
  }
  if (GRILL_FRESH_REGEX.test(name)) return 20;
  if (QUICK_PLATE_REGEX.test(name)) return 5;
  if (LIGHT_PREP_REGEX.test(name)) return 8;
  return 12;
}

/**
 * Calculates parallel-station kitchen prep time + delivery transit ETA.
 */
export function calculateOrderEta(
  items: EtaItemInput[],
  orderType: string,
  baseDate: Date = new Date(),
): OrderEta {
  if (!items.length) {
    const isDelivery = orderType === "delivery";
    const prepMin = 10;
    const transitMin = isDelivery ? 15 : 0;
    const minMinutes = prepMin + transitMin;
    const maxMinutes = minMinutes + (isDelivery ? 10 : 5);
    return {
      prepMin,
      minMinutes,
      maxMinutes,
      transitMin,
      bottleneckItem: null,
      summaryText: isDelivery
        ? `~${minMinutes}–${maxMinutes} min (${prepMin} min prep + delivery)`
        : `~${minMinutes}–${maxMinutes} min`,
      estimatedArrivalIso: new Date(baseDate.getTime() + minMinutes * 60_000).toISOString(),
    };
  }

  let maxItemPrep = 0;
  let bottleneck: { name: string; prepMin: number } | null = null;
  let totalUnits = 0;

  for (const item of items) {
    const qty = Math.max(1, item.quantity || 1);
    totalUnits += qty;
    const prep = effectiveDishPrepMin(item.name, item.preparationTimeMin);
    if (prep > maxItemPrep) {
      maxItemPrep = prep;
      bottleneck = { name: item.name, prepMin: prep };
    }
  }

  // Small parallel packing buffer for larger orders (+2 min per extra 3 items, max +10 min)
  const volumeBuffer = Math.min(10, Math.floor(Math.max(0, totalUnits - 2) / 3) * 2);
  const prepMin = Math.max(4, maxItemPrep + volumeBuffer);

  const isDelivery = orderType === "delivery";
  const transitMin = isDelivery ? 15 : 0;
  const minMinutes = prepMin + transitMin;
  const maxMinutes = minMinutes + (isDelivery ? 10 : 5);

  const prepReason =
    bottleneck && bottleneck.prepMin >= 15
      ? `${bottleneck.name} fresh prep ~${prepMin} min`
      : `~${prepMin} min kitchen prep`;

  const summaryText = isDelivery
    ? `~${minMinutes}–${maxMinutes} min (${prepReason} + delivery)`
    : `~${minMinutes}–${maxMinutes} min (${prepReason})`;

  return {
    prepMin,
    minMinutes,
    maxMinutes,
    transitMin,
    bottleneckItem: bottleneck,
    summaryText,
    estimatedArrivalIso: new Date(baseDate.getTime() + minMinutes * 60_000).toISOString(),
  };
}
