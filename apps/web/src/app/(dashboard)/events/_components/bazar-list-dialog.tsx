"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, Printer, ShoppingBasket, X } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency } from "@/lib/utils";

interface BazarIngredient {
  inventoryItemId: string;
  name: string;
  unit: string;
  requiredQty: number;
  currentStock: number;
  shortageQty: number;
  costPerUnitCents: number;
  estimatedCostCents: number;
  shortageCostCents: number;
  dishes: string[];
}

interface BazarPayload {
  event: {
    id: string;
    eventNumber: string;
    title: string;
    eventDate: string;
    guestCount: number;
    venueName: string | null;
  };
  multiplier: number;
  totalEstimatedCostCents: number;
  totalShortageCostCents: number;
  shortageCount: number;
  ingredients: BazarIngredient[];
  unlinkedDishes: Array<{ name: string; quantity: number; unitLabel: string; reason: string }>;
}

export function BazarListDialog({
  eventId,
  open,
  onClose,
}: {
  eventId: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const [multiplier, setMultiplier] = useState("1");
  const [data, setData] = useState<BazarPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const loadList = useCallback(async (mult = multiplier) => {
    if (!eventId) return;
    setLoading(true);
    try {
      const res = await apiFetch<BazarPayload>(
        `/api/events/${eventId}/bazar-list?multiplier=${encodeURIComponent(mult || "1")}`,
      );
      setData(res);
    } catch (err: any) {
      toast.error(err?.message || "Could not generate Bazar List");
    } finally {
      setLoading(false);
    }
  }, [eventId, multiplier]);

  useEffect(() => {
    if (open && eventId) void loadList("1");
  }, [open, eventId]);

  if (!open || !eventId) return null;

  const handlePrint = () => {
    if (!data) return;
    const win = window.open("", "_blank", "width=800,height=900");
    if (!win) return;
    const rows = data.ingredients
      .map(
        (i) =>
          `<tr>
            <td>${i.name}</td>
            <td style="text-align:right">${i.requiredQty} ${i.unit}</td>
            <td style="text-align:right">${i.currentStock} ${i.unit}</td>
            <td style="text-align:right;font-weight:bold;color:${i.shortageQty > 0 ? "#b45309" : "#15803d"}">${i.shortageQty > 0 ? `${i.shortageQty} ${i.unit}` : "OK"}</td>
            <td style="text-align:right">${formatCurrency(i.shortageCostCents)}</td>
          </tr>`,
      )
      .join("");
    win.document.write(`<!DOCTYPE html><html><head><title>Bazar List — ${data.event.eventNumber}</title>
      <style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border-bottom:1px solid #ddd;padding:8px;font-size:13px;text-align:left}</style>
    </head><body>
      <h1>Bazar / Raw Material List — ${data.event.title}</h1>
      <p>${data.event.eventNumber} · ${new Date(data.event.eventDate).toLocaleDateString()} · ${data.event.guestCount} guests${data.event.venueName ? ` · ${data.event.venueName}` : ""} · Scale ×${data.multiplier}</p>
      <table>
        <thead><tr><th>Ingredient</th><th style="text-align:right">Required</th><th style="text-align:right">In Stock</th><th style="text-align:right">To Buy (Shortage)</th><th style="text-align:right">Est. Buy Cost</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="5">No recipe-linked ingredients found.</td></tr>`}</tbody>
        <tfoot><tr><th colspan="4">Total Estimated Purchase Cost</th><th style="text-align:right">${formatCurrency(data.totalShortageCostCents)}</th></tr></tfoot>
      </table>
      <script>window.print();</script>
    </body></html>`);
    win.document.close();
  };

  const handleCopyWhatsApp = () => {
    if (!data) return;
    const toBuy = data.ingredients.filter((i) => i.shortageQty > 0);
    const list = (toBuy.length > 0 ? toBuy : data.ingredients).map(
      (i) => `• ${i.name}: *${toBuy.length > 0 ? i.shortageQty : i.requiredQty} ${i.unit}*`,
    );
    const text = [
      `🛒 *Bazar List — ${data.event.title}* (${data.event.guestCount} guests)`,
      `📅 ${new Date(data.event.eventDate).toLocaleDateString()}`,
      "",
      ...(list.length ? list : ["All ingredients are in stock!"]),
      "",
      `Est. Purchase Cost: *${formatCurrency(data.totalShortageCostCents)}*`,
    ].join("\n");
    navigator.clipboard.writeText(text);
    toast.success("Bazar list copied for WhatsApp!");
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border bg-card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <ShoppingBasket className="h-4 w-4 text-emerald-500" />
              Auto Purchase / Bazar List (Raw Material Indenting)
            </h2>
            {data && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {data.event.title} ({data.event.eventNumber}) · {data.event.guestCount} guests
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Scale control + KPIs */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3.5">
            <div className="flex items-center gap-2 text-xs">
              <label className="text-muted-foreground font-medium">Servings / Tray Multiplier:</label>
              <input
                type="number"
                step="1"
                min="0.1"
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
                className="w-20 rounded-lg border bg-background px-2 py-1 font-mono text-xs"
              />
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => loadList(multiplier)} disabled={loading}>
                Recalculate
              </Button>
            </div>
            {data && (
              <div className="flex items-center gap-4 text-xs font-mono">
                <span>
                  Shortages: <strong className={data.shortageCount > 0 ? "text-amber-400" : "text-emerald-400"}>{data.shortageCount}</strong>
                </span>
                <span>
                  Est. Buy Cost: <strong className="text-emerald-400">{formatCurrency(data.totalShortageCostCents)}</strong>
                </span>
              </div>
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">Calculating recipe quantities...</div>
          ) : !data || data.ingredients.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground border border-dashed rounded-xl space-y-2">
              <p>No recipe-linked ingredients calculated for this event yet.</p>
              <p className="text-xs">
                Make sure dishes on this event are linked to menu items and have recipes configured in{" "}
                <Link href="/inventory" className="text-emerald-500 hover:underline">
                  Inventory → Recipes
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="pb-2">Ingredient</th>
                    <th className="pb-2 text-right">Required</th>
                    <th className="pb-2 text-right">In Stock</th>
                    <th className="pb-2 text-right">To Buy (Shortage)</th>
                    <th className="pb-2 text-right">Est. Buy Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.ingredients.map((i) => (
                    <tr key={i.inventoryItemId}>
                      <td className="py-2.5">
                        <div className="font-semibold">{i.name}</div>
                        <div className="text-[10px] text-muted-foreground">{i.dishes.join(", ")}</div>
                      </td>
                      <td className="py-2.5 text-right font-mono">{i.requiredQty} {i.unit}</td>
                      <td className="py-2.5 text-right font-mono text-muted-foreground">{i.currentStock} {i.unit}</td>
                      <td className="py-2.5 text-right font-mono font-bold">
                        {i.shortageQty > 0 ? (
                          <span className="text-amber-400">{i.shortageQty} {i.unit}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="h-3 w-3" /> In stock
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right font-mono">{formatCurrency(i.shortageCostCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.unlinkedDishes.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs space-y-1">
              <div className="font-semibold text-amber-400 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                {data.unlinkedDishes.length} dish{data.unlinkedDishes.length === 1 ? "" : "es"} excluded (no recipe):
              </div>
              {data.unlinkedDishes.map((d, idx) => (
                <div key={idx} className="text-muted-foreground">
                  • {d.quantity} {d.unitLabel} {d.name} — <em>{d.reason}</em>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t bg-muted/10">
          <Link href="/procurement" className="text-xs text-emerald-500 hover:underline">
            Open Purchases &amp; POs →
          </Link>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={handleCopyWhatsApp} disabled={!data}>
              <Copy className="h-3.5 w-3.5 mr-1.5" />
              Copy for WhatsApp
            </Button>
            <Button size="sm" onClick={handlePrint} disabled={!data}>
              <Printer className="h-3.5 w-3.5 mr-1.5" />
              Print Bazar List
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
