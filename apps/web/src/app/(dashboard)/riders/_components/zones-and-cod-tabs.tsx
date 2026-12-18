"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Banknote,
  CheckCircle2,
  Clock,
  DollarSign,
  FlaskConical,
  Layers,
  MapPin,
  Navigation,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import {
  calculateZoneQuote,
  extractRangeRules,
  matchDeliveryZone,
  parseRangeRule,
} from "@restai/config";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency, getActiveCurrencySymbol } from "@/lib/utils";

interface Zone {
  id: string;
  name: string;
  keywords: string;
  fee_cents: number;
  free_delivery_min_cents: number | null;
  estimated_extra_min: number;
  max_distance_km?: number | null;
  sort_order: number;
  is_active: boolean;
}

interface CodRider {
  riderId: string;
  name: string;
  phone: string;
  unsettledCount: number;
  unsettledCodCents: number;
}

interface CodSettlement {
  id: string;
  rider_name: string;
  delivery_count: number;
  total_cod_cents: number;
  voucher_number: string | null;
  settled_at: string;
  notes: string | null;
}

const STARTER_TEMPLATES = [
  {
    label: "Zone A · Nearby",
    name: "Johar Block 1–10",
    keywords: "johar 1-10, block 1-10",
    feeCents: 150,
    freeDeliveryMinCents: 2000,
    estimatedExtraMin: 0,
    sortOrder: 0,
    hint: "Close blocks · $1.50 · Free over $20",
  },
  {
    label: "Zone B · Standard",
    name: "Johar Block 11–20",
    keywords: "johar 11-20, block 11-20",
    feeCents: 250,
    freeDeliveryMinCents: 3000,
    estimatedExtraMin: 10,
    sortOrder: 1,
    hint: "Mid-range blocks · $2.50 · +10 min",
  },
  {
    label: "Zone C · Extended",
    name: "Gulshan Block 1–13",
    keywords: "gulshan 1-13, gulshan e iqbal",
    feeCents: 400,
    freeDeliveryMinCents: 4500,
    estimatedExtraMin: 20,
    sortOrder: 2,
    hint: "Farther areas · $4.00 · +20 min",
  },
] as const;

