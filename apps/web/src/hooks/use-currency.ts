"use client";

import { useCallback, useMemo } from "react";
import { formatMoney, formatMoneyCompact, getCurrencyMeta } from "@restai/config";
import { useAuthStore } from "@/stores/auth-store";

export function useCurrency() {
  const currency = useAuthStore((s) => s.branchCurrency) || "USD";
  const meta = useMemo(() => getCurrencyMeta(currency), [currency]);

  const format = useCallback(
    (cents: number | null | undefined, options?: { trimZeroDecimals?: boolean }) =>
      formatMoney(cents, currency, options),
    [currency],
  );

  const formatCompact = useCallback(
    (cents: number | null | undefined) => formatMoneyCompact(cents, currency),
    [currency],
  );

  return {
    currency: meta.code,
    symbol: meta.symbol,
    name: meta.name,
    meta,
    format,
    formatCompact,
  };
}
