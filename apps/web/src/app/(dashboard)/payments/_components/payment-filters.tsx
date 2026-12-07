"use client";

import { Button } from "@restai/ui/components/button";
import { Label } from "@restai/ui/components/label";
import { DatePicker } from "@restai/ui/components/date-picker";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@restai/ui/components/select";
import { Download } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { SearchInput } from "@/components/search-input";
import { limaTodayRange, limaLastDaysRange, limaCurrentMonthRange } from "@/lib/date";
import type {
  PaymentBucket,
  PaymentListTotals,
  PaymentMethod,
} from "@/hooks/use-payments";

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  yape: "Yape",
  plin: "Plin",
  transfer: "Transfer",
  other: "Other",
};

/**
 * Cubos del listado.
 *
 * Antes solo existía "todos" y los cobros anulados y los pendientes de delivery
 * se contaban como dinero cobrado: la lista y el resumen del mismo día decían
 * cifras distintas y nadie sabía cuál creer.
 */
const BUCKETS: { value: PaymentBucket; label: string }[] = [
  { value: "all", label: "All" },
  { value: "collected", label: "Collected" },
  { value: "voided", label: "Voided" },
  { value: "pending", label: "Pending" },
];

interface PaymentFiltersProps {
  bucket: PaymentBucket;
  onBucketChange: (bucket: PaymentBucket) => void;
  method: PaymentMethod | "all";
  onMethodChange: (method: PaymentMethod | "all") => void;
  startDate: string;
  endDate: string;
  onRangeChange: (range: { start: string; end: string }) => void;
  search: string;
  onSearchChange: (value: string) => void;
  totals?: PaymentListTotals;
  onExport: () => void;
  exportDisabled: boolean;
}

export function PaymentFilters({
  bucket,
  onBucketChange,
  method,
  onMethodChange,
  startDate,
  endDate,
  onRangeChange,
  search,
  onSearchChange,
  totals,
  onExport,
  exportDisabled,
}: PaymentFiltersProps) {
  /** Importe del rango que corresponde a cada cubo, para el subtítulo del botón. */
  const bucketHint = (value: PaymentBucket): string | null => {
    if (!totals) return null;
    if (value === "collected") return `${totals.collectedCount} · ${formatCurrency(totals.collected)}`;
    if (value === "voided") return `${totals.voidedCount} · ${formatCurrency(totals.voided)}`;
    if (value === "pending") return `${totals.pendingCount} · ${formatCurrency(totals.pending)}`;
    return null;
  };

  const rangeIs = (range: { start: string; end: string }) =>
    range.start === startDate && range.end === endDate;

  return (
    <div className="space-y-4 rounded-xl border p-4">
      {/* Cubos */}
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Filter payments by status"
      >
        {BUCKETS.map((b) => {
          const hint = bucketHint(b.value);
          const active = bucket === b.value;
          return (
            <button
              key={b.value}
              type="button"
              aria-pressed={active}
              onClick={() => onBucketChange(b.value)}
              className={cn(
                "h-10 rounded-full border px-4 text-sm transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-muted",
              )}
            >
              {b.label}
              {hint && (
                <span className={cn("ml-2 text-xs", active ? "opacity-90" : "opacity-70")}>
                  {hint}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Rango de fechas: días civiles de Lima, no del dispositivo. */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <Label htmlFor="payments-start">From</Label>
          <DatePicker
            id="payments-start"
            value={startDate}
            onChange={(value) => onRangeChange({ start: value ?? startDate, end: endDate })}
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="payments-end">To</Label>
          <DatePicker
            id="payments-end"
            value={endDate}
            onChange={(value) => onRangeChange({ start: startDate, end: value ?? endDate })}
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="payments-method">Method</Label>
          <Select
            value={method}
            onValueChange={(value) => onMethodChange(value as PaymentMethod | "all")}
          >
            <SelectTrigger id="payments-method" className="h-10">
              <SelectValue placeholder="All methods" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All methods</SelectItem>
              {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => (
                <SelectItem key={m} value={m}>
                  {METHOD_LABELS[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {/* El campo va DENTRO del label: SearchInput no expone `id`, y así la
            asociación es implícita en vez de un htmlFor que no apunta a nada. */}
        <Label className="block space-y-2">
          <span className="block">Search</span>
          <SearchInput
            value={search}
            onChange={onSearchChange}
            placeholder="Order, reference, or cashier..."
          />
        </Label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={rangeIs(limaTodayRange()) ? "default" : "outline"}
          size="sm"
          className="h-10"
          onClick={() => onRangeChange(limaTodayRange())}
        >
          Today
        </Button>
        <Button
          type="button"
          variant={rangeIs(limaLastDaysRange(7)) ? "default" : "outline"}
          size="sm"
          className="h-10"
          onClick={() => onRangeChange(limaLastDaysRange(7))}
        >
          Last 7 days
        </Button>
        <Button
          type="button"
          variant={rangeIs(limaCurrentMonthRange()) ? "default" : "outline"}
          size="sm"
          className="h-10"
          onClick={() => onRangeChange(limaCurrentMonthRange())}
        >
          This month
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-10"
          onClick={onExport}
          disabled={exportDisabled}
        >
          <Download className="mr-2 h-4 w-4" />
          Export CSV
        </Button>
      </div>
    </div>
  );
}