function splitKeywords(csv: string): string[] {
  return (csv || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function tierAccent(feeCents: number, isActive: boolean): { bar: string; badge: string } {
  if (!isActive) {
    return {
      bar: "bg-muted-foreground/30",
      badge: "bg-muted text-muted-foreground border-border",
    };
  }
  if (feeCents <= 200) {
    return {
      bar: "bg-emerald-500",
      badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    };
  }
  if (feeCents <= 350) {
    return {
      bar: "bg-sky-500",
      badge: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    };
  }
  return {
    bar: "bg-amber-500",
    badge: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  };
}

export function DeliveryZonesTab() {
  const sym = getActiveCurrencySymbol();
  const [zones, setZones] = useState<Zone[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form state (supports Create + Edit)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [chips, setChips] = useState<string[]>([]);
  const [chipDraft, setChipDraft] = useState("");
  const [fee, setFee] = useState("2.00");
  const [freeMin, setFreeMin] = useState("25.00");
  const [extraMin, setExtraMin] = useState("0");
  const [maxDistanceKm, setMaxDistanceKm] = useState("");
  const [isActive, setIsActive] = useState(true);

  // Branch GPS Origin Pin for OpenStreetMap & Haversine distance matching
  const [branchLat, setBranchLat] = useState<string>("");
  const [branchLng, setBranchLng] = useState<string>("");
  const [savingLoc, setSavingLoc] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [testCoords, setTestCoords] = useState("");

  // List filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Live Address & Fee Tester
  const [testAddress, setTestAddress] = useState("");
  const [testSubtotal, setTestSubtotal] = useState("18.00");

  const loadZones = useCallback(async () => {
    try {
      const [data, loc] = await Promise.all([
        apiFetch<Zone[]>("/api/delivery/zones"),
        apiFetch<{ lat: number | null; lng: number | null }>("/api/delivery/branch-location").catch(() => null),
      ]);
      setZones(Array.isArray(data) ? data : []);
      if (loc && typeof loc.lat === "number" && typeof loc.lng === "number") {
        setBranchLat(String(loc.lat));
        setBranchLng(String(loc.lng));
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load delivery zones");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadZones();
  }, [loadZones]);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setChips([]);
    setChipDraft("");
    setFee("2.00");
    setFreeMin("25.00");
    setExtraMin("0");
    setMaxDistanceKm("");
    setIsActive(true);
  };

  const commitChipDraft = (raw = chipDraft) => {
    const incoming = raw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    if (incoming.length === 0) {
      setChipDraft("");
      return;
    }
    setChips((prev) => {
      const seen = new Set(prev.map((c) => c.toLowerCase()));
      const next = [...prev];
      for (const item of incoming) {
        if (!seen.has(item.toLowerCase())) {
          seen.add(item.toLowerCase());
          next.push(item);
        }
      }
      return next;
    });
    setChipDraft("");
  };

  const removeChip = (idx: number) => {
    setChips((prev) => prev.filter((_, i) => i !== idx));
  };

  const startEdit = (z: Zone) => {
    setEditingId(z.id);
    setName(z.name);
    setChips(splitKeywords(z.keywords));
    setChipDraft("");
    setFee((z.fee_cents / 100).toFixed(2));
    setFreeMin(z.free_delivery_min_cents ? (z.free_delivery_min_cents / 100).toFixed(2) : "");
    setExtraMin(String(Math.max(0, Math.round(z.estimated_extra_min || 0))));
    setMaxDistanceKm(typeof z.max_distance_km === "number" ? String(z.max_distance_km) : "");
    setIsActive(z.is_active !== false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Zone name is required");
      return;
    }

    // Merge any uncommitted chip draft so user never loses what they typed
    const pendingChips = chipDraft
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const merged = [...chips];
    const seen = new Set(merged.map((c) => c.toLowerCase()));
    for (const p of pendingChips) {
      if (!seen.has(p.toLowerCase())) {
        seen.add(p.toLowerCase());
        merged.push(p);
      }
    }

    const payload = {
      name: name.trim(),
      keywords: merged.join(", "),
      feeCents: Math.max(0, Math.round((parseFloat(fee) || 0) * 100)),
      freeDeliveryMinCents:
        freeMin.trim() !== "" && parseFloat(freeMin) > 0
          ? Math.round(parseFloat(freeMin) * 100)
          : null,
      estimatedExtraMin: Math.max(0, Math.min(180, parseInt(extraMin, 10) || 0)),
      maxDistanceKm:
        maxDistanceKm.trim() !== "" && parseFloat(maxDistanceKm) > 0
          ? parseFloat(maxDistanceKm)
          : null,
      isActive,
    };

    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/delivery/zones/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        toast.success(`Updated zone "${payload.name}"`);
      } else {
        await apiFetch("/api/delivery/zones", {
          method: "POST",
          body: JSON.stringify({ ...payload, sortOrder: zones.length }),
        });
        toast.success(`Added delivery zone "${payload.name}"`);
      }
      resetForm();
      await loadZones();
    } catch (err: any) {
      toast.error(err?.message || "Could not save zone");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (z: Zone) => {
    setBusyId(z.id);
    try {
      await apiFetch(`/api/delivery/zones/${z.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !z.is_active }),
      });
      toast.success(z.is_active ? `Paused "${z.name}"` : `Activated "${z.name}"`);
      await loadZones();
    } catch (err: any) {
      toast.error(err?.message || "Could not update zone status");
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= zones.length) return;
    const a = zones[index];
    const b = zones[targetIdx];
    setBusyId(a.id);
    try {
      await Promise.all([
        apiFetch(`/api/delivery/zones/${a.id}`, {
          method: "PATCH",
          body: JSON.stringify({ sortOrder: targetIdx }),
        }),
        apiFetch(`/api/delivery/zones/${b.id}`, {
          method: "PATCH",
          body: JSON.stringify({ sortOrder: index }),
        }),
      ]);
      await loadZones();
    } catch (err: any) {
      toast.error(err?.message || "Could not reorder zones");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (z: Zone) => {
    if (!confirm(`Delete zone "${z.name}"?`)) return;
    setBusyId(z.id);
    try {
      await apiFetch(`/api/delivery/zones/${z.id}`, { method: "DELETE" });
      if (editingId === z.id) resetForm();
      toast.success(`Deleted "${z.name}"`);
      await loadZones();
    } catch (err: any) {
      toast.error(err?.message || "Could not delete zone");
    } finally {
      setBusyId(null);
    }
  };

  const handleAddTemplate = async (tpl: (typeof STARTER_TEMPLATES)[number]) => {
    setSeeding(true);
    try {
      await apiFetch("/api/delivery/zones", {
        method: "POST",
        body: JSON.stringify({
          name: tpl.name,
          keywords: tpl.keywords,
          feeCents: tpl.feeCents,
          freeDeliveryMinCents: tpl.freeDeliveryMinCents,
          estimatedExtraMin: tpl.estimatedExtraMin,
          sortOrder: zones.length,
          isActive: true,
        }),
      });
      toast.success(`Added starter zone "${tpl.name}"`);
      await loadZones();
    } catch (err: any) {
      toast.error(err?.message || "Could not add template");
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedAllTemplates = async () => {
    setSeeding(true);
    try {
      for (let i = 0; i < STARTER_TEMPLATES.length; i++) {
        const tpl = STARTER_TEMPLATES[i];
        await apiFetch("/api/delivery/zones", {
          method: "POST",
          body: JSON.stringify({
            name: tpl.name,
            keywords: tpl.keywords,
            feeCents: tpl.feeCents,
            freeDeliveryMinCents: tpl.freeDeliveryMinCents,
            estimatedExtraMin: tpl.estimatedExtraMin,
            sortOrder: i,
            isActive: true,
          }),
        });
      }
      toast.success("Added 3 starter delivery zones");
      setTestAddress("B56, Gulistan-e-Johar Block 9, Petal Residency");
      await loadZones();
    } catch (err: any) {
      toast.error(err?.message || "Could not add starter zones");
    } finally {
      setSeeding(false);
    }
  };

  // Live range preview for the form
  const formKeywordsCsv = useMemo(
    () => [...chips, ...(chipDraft.trim() ? [chipDraft.trim()] : [])].join(", "),
    [chips, chipDraft],
  );
  const detectedRanges = useMemo(
    () => extractRangeRules(name, formKeywordsCsv),
    [name, formKeywordsCsv],
  );

  // KPI stats
  const stats = useMemo(() => {
    const active = zones.filter((z) => z.is_active !== false);
    const avgFeeCents =
      active.length > 0
        ? Math.round(active.reduce((s, z) => s + z.fee_cents, 0) / active.length)
        : null;
    const freeMins = active
      .map((z) => z.free_delivery_min_cents)
      .filter((v): v is number => typeof v === "number" && v > 0);
    const lowestFreeCents = freeMins.length > 0 ? Math.min(...freeMins) : null;
    const totalRules = zones.reduce((sum, z) => {
      const kws = splitKeywords(z.keywords);
      const ranges = extractRangeRules(z.name, z.keywords);
      const expanded = ranges.reduce((rSum, r) => rSum + r.count, 0);
      return sum + Math.max(kws.length, 1) + expanded;
    }, 0);
    return { activeCount: active.length, avgFeeCents, lowestFreeCents, totalRules };
  }, [zones]);

  // Filtered zone list
  const filteredZones = useMemo(() => {
    const q = search.trim().toLowerCase();
    return zones.filter((z) => {
      if (statusFilter === "active" && z.is_active === false) return false;
      if (statusFilter === "paused" && z.is_active !== false) return false;
      if (!q) return true;
      return z.name.toLowerCase().includes(q) || (z.keywords || "").toLowerCase().includes(q);
    });
  }, [zones, search, statusFilter]);

  // Live simulator calculation (address + optional GPS lat,lng)
  const simResult = useMemo(() => {
    const parsedCoords = testCoords
      .split(",")
      .map((s) => parseFloat(s.trim()))
      .filter((n) => Number.isFinite(n));
    const cLat = parsedCoords.length === 2 ? parsedCoords[0] : null;
    const cLng = parsedCoords.length === 2 ? parsedCoords[1] : null;
    if ((!testAddress.trim() && cLat === null) || zones.length === 0) return null;
    const subtotalCents = Math.max(0, Math.round((parseFloat(testSubtotal) || 0) * 100));
    const bLat = parseFloat(branchLat);
    const bLng = parseFloat(branchLng);
    const match = matchDeliveryZone(zones, {
      address: testAddress,
      customerLat: cLat,
      customerLng: cLng,
      branchLat: Number.isFinite(bLat) ? bLat : null,
      branchLng: Number.isFinite(bLng) ? bLng : null,
    });
    const quote = calculateZoneQuote(match?.zone ?? null, subtotalCents);
    return { match, quote, subtotalCents };
  }, [testAddress, testCoords, testSubtotal, branchLat, branchLng, zones]);

  const handleSaveBranchLoc = async (latVal = parseFloat(branchLat), lngVal = parseFloat(branchLng)) => {
    if (!Number.isFinite(latVal) || !Number.isFinite(lngVal)) {
      toast.error("Enter valid latitude and longitude");
      return;
    }
    setSavingLoc(true);
    try {
      await apiFetch("/api/delivery/branch-location", {
        method: "PUT",
        body: JSON.stringify({ lat: latVal, lng: lngVal }),
      });
      setBranchLat(String(latVal));
      setBranchLng(String(lngVal));
      toast.success("Branch GPS origin pin saved");
    } catch (err: any) {
      toast.error(err?.message || "Could not save branch location");
    } finally {
      setSavingLoc(false);
    }
  };

  const previewFeeNum = Math.max(0, parseFloat(fee) || 0);
  const previewFreeNum = freeMin.trim() !== "" ? Math.max(0, parseFloat(freeMin) || 0) : 0;
  const previewEtaNum = Math.max(0, parseInt(extraMin, 10) || 0);

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Active Zones</span>
            <MapPin className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums">
            {stats.activeCount}
            <span className="text-sm font-normal text-muted-foreground ml-1">/ {zones.length}</span>
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Match Coverage</span>
            <Layers className="h-3.5 w-3.5 text-sky-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums">
            {stats.totalRules}
            <span className="text-xs font-normal text-muted-foreground ml-1.5">rules &amp; blocks</span>
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Avg Delivery Fee</span>
            <DollarSign className="h-3.5 w-3.5 text-amber-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">
            {stats.avgFeeCents !== null ? formatCurrency(stats.avgFeeCents) : "—"}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Free Delivery From</span>
            <Truck className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-500">
            {stats.lowestFreeCents !== null ? formatCurrency(stats.lowestFreeCents) : "—"}
          </div>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: Create / Edit Zone Builder */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 xl:col-span-4 rounded-xl border bg-card p-5 space-y-4 lg:sticky lg:top-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-base flex items-center gap-2">
              {editingId ? (
                <>
                  <Pencil className="h-4 w-4 text-amber-500" />
                  Edit Delivery Zone
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4 text-emerald-500" />
                  Add Delivery Zone
                </>
              )}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
            )}
          </div>

          <p className="text-xs text-muted-foreground leading-relaxed">
            Auto-matches addresses on the Customer App &amp; WhatsApp AI Waiter. Supports ranges like{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground">Johar 1-10</code> or{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground">DHA Phase 1-8</code>.
          </p>

          <div>
            <label className="text-xs font-medium text-muted-foreground">Zone Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Johar Block 1–10"
              required
              className="mt-1.5 w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          {/* Interactive Keyword / Range Chip Input */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                <Tag className="h-3 w-3" />
                Auto-Match Keywords &amp; Ranges
              </label>
              <span className="text-[11px] text-muted-foreground">Press Enter or comma</span>
            </div>

            <div className="mt-1.5 min-h-[44px] rounded-lg border bg-background px-2.5 py-2 flex flex-wrap items-center gap-1.5 focus-within:ring-2 focus-within:ring-emerald-500/40">
              {chips.map((chip, idx) => {
                const range = parseRangeRule(chip);
                return (
                  <span
                    key={`${chip}-${idx}`}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${
                      range
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                        : "bg-muted border-border text-foreground"
                    }`}
                  >
                    {range && <Sparkles className="h-2.5 w-2.5" />}
                    <span>{chip}</span>
                    {range && (
                      <span className="text-[10px] opacity-75">({range.count})</span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeChip(idx)}
                      className="ml-0.5 rounded hover:bg-background/60 p-0.5"
                      aria-label={`Remove ${chip}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                );
              })}
              <input
                value={chipDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.includes(",")) {
                    commitChipDraft(val);
                  } else {
                    setChipDraft(val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitChipDraft();
                  } else if (e.key === "Backspace" && chipDraft === "" && chips.length > 0) {
                    removeChip(chips.length - 1);
                  }
                }}
                onBlur={() => {
                  if (chipDraft.trim()) commitChipDraft();
                }}
                placeholder={chips.length === 0 ? "e.g. johar 1-10, block 9..." : "Add another..."}
                className="flex-1 min-w-[120px] bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
              />
            </div>

            {/* Live Range Auto-Expansion Preview */}
            {detectedRanges.length > 0 && (
              <div className="mt-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-400 space-y-1">
                <div className="font-medium flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  Smart range detected ({detectedRanges.reduce((s, r) => s + r.count, 0)} targets)
                </div>
                {detectedRanges.map((r, i) => (
                  <div key={i} className="text-emerald-300/85">
                    • Matches <strong>{r.area || r.unit}</strong>{" "}
                    {r.unit ? `${r.unit} ` : "block/unit "}
                    <strong>
                      {r.start} to {r.end}
                    </strong>{" "}
                    (exact number — won&apos;t confuse {r.start} with {r.start * 10} or house numbers)
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fee / Free Over / Extra ETA */}
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Fee</label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
                  {sym}
                </span>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  className="w-full rounded-lg border bg-background pl-8 pr-2 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Free Over</label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
                  {sym}
                </span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={freeMin}
                  onChange={(e) => setFreeMin(e.target.value)}
                  placeholder="Off"
                  className="w-full rounded-lg border bg-background pl-8 pr-2 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Extra ETA</label>
              <div className="relative mt-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  value={extraMin}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "");
                    const cleaned = digits.replace(/^0+(?=\d)/, "");
                    setExtraMin(cleaned === "" ? "0" : String(Math.min(180, parseInt(cleaned, 10))));
                  }}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded-lg border bg-background pl-2.5 pr-9 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                  min
                </span>
              </div>
            </div>
          </div>

          {/* Optional GPS Max Radius (km) */}
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              Max GPS Radius (km) — Optional
            </label>
            <div className="relative mt-1.5">
              <input
                type="number"
                step="0.5"
                min="0.1"
                max="200"
                value={maxDistanceKm}
                onChange={(e) => setMaxDistanceKm(e.target.value)}
                placeholder="e.g. 3.0 (auto-matches customer GPS pin)"
                className="w-full rounded-lg border bg-background pl-3 pr-10 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                km
              </span>
            </div>
          </div>

          {/* Active toggle */}
          <label className="flex items-center justify-between rounded-lg border bg-background/50 px-3 py-2 cursor-pointer">
            <span className="text-xs font-medium">
              {isActive ? "Active on Checkout & WhatsApp" : "Paused (hidden from customers)"}
            </span>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          {/* Customer checkout preview */}
          <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-2.5 text-xs">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
              Customer Checkout Preview
            </div>
            <div className="flex items-center justify-between font-medium">
              <span className="truncate pr-2">{name.trim() || "Zone Name"}</span>
              <span className="font-mono text-emerald-400 shrink-0">
                {previewFeeNum === 0 ? "FREE" : formatCurrency(Math.round(previewFeeNum * 100))}
                {previewEtaNum > 0 ? ` · +${previewEtaNum}m` : ""}
              </span>
            </div>
            {previewFreeNum > 0 && (
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Free delivery on orders {formatCurrency(Math.round(previewFreeNum * 100))}+
              </div>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={saving}>
            {saving
              ? "Saving..."
              : editingId
                ? "Update Delivery Zone"
                : "Save Delivery Zone"}
          </Button>
        </form>

        {/* Right: Live Address Tester + Zone Cards */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-5">
          {/* Branch GPS Pin & Free OpenStreetMap Preview */}
          <div className="rounded-xl border bg-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-sm flex items-center gap-2">
                  <Navigation className="h-4 w-4 text-emerald-500" />
                  Branch GPS Origin &amp; Radius Map (Free OpenStreetMap)
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Set your restaurant&apos;s pin once to enable automatic Haversine distance-based delivery zones (km).
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-xs h-8"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      toast.error("Geolocation not supported in this browser");
                      return;
                    }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        const la = Math.round(pos.coords.latitude * 100000) / 100000;
                        const ln = Math.round(pos.coords.longitude * 100000) / 100000;
                        void handleSaveBranchLoc(la, ln);
                        setShowMap(true);
                      },
                      () => toast.error("Location permission denied — enter lat/lng manually"),
                    );
                  }}
                >
                  <MapPin className="h-3 w-3 mr-1" /> Use My GPS
                </Button>
                <Button type="button" size="sm" variant="outline" className="text-xs h-8" onClick={() => setShowMap((v) => !v)}>
                  {showMap ? "Hide Map" : "Show Map"}
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="number"
                step="0.00001"
                value={branchLat}
                onChange={(e) => setBranchLat(e.target.value)}
                placeholder="Latitude (e.g. 24.9207)"
                className="rounded-lg border bg-background px-3 py-1.5 text-xs font-mono"
              />
              <input
                type="number"
                step="0.00001"
                value={branchLng}
                onChange={(e) => setBranchLng(e.target.value)}
                placeholder="Longitude (e.g. 67.1344)"
                className="rounded-lg border bg-background px-3 py-1.5 text-xs font-mono"
              />
              <Button type="button" size="sm" disabled={savingLoc} onClick={() => void handleSaveBranchLoc()} className="text-xs h-8">
                {savingLoc ? "Saving..." : "Save Branch Pin"}
              </Button>
            </div>

            {showMap && Number.isFinite(parseFloat(branchLat)) && Number.isFinite(parseFloat(branchLng)) && (
              <div className="space-y-2">
                <div className="overflow-hidden rounded-xl border h-56">
                  <iframe
                    title="Branch Delivery Coverage Map"
                    className="h-full w-full"
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${parseFloat(branchLng) - 0.04},${parseFloat(branchLat) - 0.03},${parseFloat(branchLng) + 0.04},${parseFloat(branchLat) + 0.03}&layer=mapnik&marker=${parseFloat(branchLat)},${parseFloat(branchLng)}`}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {zones
                    .filter((z) => typeof z.max_distance_km === "number" && z.max_distance_km > 0)
                    .sort((a, b) => (a.max_distance_km || 0) - (b.max_distance_km || 0))
                    .map((z) => (
                      <span key={z.id} className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-400">
                        ● {z.name}: ≤ {z.max_distance_km} km ({formatCurrency(z.fee_cents)})
                      </span>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Live Address & Fee Simulator */}
          <div className="rounded-xl border bg-card p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-sm flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-sky-400" />
                  Live Address &amp; Fee Tester
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Paste any customer address to verify which zone matches, why it matched, and the exact delivery fee.
                </p>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-4">
              <div className="sm:col-span-3 relative">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  value={testAddress}
                  onChange={(e) => setTestAddress(e.target.value)}
                  placeholder="e.g. B56, Gulistan-e-Johar Block 9, Petal Residency"
                  className="w-full rounded-lg border bg-background pl-8 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
                  {sym}
                </span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={testSubtotal}
                  onChange={(e) => setTestSubtotal(e.target.value)}
                  placeholder="Subtotal"
                  title="Test order subtotal"
                  className="w-full rounded-lg border bg-background pl-8 pr-2.5 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
              </div>
            </div>

            {zones.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Add at least one zone below (or click a starter template) to test live address matching.
              </p>
            ) : !testAddress.trim() ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                <span>Try:</span>
                {[
                  "B56, Gulistan-e-Johar Block 9",
                  "House 5, Johar Block 15",
                  "Flat 4, Johar Blk 1",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setTestAddress(sample)}
                    className="rounded-md border bg-muted/40 px-2 py-0.5 hover:bg-muted hover:text-foreground transition"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            ) : simResult?.match ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="font-semibold text-sm">{simResult.match.zone.name}</span>
                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-400 uppercase tracking-wide">
                      {simResult.match.matchType.replace("_", " ")}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Matched via <span className="text-foreground font-medium">{simResult.match.matchedDetail}</span>
                    {simResult.quote.estimatedExtraMin > 0
                      ? ` · +${simResult.quote.estimatedExtraMin} min ETA`
                      : ""}
                  </div>
                  {simResult.quote.freeDeliveryApplied ? (
                    <div className="text-xs text-emerald-400 font-medium">
                      ✓ Free delivery unlocked (subtotal {formatCurrency(simResult.subtotalCents)})
                    </div>
                  ) : simResult.quote.remainingForFreeCents > 0 ? (
                    <div className="text-xs text-muted-foreground">
                      Add{" "}
                      <span className="text-foreground font-mono">
                        {formatCurrency(simResult.quote.remainingForFreeCents)}
                      </span>{" "}
                      more for free delivery
                    </div>
                  ) : null}
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Delivery Fee</div>
                  <div
                    className={`text-xl font-bold font-mono tabular-nums ${
                      simResult.quote.freeDeliveryApplied ? "text-emerald-400" : ""
                    }`}
                  >
                    {simResult.quote.freeDeliveryApplied
                      ? "FREE"
                      : formatCurrency(simResult.quote.deliveryFeeCents)}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-xs text-amber-300">
                No active zone matched <strong>&ldquo;{testAddress.trim()}&rdquo;</strong>. Customers will be prompted to pick a zone manually from the dropdown at checkout.
              </div>
            )}
          </div>

          {/* Delivery Zones List */}
          <div className="rounded-xl border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold text-base">
                Delivery Zones ({filteredZones.length})
              </h2>

              {zones.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter zones..."
                      className="rounded-lg border bg-background pl-8 pr-2.5 py-1.5 text-xs w-40 sm:w-48 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                  <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-[11px]">
                    {(["all", "active", "paused"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setStatusFilter(f)}
                        className={`rounded-md px-2.5 py-1 capitalize font-medium transition ${
                          statusFilter === f
                            ? "bg-background shadow-sm text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-muted-foreground">Loading delivery zones...</div>
            ) : zones.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-muted/15 p-6 space-y-5 text-center">
                <div className="space-y-1">
                  <MapPin className="h-8 w-8 text-emerald-500/70 mx-auto" />
                  <h3 className="font-semibold text-sm">No delivery zones configured yet</h3>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Create a zone on the left using shorthand like <strong>Johar 1-10</strong> or{" "}
                    <strong>DHA Phase 1-8</strong>, or start immediately with one of these templates:
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3 text-left">
                  {STARTER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.name}
                      type="button"
                      disabled={seeding}
                      onClick={() => handleAddTemplate(tpl)}
                      className="rounded-lg border bg-card p-3 hover:border-emerald-500/50 hover:bg-emerald-500/5 transition space-y-1 disabled:opacity-50"
                    >
                      <div className="text-[11px] font-medium text-emerald-400">{tpl.label}</div>
                      <div className="text-sm font-semibold">{tpl.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {formatCurrency(tpl.feeCents)} · Free over {formatCurrency(tpl.freeDeliveryMinCents)}
                        {tpl.estimatedExtraMin ? ` · +${tpl.estimatedExtraMin}m` : ""}
                      </div>
                    </button>
                  ))}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={seeding}
                  onClick={handleSeedAllTemplates}
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
                  {seeding ? "Adding..." : "Add All 3 Starter Zones"}
                </Button>
              </div>
            ) : filteredZones.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                No zones match your current filter.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredZones.map((z) => {
                  const actualIndex = zones.findIndex((item) => item.id === z.id);
                  const active = z.is_active !== false;
                  const accent = tierAccent(z.fee_cents, active);
                  const kws = splitKeywords(z.keywords);
                  const ranges = extractRangeRules(z.name, z.keywords);
                  const isEditingThis = editingId === z.id;
                  const isBusy = busyId === z.id;

                  return (
                    <div
                      key={z.id}
                      className={`relative overflow-hidden rounded-xl border bg-background/50 p-4 pl-5 transition ${
                        isEditingThis ? "ring-2 ring-amber-500/50 border-amber-500/40" : "hover:border-foreground/20"
                      } ${!active ? "opacity-65" : ""}`}
                    >
                      <div className={`absolute left-0 top-0 bottom-0 w-1 ${accent.bar}`} />

                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-2 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono text-muted-foreground">
                              #{actualIndex + 1}
                            </span>
                            <h3 className="font-semibold text-sm">{z.name}</h3>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-xs font-mono font-semibold tabular-nums ${accent.badge}`}
                            >
                              {z.fee_cents === 0 ? "FREE" : formatCurrency(z.fee_cents)}
                            </span>
                            {z.free_delivery_min_cents ? (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                                Free over {formatCurrency(z.free_delivery_min_cents)}
                              </span>
                            ) : null}
                            {typeof z.max_distance_km === "number" && z.max_distance_km > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30 px-2 py-0.5 text-[11px] font-mono">
                                ≤ {z.max_distance_km} km
                              </span>
                            ) : null}
                            {z.estimated_extra_min > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                                <Clock className="h-3 w-3" />+{z.estimated_extra_min} min
                              </span>
                            ) : null}
                            {!active && (
                              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                Paused
                              </span>
                            )}
                          </div>

                          {/* Keyword & Range Chips */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {ranges.map((r, i) => (
                              <span
                                key={`r-${i}`}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-400"
                              >
                                <Sparkles className="h-2.5 w-2.5" />
                                {r.raw} · {r.count} blocks
                              </span>
                            ))}
                            {kws
                              .filter((k) => !parseRangeRule(k))
                              .map((k, i) => (
                                <span
                                  key={`k-${i}`}
                                  className="rounded-md border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground"
                                >
                                  {k}
                                </span>
                              ))}
                            {kws.length === 0 && ranges.length === 0 && (
                              <span className="text-[11px] text-muted-foreground italic">
                                Matches zone name &ldquo;{z.name}&rdquo;
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy || actualIndex === 0}
                            onClick={() => handleMove(actualIndex, -1)}
                            title="Higher match priority"
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || actualIndex === zones.length - 1}
                            onClick={() => handleMove(actualIndex, 1)}
                            title="Lower match priority"
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(z)}
                            title={active ? "Pause zone" : "Activate zone"}
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                          >
                            {active ? (
                              <PauseCircle className="h-4 w-4 text-amber-400" />
                            ) : (
                              <PlayCircle className="h-4 w-4 text-emerald-400" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => startEdit(z)}
                            title="Edit zone"
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(z)}
                            title="Delete zone"
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RiderCodSettlementsTab() {
  const [riders, setRiders] = useState<CodRider[]>([]);
  const [settlements, setSettlements] = useState<CodSettlement[]>([]);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  const loadCod = useCallback(async () => {
    try {
      const data = await apiFetch<{ riders: CodRider[]; settlements: CodSettlement[] }>("/api/delivery/cod-summary");
      setRiders(data?.riders || []);
      setSettlements(data?.settlements || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load COD summary");
    }
  }, []);

  useEffect(() => {
    loadCod();
  }, [loadCod]);

  const handleSettle = async (r: CodRider) => {
    if (!confirm(`Confirm ${r.name} handed over ${formatCurrency(r.unsettledCodCents)} cash for ${r.unsettledCount} deliveries?`)) {
      return;
    }
    setSettlingId(r.riderId);
    try {
      const res: any = await apiFetch("/api/delivery/cod-settle", {
        method: "POST",
        body: JSON.stringify({ riderId: r.riderId }),
      });
      toast.success(
        res?.voucher_number
          ? `Settled ${formatCurrency(r.unsettledCodCents)}! Generated Finance Voucher ${res.voucher_number} (Pending Approval).`
          : `Settled ${formatCurrency(r.unsettledCodCents)} for ${r.name}!`,
      );
      await loadCod();
    } catch (err: any) {
      toast.error(err?.message || "Settlement failed");
    } finally {
      setSettlingId(null);
    }
  };

  const totalUnsettled = riders.reduce((s, r) => s + r.unsettledCodCents, 0);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Banknote className="h-4 w-4 text-emerald-500" />
              Unsettled Cash-on-Delivery (COD) Held by Riders
            </h2>
            <p className="text-xs text-muted-foreground">
              Total cash pending handover: <strong className="text-emerald-500">{formatCurrency(totalUnsettled)}</strong> · Settling automatically generates a balanced <strong>RV Voucher</strong> in Finance.
            </p>
          </div>
          <Link href="/finance/vouchers" className="text-xs text-emerald-500 hover:underline">
            View Finance Vouchers →
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {riders.map((r) => (
            <div key={r.riderId} className="rounded-lg border bg-background/40 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="font-semibold text-sm">{r.name}</div>
                <div className="text-xs text-muted-foreground">{r.phone}</div>
                <div className="text-2xl font-bold font-mono text-emerald-500 mt-2 tabular-nums">
                  {formatCurrency(r.unsettledCodCents)}
                </div>
                <div className="text-xs text-muted-foreground">
                  {r.unsettledCount} delivered COD {r.unsettledCount === 1 ? "order" : "orders"}
                </div>
              </div>
              <Button
                size="sm"
                disabled={r.unsettledCount === 0 || settlingId === r.riderId}
                onClick={() => handleSettle(r)}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                {settlingId === r.riderId ? "Settling..." : "Settle Cash & Generate RV"}
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 space-y-3">
        <h2 className="font-semibold text-base">Recent COD Handover Settlements</h2>
        {settlements.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">No settlements recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="pb-2">Date</th>
                  <th className="pb-2">Rider</th>
                  <th className="pb-2">Deliveries</th>
                  <th className="pb-2">Finance Voucher</th>
                  <th className="pb-2 text-right">Amount Settled</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {settlements.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2">{new Date(s.settled_at).toLocaleString()}</td>
                    <td className="py-2 font-semibold">{s.rider_name}</td>
                    <td className="py-2">{s.delivery_count} orders</td>
                    <td className="py-2 font-mono text-emerald-500">{s.voucher_number || "— (Map COA)"}</td>
                    <td className="py-2 text-right font-mono font-bold tabular-nums">
                      {formatCurrency(s.total_cod_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
