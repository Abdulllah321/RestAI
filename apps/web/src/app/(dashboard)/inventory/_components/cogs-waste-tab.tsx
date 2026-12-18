"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import {
  FileSpreadsheet,
  Flame,
  RefreshCw,
  Trash2,
  TrendingDown,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency } from "@/lib/utils";

interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  current_stock: string;
  cost_per_unit: number;
}

interface WasteSummary {
  days: number;
  consumptionCents: number;
  wasteCents: number;
  totalCostCents: number;
  wastePct: number;
  topWasted: Array<{ itemName: string; unit: string; qty: number; costCents: number }>;
  recentWaste: Array<{
    id: string;
    itemName: string;
    unit: string;
    qty: number;
    costCents: number;
    reason: string;
    notes: string | null;
    createdAt: string;
  }>;
}

const WASTE_REASONS = [
  "Spoiled",
  "Expired",
  "Dropped / Spilled",
  "Kitchen Error",
  "Over-prepped",
  "Quality Rejected",
  "Staff Meal",
  "Other",
];

export function CogsWasteTab({ items }: { items: InventoryItem[] }) {
  const qc = useQueryClient();
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState<WasteSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Quick waste form
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("Spoiled");
  const [notes, setNotes] = useState("");
  const [logging, setLogging] = useState(false);

  // Day-end COGS voucher
  const [voucherDate, setVoucherDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [generating, setGenerating] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<WasteSummary>(`/api/inventory/waste-summary?days=${days}`);
      setSummary(data);
    } catch (err: any) {
      toast.error(err?.message || "Could not load wastage summary");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const selectedItem = items.find((i) => i.id === itemId);
  const estLossCents = selectedItem ? Math.round((parseFloat(qty) || 0) * (selectedItem.cost_per_unit || 0)) : 0;

  const handleLogWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = parseFloat(qty);
    if (!itemId || !q || q <= 0) {
      toast.error("Select an item and enter a valid quantity");
      return;
    }
    setLogging(true);
    try {
      const res = await apiFetch<{ estimatedLossCents: number }>("/api/inventory/waste", {
        method: "POST",
        body: JSON.stringify({
          itemId,
          quantity: q,
          reason,
          notes: notes.trim() || null,
        }),
      });
      toast.success(
        `Logged wastage for ${selectedItem?.name} (${q} ${selectedItem?.unit}) — Est. loss ${formatCurrency(res.estimatedLossCents)}`,
      );
      setQty("");
      setNotes("");
      await Promise.all([loadSummary(), qc.invalidateQueries({ queryKey: ["inventory"] })]);
    } catch (err: any) {
      toast.error(err?.message || "Could not log wastage");
    } finally {
      setLogging(false);
    }
  };

  const handleGenerateVoucher = async () => {
    setGenerating(true);
    try {
      const res = await apiFetch<{
        created: boolean;
        voucherNumber?: string;
        totalCents?: number;
        reason?: string;
      }>("/api/inventory/cogs-voucher", {
        method: "POST",
        body: JSON.stringify({ date: voucherDate }),
      });
      if (res.created) {
        toast.success(
          `Generated COGS & Wastage JV ${res.voucherNumber} for ${formatCurrency(res.totalCents || 0)} (Pending Approval in Finance).`,
        );
      } else {
        toast.info(res.reason || "No new voucher generated.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not generate COGS voucher");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6 pt-2">
      {/* KPI Strip */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Recipe Consumption ({days}d)</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">
            {formatCurrency(summary?.consumptionCents || 0)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Wastage &amp; Spoilage ({days}d)</span>
            <Flame className="h-4 w-4 text-red-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-400 mt-1">
            {formatCurrency(summary?.wasteCents || 0)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Total Stock Cost ({days}d)</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">
            {formatCurrency(summary?.totalCostCents || 0)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Waste % of Stock Used</span>
            <TrendingDown className="h-4 w-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1">
            {(summary?.wastePct || 0).toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Day-End COGS Voucher Generator */}
      <div className="rounded-xl border border-emerald-500/30 bg-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
            Day-End Auto COGS &amp; Wastage Voucher
          </h2>
          <p className="text-xs text-muted-foreground">
            Totals all recipe consumption &amp; kitchen wastage for the selected date and creates a balanced{" "}
            <strong>Journal Voucher (JV)</strong> (<code>Dr COGS + Wastage / Cr Inventory</code>) as{" "}
            <em>Pending Approval</em> in Finance so your P&amp;L shows true net profit.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={voucherDate}
            onChange={(e) => setVoucherDate(e.target.value)}
            className="rounded-lg border bg-background px-3 py-2 text-xs font-mono"
          />
          <Button onClick={handleGenerateVoucher} disabled={generating} className="bg-emerald-600 hover:bg-emerald-500 text-white">
            {generating ? "Generating..." : "Generate COGS JV"}
          </Button>
          <Link href="/finance/vouchers" className="text-xs text-emerald-500 hover:underline ml-1">
            View Vouchers →
          </Link>
        </div>
      </div>

      {/* Log Wastage Form + Top Wasted + History */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <form onSubmit={handleLogWaste} className="lg:col-span-4 rounded-xl border bg-card p-5 space-y-3">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-red-400" />
            Log Wastage / Spoilage
          </h2>
          <div>
            <label className="text-xs text-muted-foreground">Inventory Item</label>
            <select
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
              required
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            >
              <option value="">Select ingredient...</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} ({parseFloat(it.current_stock)} {it.unit} left · {formatCurrency(it.cost_per_unit)}/{it.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground">
                Quantity {selectedItem ? `(${selectedItem.unit})` : ""}
              </label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="0.5"
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Reason</label>
              <select value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                {WASTE_REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Notes (optional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Chiller left open"
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>
          {estLossCents > 0 && (
            <div className="rounded-lg border border-red-500/25 bg-red-500/5 px-3 py-2 text-xs text-red-400">
              Estimated Loss: <strong className="font-mono">{formatCurrency(estLossCents)}</strong>
            </div>
          )}
          <Button type="submit" variant="destructive" className="w-full" disabled={logging}>
            {logging ? "Logging..." : "Deduct Stock & Log Wastage"}
          </Button>
        </form>

        <div className="lg:col-span-8 space-y-5">
          {/* Top Wasted */}
          {summary && summary.topWasted.length > 0 && (
            <div className="rounded-xl border bg-card p-5 space-y-3">
              <h3 className="font-semibold text-sm">Top Wasted Items ({days}d)</h3>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {summary.topWasted.map((w) => (
                  <div key={w.itemName} className="rounded-lg border bg-background/50 p-3 text-xs">
                    <div className="font-semibold truncate">{w.itemName}</div>
                    <div className="text-muted-foreground mt-0.5">{w.qty.toFixed(2)} {w.unit}</div>
                    <div className="font-mono font-bold text-red-400 mt-1">{formatCurrency(w.costCents)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Wastage Log */}
          <div className="rounded-xl border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-sm">Recent Wastage Log</h3>
              <div className="flex items-center gap-2">
                <select
                  value={days}
                  onChange={(e) => setDays(parseInt(e.target.value, 10))}
                  className="rounded-lg border bg-background px-2.5 py-1 text-xs"
                >
                  <option value={7}>Last 7 days</option>
                  <option value={30}>Last 30 days</option>
                  <option value={90}>Last 90 days</option>
                </select>
                <Button size="sm" variant="outline" onClick={loadSummary} disabled={loading}>
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </Button>
              </div>
            </div>
            {!summary || summary.recentWaste.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                No wastage logged in the last {days} days.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="pb-2">Date</th>
                      <th className="pb-2">Item</th>
                      <th className="pb-2">Qty</th>
                      <th className="pb-2">Reason</th>
                      <th className="pb-2 text-right">Est. Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {summary.recentWaste.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2">{new Date(r.createdAt).toLocaleString()}</td>
                        <td className="py-2 font-semibold">{r.itemName}</td>
                        <td className="py-2 font-mono">{r.qty} {r.unit}</td>
                        <td className="py-2">
                          <span className="rounded-full bg-red-500/10 text-red-400 px-2 py-0.5 text-[10px] font-medium">
                            {r.reason}
                          </span>
                          {r.notes ? <span className="text-muted-foreground ml-1.5">{r.notes}</span> : null}
                        </td>
                        <td className="py-2 text-right font-mono font-semibold text-red-400">
                          {formatCurrency(r.costCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
