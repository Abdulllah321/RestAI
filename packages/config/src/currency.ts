export interface CurrencyMeta {
  code: string;
  name: string;
  symbol: string;
  locale: string;
  decimals: number;
  spaceAfterSymbol: boolean;
  defaultTimezone: string;
}

export const CURRENCY_CATALOG: Record<string, CurrencyMeta> = {
  USD: { code: "USD", name: "US Dollar", symbol: "$", locale: "en-US", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "America/New_York" },
  PKR: { code: "PKR", name: "Pakistani Rupee", symbol: "Rs.", locale: "en-PK", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Karachi" },
  AED: { code: "AED", name: "UAE Dirham", symbol: "AED", locale: "en-AE", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Dubai" },
  SAR: { code: "SAR", name: "Saudi Riyal", symbol: "SAR", locale: "en-SA", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Riyadh" },
  GBP: { code: "GBP", name: "British Pound", symbol: "£", locale: "en-GB", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "Europe/London" },
  EUR: { code: "EUR", name: "Euro", symbol: "€", locale: "en-IE", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "Europe/Berlin" },
  CAD: { code: "CAD", name: "Canadian Dollar", symbol: "C$", locale: "en-CA", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "America/Toronto" },
  AUD: { code: "AUD", name: "Australian Dollar", symbol: "A$", locale: "en-AU", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "Australia/Sydney" },
  INR: { code: "INR", name: "Indian Rupee", symbol: "₹", locale: "en-IN", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "Asia/Kolkata" },
  QAR: { code: "QAR", name: "Qatari Riyal", symbol: "QAR", locale: "en-QA", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Qatar" },
  KWD: { code: "KWD", name: "Kuwaiti Dinar", symbol: "KWD", locale: "en-KW", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Kuwait" },
  OMR: { code: "OMR", name: "Omani Rial", symbol: "OMR", locale: "en-OM", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Muscat" },
  BHD: { code: "BHD", name: "Bahraini Dinar", symbol: "BHD", locale: "en-BH", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Bahrain" },
  BDT: { code: "BDT", name: "Bangladeshi Taka", symbol: "৳", locale: "en-BD", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "Asia/Dhaka" },
  MYR: { code: "MYR", name: "Malaysian Ringgit", symbol: "RM", locale: "en-MY", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "Asia/Kuala_Lumpur" },
  TRY: { code: "TRY", name: "Turkish Lira", symbol: "₺", locale: "tr-TR", decimals: 2, spaceAfterSymbol: false, defaultTimezone: "Europe/Istanbul" },
  PEN: { code: "PEN", name: "Peruvian Sol", symbol: "S/", locale: "es-PE", decimals: 2, spaceAfterSymbol: true, defaultTimezone: "America/Lima" },
};

export const CURRENCY_OPTIONS: CurrencyMeta[] = [
  CURRENCY_CATALOG.PKR,
  CURRENCY_CATALOG.USD,
  CURRENCY_CATALOG.AED,
  CURRENCY_CATALOG.SAR,
  CURRENCY_CATALOG.GBP,
  CURRENCY_CATALOG.EUR,
  CURRENCY_CATALOG.CAD,
  CURRENCY_CATALOG.AUD,
  CURRENCY_CATALOG.INR,
  CURRENCY_CATALOG.QAR,
  CURRENCY_CATALOG.KWD,
  CURRENCY_CATALOG.OMR,
  CURRENCY_CATALOG.BHD,
  CURRENCY_CATALOG.BDT,
  CURRENCY_CATALOG.MYR,
  CURRENCY_CATALOG.TRY,
  CURRENCY_CATALOG.PEN,
];

export const TIMEZONE_OPTIONS = [
  { value: "Asia/Karachi", label: "Pakistan Time (Asia/Karachi)" },
  { value: "Asia/Dubai", label: "Gulf Time — UAE (Asia/Dubai)" },
  { value: "Asia/Riyadh", label: "Arabia Time — Saudi (Asia/Riyadh)" },
  { value: "Asia/Qatar", label: "Qatar Time (Asia/Qatar)" },
  { value: "Asia/Kuwait", label: "Kuwait Time (Asia/Kuwait)" },
  { value: "Asia/Kolkata", label: "India Time (Asia/Kolkata)" },
  { value: "Asia/Dhaka", label: "Bangladesh Time (Asia/Dhaka)" },
  { value: "Asia/Kuala_Lumpur", label: "Malaysia Time (Asia/Kuala_Lumpur)" },
  { value: "Europe/London", label: "UK Time (Europe/London)" },
  { value: "Europe/Berlin", label: "Central European (Europe/Berlin)" },
  { value: "Europe/Istanbul", label: "Turkey Time (Europe/Istanbul)" },
  { value: "America/New_York", label: "Eastern Time (America/New_York)" },
  { value: "America/Chicago", label: "Central Time (America/Chicago)" },
  { value: "America/Denver", label: "Mountain Time (America/Denver)" },
  { value: "America/Phoenix", label: "Arizona (America/Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific Time (America/Los_Angeles)" },
  { value: "America/Toronto", label: "Toronto (America/Toronto)" },
  { value: "Australia/Sydney", label: "Sydney (Australia/Sydney)" },
  { value: "America/Lima", label: "Peru Time (America/Lima)" },
] as const;

export function getCurrencyMeta(code?: string | null): CurrencyMeta {
  const upper = (code || "USD").toUpperCase().trim();
  return (
    CURRENCY_CATALOG[upper] || {
      code: upper || "USD",
      name: upper || "USD",
      symbol: upper || "$",
      locale: "en-US",
      decimals: 2,
      spaceAfterSymbol: true,
      defaultTimezone: "UTC",
    }
  );
}

export function getCurrencySymbol(code?: string | null): string {
  return getCurrencyMeta(code).symbol;
}

/**
 * Formats an integer amount in minor units (cents/paisa) into a localized currency string.
 * Uses explicit symbols for clean, predictable rendering across Node/Bun/browsers (e.g. "Rs. 1,250.00", "$15.99", "S/ 45.00").
 */
export function formatMoney(
  cents: number | null | undefined,
  currency: string = "USD",
  options?: { trimZeroDecimals?: boolean },
): string {
  const meta = getCurrencyMeta(currency);
  const safeCents = Number.isFinite(cents as number) ? (cents as number) : 0;
  const isNeg = safeCents < 0;
  const abs = Math.abs(safeCents) / 100;
  const trim = options?.trimZeroDecimals && Math.abs(safeCents) % 100 === 0;
  const minFrac = trim ? 0 : meta.decimals;
  const maxFrac = meta.decimals;

  let formattedNumber: string;
  try {
    formattedNumber = abs.toLocaleString(meta.locale, {
      minimumFractionDigits: minFrac,
      maximumFractionDigits: maxFrac,
    });
  } catch {
    formattedNumber = abs.toFixed(minFrac);
  }

  const sep = meta.spaceAfterSymbol ? " " : "";
  return `${isNeg ? "-" : ""}${meta.symbol}${sep}${formattedNumber}`;
}

/**
 * Compact format for chart axes & tiny KPI labels (e.g. "Rs. 12.5k", "$1.2k").
 */
export function formatMoneyCompact(cents: number | null | undefined, currency: string = "USD"): string {
  const meta = getCurrencyMeta(currency);
  const safeCents = Number.isFinite(cents as number) ? (cents as number) : 0;
  const isNeg = safeCents < 0;
  const abs = Math.abs(safeCents) / 100;
  const sep = meta.spaceAfterSymbol ? " " : "";

  if (abs >= 1_000_000) {
    return `${isNeg ? "-" : ""}${meta.symbol}${sep}${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${isNeg ? "-" : ""}${meta.symbol}${sep}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  }
  return `${isNeg ? "-" : ""}${meta.symbol}${sep}${Math.round(abs)}`;
}
