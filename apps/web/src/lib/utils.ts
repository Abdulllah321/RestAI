import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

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

export function getActiveTimezone(): string {
  if (typeof window !== "undefined") {
    const stored = localStorage.getItem("branch_timezone");
    if (stored) return stored;
  }
  return "America/New_York";
}

function localeForCurrency(currency: string): string {
  if (currency === "PEN") return "es-PE";
  if (currency === "EUR") return "en-IE";
  return "en-US";
}

export function formatCurrency(cents: number, currency?: string): string {
  const activeCurrency = currency || getActiveCurrency();
  const amount = (cents ?? 0) / 100;
  try {
    return new Intl.NumberFormat(localeForCurrency(activeCurrency), {
      style: "currency",
      currency: activeCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${activeCurrency} ${amount.toFixed(2)}`;
  }
}

export function formatDate(date: string | Date, timeZone?: string): string {
  const tz = timeZone || getActiveTimezone();
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: tz,
  }).format(new Date(date));
}
