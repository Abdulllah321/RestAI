"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  BellRing,
  Clock,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@restai/ui/components/card";
import { Button } from "@restai/ui/components/button";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { apiFetch } from "@/lib/fetcher";
import { useBranchSettings, useUpdateBranch } from "@/hooks/use-settings";
import { formatCurrency, getActiveCurrencySymbol } from "@/lib/utils";

interface OwnerAlertsForm {
  enabled: boolean;
  phone: string;
  dailyDigestEnabled: boolean;
  dailyDigestTime: string;
  voidAlertEnabled: boolean;
  voidAlertMinAmount: string;
  discountAlertEnabled: boolean;
  discountAlertMinPct: string;
  lowStockAlertEnabled: boolean;
}

interface DigestPreview {
  date: string;
  branchName: string;
  currency: string;
  message: string;
  stats: {
    totalOrders: number;
    cancelledOrders: number;
    grossSalesCents: number;
    voidedCents: number;
    totalCollectedCents: number;
    pendingVouchersCount: number;
    lowStockItems: Array<{ name: string; current: string; min: string; unit: string }>;
  };
}

export function OwnerAlertsTab({ canWrite }: { canWrite: boolean }) {
  const { data: branchData, isLoading } = useBranchSettings();
  const updateBranch = useUpdateBranch();
  const sym = getActiveCurrencySymbol();

  const [form, setForm] = useState<OwnerAlertsForm>({
    enabled: false,
    phone: "",
    dailyDigestEnabled: true,
    dailyDigestTime: "23:30",
    voidAlertEnabled: true,
    voidAlertMinAmount: "0",
    discountAlertEnabled: true,
    discountAlertMinPct: "15",
    lowStockAlertEnabled: true,
  });

  const [preview, setPreview] = useState<DigestPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const raw = (branchData?.settings as any)?.owner_alerts;
    if (raw) {
      setForm({
        enabled: Boolean(raw.enabled),
        phone: typeof raw.phone === "string" ? raw.phone : "",
        dailyDigestEnabled: raw.dailyDigestEnabled !== false,
        dailyDigestTime: typeof raw.dailyDigestTime === "string" ? raw.dailyDigestTime : "23:30",
        voidAlertEnabled: raw.voidAlertEnabled !== false,
        voidAlertMinAmount:
          typeof raw.voidAlertMinCents === "number" ? String(raw.voidAlertMinCents / 100) : "0",
        discountAlertEnabled: raw.discountAlertEnabled !== false,
        discountAlertMinPct:
          typeof raw.discountAlertMinPct === "number" ? String(raw.discountAlertMinPct) : "15",
        lowStockAlertEnabled: raw.lowStockAlertEnabled !== false,
      });
    }
  }, [branchData]);

  const loadPreview = useCallback(async () => {
    setLoadingPreview(true);
    try {
      const data = await apiFetch<DigestPreview>("/api/settings/owner-digest/preview");
      setPreview(data);
    } catch (err: any) {
      toast.error(err?.message || "Could not load digest preview");
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const handleSave = async () => {
    if (form.enabled && form.phone.replace(/\D/g, "").length < 7) {
      toast.error("Enter a valid Owner WhatsApp number before enabling alerts");
      return;
    }
    try {
      await updateBranch.mutateAsync({
        settings: {
          owner_alerts: {
            enabled: form.enabled,
            phone: form.phone.trim(),
            dailyDigestEnabled: form.dailyDigestEnabled,
            dailyDigestTime: form.dailyDigestTime || "23:30",
            voidAlertEnabled: form.voidAlertEnabled,
            voidAlertMinCents: Math.max(0, Math.round((parseFloat(form.voidAlertMinAmount) || 0) * 100)),
            discountAlertEnabled: form.discountAlertEnabled,
            discountAlertMinPct: Math.max(0, Math.min(100, parseInt(form.discountAlertMinPct, 10) || 0)),
            lowStockAlertEnabled: form.lowStockAlertEnabled,
          },
        },
      });
      toast.success("Owner WhatsApp alert settings saved");
      void loadPreview();
    } catch (err: any) {
      toast.error(err?.message || "Could not save alert settings");
    }
  };

  const handleSendNow = async () => {
    if (form.phone.replace(/\D/g, "").length < 7) {
      toast.error("Enter an Owner WhatsApp number first");
      return;
    }
    setSending(true);
    try {
      const res = await apiFetch<{ phone: string; date: string }>("/api/settings/owner-digest/send", {
        method: "POST",
        body: JSON.stringify({ phone: form.phone.trim() }),
      });
      toast.success(`Closing digest queued to ${res.phone} on WhatsApp!`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to send digest");
    } finally {
      setSending(false);
    }
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Loading owner alert settings...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <BellRing className="h-5 w-5 text-emerald-500" />
            Owner WhatsApp Digest &amp; Security Alerts
          </CardTitle>
          <CardDescription>
            Receive an automatic nightly closing summary and instant WhatsApp alerts whenever staff void or cancel an order/payment. Sent via your branch&apos;s connected WhatsApp device.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Master switch */}
          <label className="flex items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4 cursor-pointer">
            <div>
              <div className="text-sm font-semibold">Enable Owner WhatsApp Alerts</div>
              <div className="text-xs text-muted-foreground">
                Master toggle for nightly closing digest &amp; real-time void alerts.
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="h-5 w-5 accent-emerald-500"
            />
          </label>

          {/* Owner Phone */}
          <div className="space-y-1.5">
            <Label htmlFor="ownerPhone" className="flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-muted-foreground" />
              Owner WhatsApp Number
            </Label>
            <Input
              id="ownerPhone"
              disabled={!canWrite}
              placeholder="e.g. +92 323 3297166"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="h-10 font-mono"
            />
            <p className="text-xs text-muted-foreground">
              Local <code>03XXXXXXXXX</code> numbers automatically normalize to <code>+92</code>.
            </p>
          </div>

          {/* Nightly Digest */}
          <div className="rounded-xl border p-4 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-sm font-semibold flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-sky-400" />
                  Automatic Nightly Closing Digest
                </div>
                <div className="text-xs text-muted-foreground">
                  Total sales, payment breakdown, voids, unsettled rider COD, pending vouchers &amp; top sellers.
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={form.dailyDigestEnabled}
                onChange={(e) => setForm({ ...form, dailyDigestEnabled: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            {form.dailyDigestEnabled && (
              <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t">
                <div className="space-y-1">
                  <Label htmlFor="digestTime" className="text-xs text-muted-foreground">
                    Send Time (branch timezone: {branchData?.timezone || "UTC"})
                  </Label>
                  <Input
                    id="digestTime"
                    type="time"
                    disabled={!canWrite}
                    value={form.dailyDigestTime}
                    onChange={(e) => setForm({ ...form, dailyDigestTime: e.target.value })}
                    className="h-9 font-mono"
                  />
                </div>
                <label className="flex items-center gap-2 self-end pb-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={form.lowStockAlertEnabled}
                    onChange={(e) => setForm({ ...form, lowStockAlertEnabled: e.target.checked })}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  Include low-stock inventory warnings
                </label>
              </div>
            )}
          </div>

          {/* Void / Refund & Discount Fraud Alerts */}
          <div className="rounded-xl border p-4 space-y-3">
            <div className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Instant Fraud &amp; Audit Alerts
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={form.voidAlertEnabled}
                  onChange={(e) => setForm({ ...form, voidAlertEnabled: e.target.checked })}
                  className="h-4 w-4 accent-emerald-500"
                />
                Alert on order cancel, order void &amp; payment refund
              </label>
              {form.voidAlertEnabled && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">Min ({sym}):</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    disabled={!canWrite}
                    value={form.voidAlertMinAmount}
                    onChange={(e) => setForm({ ...form, voidAlertMinAmount: e.target.value })}
                    className="h-8 w-24 font-mono text-xs"
                    title="0 means alert on every void/cancel"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={form.discountAlertEnabled}
                  onChange={(e) => setForm({ ...form, discountAlertEnabled: e.target.checked })}
                  className="h-4 w-4 accent-emerald-500"
                />
                Alert on high discounts
              </label>
              {form.discountAlertEnabled && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">Over (%):</span>
                  <Input
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    disabled={!canWrite}
                    value={form.discountAlertMinPct}
                    onChange={(e) => setForm({ ...form, discountAlertMinPct: e.target.value })}
                    className="h-8 w-20 font-mono text-xs"
                  />
                </div>
              )}
            </div>
          </div>

          {canWrite && (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button onClick={handleSave} disabled={updateBranch.isPending}>
                {updateBranch.isPending ? "Saving..." : "Save Alert Settings"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={sending || !form.phone.trim()}
                onClick={handleSendNow}
              >
                <Send className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
                {sending ? "Sending..." : "Send Digest to WhatsApp Now"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Live WhatsApp Preview */}
      <Card className="lg:col-span-5">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">Live Digest Preview</CardTitle>
            <Button variant="ghost" size="sm" onClick={loadPreview} disabled={loadingPreview}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loadingPreview ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
          <CardDescription>
            Real-time snapshot of what will be sent to WhatsApp right now.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {preview && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <div className="text-muted-foreground">Today&apos;s Sales</div>
                <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">
                  {formatCurrency(preview.stats.grossSalesCents, preview.currency)}
                </div>
              </div>
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <div className="text-muted-foreground">Orders / Voids</div>
                <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">
                  {preview.stats.totalOrders}{" "}
                  <span className="text-xs font-normal text-amber-400">
                    ({preview.stats.cancelledOrders} void)
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-emerald-500/25 bg-[#0b141a] text-[#e9edef] p-4 font-sans text-xs leading-relaxed whitespace-pre-wrap shadow-inner min-h-[240px]">
            {loadingPreview && !preview
              ? "Building today's digest..."
              : preview?.message || "No preview available."}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
