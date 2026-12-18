"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  Layers,
  PauseCircle,
  Percent,
  PlayCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency, getActiveCurrencySymbol } from "@/lib/utils";
import { useCategories, useMenuItems } from "@/hooks/use-menu";

interface PriceRule {
  id: string;
  name: string;
  discountPct: number;
  days: number[];
  startTime: string;
  endTime: string;
  categoryIds: string[];
  itemIds: string[];
  isActive: boolean;
  activeNow?: boolean;
}

const DAYS = [
  { v: 1, l: "Mon" },
  { v: 2, l: "Tue" },
  { v: 3, l: "Wed" },
  { v: 4, l: "Thu" },
  { v: 5, l: "Fri" },
  { v: 6, l: "Sat" },
  { v: 0, l: "Sun" },
];

export default function DealsPage() {
  const sym = getActiveCurrencySymbol();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"combos" | "happy-hour">("combos");

  const { data: catData } = useCategories();
  const { data: itemData } = useMenuItems();
  const categories: Array<{ id: string; name: string }> = Array.isArray(catData) ? catData : [];
  const allItems: Array<{
    id: string;
    name: string;
    price: number;
    category_id: string;
    description?: string | null;
    is_combo?: boolean;
    combo_items?: Array<{ component_item_id: string; quantity: number; name: string }>;
  }> = Array.isArray(itemData) ? itemData : [];

  const singleItems = useMemo(() => allItems.filter((i) => !i.is_combo), [allItems]);
  const combos = useMemo(() => allItems.filter((i) => i.is_combo), [allItems]);

  // Combo form
  const [comboName, setComboName] = useState("");
  const [comboCat, setComboCat] = useState("");
  const [comboPrice, setComboPrice] = useState("");
  const [comboDesc, setComboDesc] = useState("");
  const [components, setComponents] = useState<Array<{ componentItemId: string; quantity: string }>>([
    { componentItemId: "", quantity: "1" },
  ]);
  const [savingCombo, setSavingCombo] = useState(false);

  // Price Rules state
  const [rules, setRules] = useState<PriceRule[]>([]);
  const [timezone, setTimezone] = useState("UTC");
  const [loadingRules, setLoadingRules] = useState(true);
  const [ruleName, setRuleName] = useState("");
  const [rulePct, setRulePct] = useState("15");
  const [ruleDays, setRuleDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ruleStart, setRuleStart] = useState("13:00");
  const [ruleEnd, setRuleEnd] = useState("16:00");
  const [ruleCatId, setRuleCatId] = useState("");
  const [savingRules, setSavingRules] = useState(false);

  const loadRules = useCallback(async () => {
    setLoadingRules(true);
    try {
      const res = await apiFetch<{ timezone: string; rules: PriceRule[] }>("/api/menu/price-rules");
      setRules(res?.rules || []);
      if (res?.timezone) setTimezone(res.timezone);
    } catch (err: any) {
      toast.error(err?.message || "Could not load price rules");
    } finally {
      setLoadingRules(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const regularValueCents = components.reduce((sum, c) => {
    const it = singleItems.find((x) => x.id === c.componentItemId);
    return sum + (it ? it.price * (parseInt(c.quantity, 10) || 0) : 0);
  }, 0);
  const bundlePriceCents = Math.max(0, Math.round((parseFloat(comboPrice) || 0) * 100));
  const savingsCents = Math.max(0, regularValueCents - bundlePriceCents);
  const savingsPct = regularValueCents > 0 ? Math.round((savingsCents / regularValueCents) * 100) : 0;

  const handleCreateCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    const catId = comboCat || categories[0]?.id;
    if (!comboName.trim() || !catId) {
      toast.error("Name and category are required");
      return;
    }
    const valid = components
      .filter((c) => c.componentItemId && (parseInt(c.quantity, 10) || 0) > 0)
      .map((c) => ({ componentItemId: c.componentItemId, quantity: parseInt(c.quantity, 10) }));
    if (valid.length === 0) {
      toast.error("Add at least one dish to the combo");
      return;
    }
    setSavingCombo(true);
    try {
      await apiFetch("/api/menu/combos", {
        method: "POST",
        body: JSON.stringify({
          name: comboName.trim(),
          categoryId: catId,
          priceCents: bundlePriceCents,
          description: comboDesc.trim() || null,
          components: valid,
        }),
      });
      toast.success(`Created combo deal "${comboName.trim()}"!`);
      setComboName("");
      setComboPrice("");
      setComboDesc("");
      setComponents([{ componentItemId: "", quantity: "1" }]);
      await qc.invalidateQueries({ queryKey: ["menu"] });
    } catch (err: any) {
      toast.error(err?.message || "Could not create combo");
    } finally {
      setSavingCombo(false);
    }
  };

  const persistRules = async (next: PriceRule[]) => {
    setSavingRules(true);
    try {
      const payload = next.map(({ activeNow: _drop, ...rest }) => rest);
      const res = await apiFetch<{ timezone: string; rules: PriceRule[] }>("/api/menu/price-rules", {
        method: "PUT",
        body: JSON.stringify({ rules: payload }),
      });
      setRules(res?.rules || next);
      toast.success("Happy hour rules saved");
    } catch (err: any) {
      toast.error(err?.message || "Could not save rules");
    } finally {
      setSavingRules(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    const next: PriceRule[] = [
      ...rules,
      {
        id: crypto.randomUUID(),
        name: ruleName.trim(),
        discountPct: Math.max(1, Math.min(90, parseInt(rulePct, 10) || 10)),
        days: ruleDays,
        startTime: ruleStart,
        endTime: ruleEnd,
        categoryIds: ruleCatId ? [ruleCatId] : [],
        itemIds: [],
        isActive: true,
      },
    ];
    await persistRules(next);
    setRuleName("");
    setRuleCatId("");
  };

  const toggleDay = (d: number) => {
    setRuleDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-emerald-500" />
            Deals, Combo Bundles &amp; Happy Hour
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Build platter/combo bundles with component-level stock tracking and schedule automatic Happy Hour or Lunch discounts.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadRules} disabled={loadingRules}>
          <RefreshCw className={`h-4 w-4 mr-1.5 ${loadingRules ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <div className="inline-flex rounded-lg border bg-muted/40 p-1">
        <button
          type="button"
          onClick={() => setTab("combos")}
          className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition inline-flex items-center gap-1.5 ${
            tab === "combos" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Combo Bundles ({combos.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("happy-hour")}
          className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition inline-flex items-center gap-1.5 ${
            tab === "happy-hour" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Percent className="h-3.5 w-3.5" />
          Happy Hour / Scheduled ({rules.length})
        </button>
      </div>

      {tab === "combos" ? (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <form onSubmit={handleCreateCombo} className="lg:col-span-5 rounded-xl border bg-card p-5 space-y-3">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Plus className="h-4 w-4 text-emerald-500" />
              Create Combo / Deal Bundle
            </h2>
            <div>
              <label className="text-xs text-muted-foreground">Deal Name</label>
              <input value={comboName} onChange={(e) => setComboName(e.target.value)} required placeholder="e.g. Family BBQ Platter" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Category</label>
                <select value={comboCat || categories[0]?.id || ""} onChange={(e) => setComboCat(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Bundle Price ({sym})</label>
                <input type="number" step="0.01" min="0" required value={comboPrice} onChange={(e) => setComboPrice(e.target.value)} placeholder="29.99" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Short Description (optional)</label>
              <input value={comboDesc} onChange={(e) => setComboDesc(e.target.value)} placeholder="Serves 4 · Includes mint raita" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </div>

            <div className="space-y-2 pt-1">
              <label className="text-xs text-muted-foreground font-medium">Included Dishes</label>
              {components.map((comp, idx) => (
                <div key={idx} className="flex gap-2">
                  <select
                    value={comp.componentItemId}
                    onChange={(e) =>
                      setComponents((prev) => prev.map((r, i) => (i === idx ? { ...r, componentItemId: e.target.value } : r)))
                    }
                    className="flex-1 rounded-lg border bg-background px-2.5 py-2 text-xs"
                  >
                    <option value="">Select dish...</option>
                    {singleItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({formatCurrency(it.price)})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={comp.quantity}
                    onChange={(e) =>
                      setComponents((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                    }
                    className="w-16 rounded-lg border bg-background px-2 py-2 text-xs font-mono text-center"
                  />
                  <button
                    type="button"
                    disabled={components.length === 1}
                    onClick={() => setComponents((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-muted-foreground hover:text-destructive disabled:opacity-30 px-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setComponents((prev) => [...prev, { componentItemId: "", quantity: "1" }])}
              >
                <Plus className="h-3 w-3 mr-1" /> Add Dish
              </Button>
            </div>

            {regularValueCents > 0 && (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs flex items-center justify-between">
                <span>Regular value: <span className="font-mono">{formatCurrency(regularValueCents)}</span></span>
                <span className="font-semibold text-emerald-400">
                  {savingsCents > 0 ? `Saves ${formatCurrency(savingsCents)} (${savingsPct}%)` : "No discount"}
                </span>
              </div>
            )}

            <Button type="submit" className="w-full" disabled={savingCombo}>
              {savingCombo ? "Creating..." : "Create Combo Bundle"}
            </Button>
          </form>

          <div className="lg:col-span-7 grid gap-3 sm:grid-cols-2">
            {combos.length === 0 ? (
              <p className="sm:col-span-2 py-10 text-center text-sm text-muted-foreground border border-dashed rounded-xl">
                No combo bundles yet. Create a deal platter on the left!
              </p>
            ) : (
              combos.map((c) => {
                const reg = (c.combo_items || []).reduce((s, ci) => {
                  const found = singleItems.find((x) => x.id === ci.component_item_id);
                  return s + (found ? found.price * ci.quantity : 0);
                }, 0);
                const save = Math.max(0, reg - c.price);
                return (
                  <div key={c.id} className="rounded-xl border bg-card p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm">{c.name}</div>
                        {c.description && <div className="text-xs text-muted-foreground">{c.description}</div>}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-sm text-emerald-400">{formatCurrency(c.price)}</div>
                        {save > 0 && (
                          <div className="text-[10px] text-amber-400">Save {formatCurrency(save)}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t">
                      {(c.combo_items || []).map((ci) => (
                        <span key={ci.component_item_id} className="rounded-md border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground">
                          {ci.quantity}× {ci.name}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <form onSubmit={handleAddRule} className="lg:col-span-5 rounded-xl border bg-card p-5 space-y-3">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-400" />
              Add Scheduled Price Rule
            </h2>
            <p className="text-xs text-muted-foreground">
              Automatically applies on the Customer App menu during the scheduled window ({timezone}).
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-xs text-muted-foreground">Rule Name</label>
                <input value={ruleName} onChange={(e) => setRuleName(e.target.value)} required placeholder="e.g. Lunch Deal" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Discount %</label>
                <input type="number" min="1" max="90" required value={rulePct} onChange={(e) => setRulePct(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Days Active</label>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {DAYS.map((d) => {
                  const on = ruleDays.includes(d.v);
                  return (
                    <button
                      key={d.v}
                      type="button"
                      onClick={() => toggleDay(d.v)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                        on ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400" : "bg-background text-muted-foreground"
                      }`}
                    >
                      {d.l}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Start Time</label>
                <input type="time" value={ruleStart} onChange={(e) => setRuleStart(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">End Time</label>
                <input type="time" value={ruleEnd} onChange={(e) => setRuleEnd(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Apply To Category</label>
              <select value={ruleCatId} onChange={(e) => setRuleCatId(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                <option value="">Entire Menu (All Categories)</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <Button type="submit" className="w-full" disabled={savingRules}>
              {savingRules ? "Saving..." : "Save Price Rule"}
            </Button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {rules.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground border border-dashed rounded-xl">
                No scheduled Happy Hour or Lunch Deal rules yet.
              </p>
            ) : (
              rules.map((r) => (
                <div key={r.id} className="rounded-xl border bg-card p-4 flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{r.name}</span>
                      <span className="rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 text-xs font-mono font-semibold">
                        -{r.discountPct}%
                      </span>
                      {r.activeNow ? (
                        <span className="rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30 px-2 py-0.5 text-[10px] font-semibold uppercase">
                          Active Now
                        </span>
                      ) : !r.isActive ? (
                        <span className="rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] uppercase">
                          Paused
                        </span>
                      ) : (
                        <span className="rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] uppercase">
                          Scheduled
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {r.startTime} – {r.endTime} ·{" "}
                      {r.days.length === 0 || r.days.length === 7
                        ? "Every day"
                        : DAYS.filter((d) => r.days.includes(d.v)).map((d) => d.l).join(", ")}
                      {r.categoryIds.length > 0
                        ? ` · ${r.categoryIds.map((id) => categories.find((c) => c.id === id)?.name || "Category").join(", ")}`
                        : " · All Categories"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={savingRules}
                      onClick={() => persistRules(rules.map((x) => (x.id === r.id ? { ...x, isActive: !x.isActive } : x)))}
                      className="p-1.5 rounded hover:bg-muted"
                      title={r.isActive ? "Pause rule" : "Activate rule"}
                    >
                      {r.isActive ? <PauseCircle className="h-4 w-4 text-amber-400" /> : <PlayCircle className="h-4 w-4 text-emerald-400" />}
                    </button>
                    <button
                      type="button"
                      disabled={savingRules}
                      onClick={() => persistRules(rules.filter((x) => x.id !== r.id))}
                      className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      title="Delete rule"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
