import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  formatMoney,
  formatMoneyCompact,
  getCurrencyMeta,
  getCurrencySymbol,
} from "@restai/config";

export { getCurrencyMeta, getCurrencySymbol };

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getActiveCurrency(): string {
  if (typeof window !== "undefined") {
    const stored = localStorage.getItem("branch_currency");
    if (stored) return stored;
  }
  return "USD";
}

export function getActiveCurrencySymbol(): string {
  return getCurrencySymbol(getActiveCurrency());
}

export function getActiveTimezone(): string {
  if (typeof window !== "undefined") {
    const stored = localStorage.getItem("branch_timezone");
    if (stored) return stored;
  }
  return "America/New_York";
}

export function formatCurrency(
  cents: number,
  currency?: string,
  options?: { trimZeroDecimals?: boolean },
): string {
  return formatMoney(cents, currency || getActiveCurrency(), options);
}

export function formatCurrencyCompact(cents: number, currency?: string): string {
  return formatMoneyCompact(cents, currency || getActiveCurrency());
}

export function formatDate(date: string | Date, timeZone?: string): string {
  const tz = timeZone || getActiveTimezone();
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: tz,
  }).format(new Date(date));
}
