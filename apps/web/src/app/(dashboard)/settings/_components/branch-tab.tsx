"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@restai/ui/components/card";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@restai/ui/components/select";
import { ExternalLink, Info, RefreshCw } from "lucide-react";
import { CURRENCY_OPTIONS, TIMEZONE_OPTIONS, formatMoney } from "@restai/config";
import { cn } from "@/lib/utils";
import { useBranchSettings, useUpdateBranch } from "@/hooks/use-settings";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "sonner";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

/**
 * Interruptor accesible con área táctil de 44 px.
 *
 * El control visual sigue siendo una píldora de 24 px de alto, pero el objetivo
 * pulsable ocupa toda la fila: en una tablet, acertar un botón de 24 px al lado
 * de su etiqueta es una lotería.
 */
function SettingSwitch({
  id,
  checked,
  onChange,
  title,
  description,
  disabled,
  oculto,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  description: ReactNode;
  disabled?: boolean;
  /** No se pinta. Se DESMONTA: un interruptor invisible pero enfocable con el
   *  tabulador es peor que no tenerlo. */
  oculto?: boolean;
}) {
  if (oculto) return null;

  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-center justify-between gap-4 rounded-lg border p-4 text-left transition-colors",
        "min-h-[64px] hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors",
          checked ? "bg-primary" : "bg-muted-foreground/30",
        )}
      >
        <span
          className={cn(
            "pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform",
            checked ? "translate-x-5" : "translate-x-0",
          )}
        />
      </span>
    </button>
  );
}

export function BranchTab({ canWrite }: { canWrite: boolean }) {
  const {
    data: branchData,
    isLoading: branchLoading,
    error: branchError,
    refetch: refetchBranch,
    isFetching: branchFetching,
  } = useBranchSettings();
  const updateBranch = useUpdateBranch();

  const [branchForm, setBranchForm] = useState({
    name: "",
    address: "",
    phone: "",
    taxRate: "8.25",
    cardTaxRate: "",
    currency: "USD",
    timezone: "America/New_York",
    inventoryEnabled: false,
    auto86Enabled: false,
    waiterTableAssignmentEnabled: false,
    autoApproveSessions: false,
    menuMode: "dynamic" as "dynamic" | "static",
  });

  useEffect(() => {
    if (branchData) {
      setBranchForm({
        name: branchData.name || "",
        address: branchData.address || "",
        phone: branchData.phone || "",
        taxRate: ((branchData.tax_rate ?? 825) / 100).toFixed(2),
        cardTaxRate:
          typeof branchData.settings?.card_tax_rate === "number"
            ? (branchData.settings.card_tax_rate / 100).toFixed(2)
            : "",
        currency: branchData.currency || "USD",
        timezone: branchData.timezone || "America/New_York",
        inventoryEnabled: branchData.settings?.inventory_enabled ?? false,
        auto86Enabled: branchData.settings?.auto_86_enabled ?? false,
        waiterTableAssignmentEnabled: branchData.settings?.waiter_table_assignment_enabled ?? false,
        autoApproveSessions: branchData.settings?.auto_approve_sessions ?? false,
        menuMode: branchData.menu_mode === "static" ? "static" : "dynamic",
      });
    }
  }, [branchData]);

  const taxRateNum = Math.round(parseFloat(branchForm.taxRate.replace(",", ".")) * 100);
  const taxRateInvalido = !Number.isFinite(taxRateNum) || taxRateNum < 0 || taxRateNum > 10000;
  const cardTaxTrim = branchForm.cardTaxRate.trim();
  const cardTaxRateNum =
    cardTaxTrim === "" ? null : Math.round(parseFloat(cardTaxTrim.replace(",", ".")) * 100);
  const cardTaxInvalido =
    cardTaxRateNum !== null &&
    (!Number.isFinite(cardTaxRateNum) || cardTaxRateNum < 0 || cardTaxRateNum > 10000);

  const handleBranchSave = async () => {
    if (!branchForm.name.trim()) {
      toast.error("Branch name cannot be empty");
      return;
    }
    if (taxRateInvalido || cardTaxInvalido) {
      toast.error("Tax rates must be a percentage between 0 and 100");
      return;
    }
    try {
      await updateBranch.mutateAsync({
        name: branchForm.name.trim(),
        address: branchForm.address.trim(),
        phone: branchForm.phone.trim(),
        taxRate: taxRateNum,
        currency: branchForm.currency,
        timezone: branchForm.timezone,
        inventoryEnabled: branchForm.inventoryEnabled,
        waiterTableAssignmentEnabled: branchForm.waiterTableAssignmentEnabled,
        menuMode: branchForm.menuMode,
        settings: {
          auto_approve_sessions: branchForm.autoApproveSessions,
          auto_86_enabled: branchForm.auto86Enabled,
          card_tax_rate: cardTaxRateNum,
        },
      });
      useAuthStore.getState().setBranchMeta(branchForm.currency, branchForm.timezone);
      toast.success("Branch settings saved");
    } catch (err: any) {
      toast.error(err.message || "Could not save branch settings");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Current branch</CardTitle>
        <CardDescription>
          Details and behavior of the location currently selected above.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {branchError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4"
          >
            <p className="text-sm text-destructive">
              Could not load branch: {(branchError as Error).message}
            </p>
            <Button variant="outline" size="sm" className="h-10" onClick={() => void refetchBranch()}>
              <RefreshCw className={cn("h-4 w-4 mr-2", branchFetching && "animate-spin")} />
              Retry
            </Button>
          </div>
        ) : branchLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <>
            {!canWrite && (
              <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                You do not have permission to modify this branch&apos;s settings.
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="branchName">Branch name</Label>
                <Input
                  id="branchName"
                  className="h-10"
                  disabled={!canWrite}
                  value={branchForm.name}
                  onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="branchPhone">Phone</Label>
                <Input
                  id="branchPhone"
                  className="h-10"
                  disabled={!canWrite}
                  inputMode="tel"
                  placeholder="+1 (555) 123-4567"
                  value={branchForm.phone}
                  onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="branchAddress">Address</Label>
              <Input
                id="branchAddress"
                className="h-10"
                disabled={!canWrite}
                value={branchForm.address}
                onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="branchCurrency">Currency</Label>
                <Select
                  value={branchForm.currency}
                  disabled={!canWrite}
                  onValueChange={(v) => setBranchForm({ ...branchForm, currency: v })}
                >
                  <SelectTrigger id="branchCurrency" className="h-10">
                    <SelectValue placeholder="Select currency" />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCY_OPTIONS.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.code} — {c.name} ({c.symbol})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Applies immediately across POS, Finance, Delivery, WhatsApp, Customer, Rider &amp; Events apps.
                  Preview: <strong className="font-mono">{formatMoney(125000, branchForm.currency)}</strong>
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="branchTimezone">Time zone</Label>
                <Select
                  value={branchForm.timezone}
                  disabled={!canWrite}
                  onValueChange={(v) => setBranchForm({ ...branchForm, timezone: v })}
                >
                  <SelectTrigger id="branchTimezone" className="h-10">
                    <SelectValue placeholder="Select time zone" />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>
                        {tz.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Used for timestamps on orders, kitchen tickets, and receipts.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="branchTaxRate">Sales Tax — Default / Cash (%)</Label>
                <Input
                  id="branchTaxRate"
                  className="h-10"
                  disabled={!canWrite}
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  inputMode="decimal"
                  value={branchForm.taxRate}
                  aria-invalid={taxRateInvalido}
                  aria-describedby="branchTaxRateHelp"
                  onChange={(e) => setBranchForm({ ...branchForm, taxRate: e.target.value })}
                />
                {taxRateInvalido ? (
                  <p id="branchTaxRateHelp" role="alert" className="text-xs text-destructive">
                    Enter a percentage between 0 and 100 (e.g. 15).
                  </p>
                ) : (
                  <p id="branchTaxRateHelp" className="text-xs text-muted-foreground">
                    Standard tax rate on new orders &amp; cash payments (e.g. 15% cash).
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="branchCardTaxRate">Card / Digital Tax (%) — Optional</Label>
                <Input
                  id="branchCardTaxRate"
                  className="h-10"
                  disabled={!canWrite}
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  inputMode="decimal"
                  placeholder="Same as cash tax"
                  value={branchForm.cardTaxRate}
                  aria-invalid={cardTaxInvalido}
                  onChange={(e) => setBranchForm({ ...branchForm, cardTaxRate: e.target.value })}
                />
                {cardTaxInvalido ? (
                  <p role="alert" className="text-xs text-destructive">
                    Enter a percentage between 0 and 100, or leave blank.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Leave blank to use default tax. Set e.g. 5 for reduced card/POS GST.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-3">
              {/*
                El modo de carta va PRIMERO porque manda sobre los de abajo: en
                solo lectura no hay sesiones que aprobar ni mesas que asignar.
              */}
              <div className="rounded-lg border border-border p-4">
                <p className="text-sm font-medium">How should your QR code work?</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Your choice, and you can switch anytime. No reprinting needed:
                  the same QR codes work for both modes.
                </p>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <ModoCarta
                    activo={branchForm.menuMode === "dynamic"}
                    disabled={!canWrite}
                    onSelect={() => setBranchForm({ ...branchForm, menuMode: "dynamic" })}
                    titulo="Order from the table"
                    descripcion="Diners scan, join the table, and place their order from their phone. Requires staff approval unless direct entry is enabled."
                  />
                  <ModoCarta
                    activo={branchForm.menuMode === "static"}
                    disabled={!canWrite}
                    onSelect={() => setBranchForm({ ...branchForm, menuMode: "static" })}
                    titulo="View menu only"
                    descripcion="Diners scan and immediately view the menu. No tab is opened, no mobile ordering, and no approval needed just to browse. Replaces the paper menu."
                  />
                </div>

                {branchForm.menuMode === "static" && (
                  <div className="mt-3 flex items-start gap-2 rounded-md bg-amber-500/10 p-3">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      While in this mode, no one can order from their phone: orders
                      are taken as usual by a waiter. Any already open tabs can still
                      be paid normally.
                    </p>
                  </div>
                )}

                {branchData?.public_code && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-muted/40 p-3">
                    <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                      Your menu also has its own standalone link, without a table, to
                      print at the entrance or counter.
                    </p>
                    <a
                      href={`/${branchData.slug}/carta/${branchData.public_code}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View my menu
                    </a>
                    <a
                      href={`/${branchData.slug}/pickup/${branchData.public_code}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Pickup board
                    </a>
                  </div>
                )}
              </div>

              <SettingSwitch
                id="autoApproveSessions"
                checked={branchForm.autoApproveSessions}
                onChange={(v) => setBranchForm({ ...branchForm, autoApproveSessions: v })}
                // En solo lectura no hay entradas que aprobar: dejarlo visible
                // haría creer que se puede pedir.
                oculto={branchForm.menuMode === "static"}
                disabled={!canWrite}
                title="Direct diner entry (auto-approve)"
                description="Enabled: anyone scanning the QR enters the menu immediately. Disabled: their request waits until a waiter approves it, and expires after 10 minutes."
              />
              <div
                className={
                  branchForm.menuMode === "static"
                    ? "hidden"
                    : "flex items-start gap-2 rounded-md bg-muted/40 p-3"
                }
              >
                <Info className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  {branchForm.autoApproveSessions
                    ? "With direct entry diners never wait, though anyone with the QR (or short code) can open a tab at the table. Recommended for high-turnover venues."
                    : "With manual approval you control who sits at each table, at the cost of diners waiting up to 10 minutes if the waiter is busy. This is the #1 cause of digital menu drop-off."}
                </p>
              </div>

              <SettingSwitch
                id="inventoryEnabled"
                checked={branchForm.inventoryEnabled}
                onChange={(v) => setBranchForm({ ...branchForm, inventoryEnabled: v })}
                disabled={!canWrite}
                title="Inventory tracking"
                description="Deducts ingredients per recipe when each order closes and enables the stock module."
              />

              <SettingSwitch
                id="auto86Enabled"
                checked={branchForm.auto86Enabled}
                onChange={(v) => setBranchForm({ ...branchForm, auto86Enabled: v })}
                disabled={!canWrite || !branchForm.inventoryEnabled}
                oculto={!branchForm.inventoryEnabled}
                title="Auto-86 depleted dishes"
                description="Automatically marks menu items (and combos using them) unavailable when any recipe ingredient hits zero stock."
              />

              <SettingSwitch
                id="waiterTableAssignmentEnabled"
                checked={branchForm.waiterTableAssignmentEnabled}
                onChange={(v) =>
                  setBranchForm({ ...branchForm, waiterTableAssignmentEnabled: v })
                }
                disabled={!canWrite}
                title="Waiter table assignment"
                description="Each waiter only sees and receives notifications for the tables assigned to them."
              />
            </div>

            {canWrite && (
              <Button
                className="h-10"
                onClick={handleBranchSave}
                disabled={updateBranch.isPending || taxRateInvalido || cardTaxInvalido}
              >
                {updateBranch.isPending ? "Saving..." : "Save changes"}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Una de las dos formas de usar el QR.
 *
 * Son tarjetas y no un interruptor porque no es "encendido/apagado": son dos
 * maneras distintas de trabajar, y cada una necesita su frase para que el dueño
 * elija sabiendo. Un interruptor llamado "carta estática" no dice nada a quien
 * nunca ha oído la expresión.
 */
function ModoCarta({
  activo,
  disabled,
  onSelect,
  titulo,
  descripcion,
}: {
  activo: boolean;
  disabled?: boolean;
  onSelect: () => void;
  titulo: string;
  descripcion: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={activo}
      disabled={disabled}
      onClick={onSelect}
      className={`rounded-lg border p-3 text-left transition-colors disabled:opacity-60 ${
        activo
          ? "border-primary bg-primary/5"
          : "border-border hover:border-muted-foreground/40"
      }`}
    >
      <span className="flex items-center gap-2">
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
            activo ? "border-primary" : "border-muted-foreground/40"
          }`}
        >
          {activo && <span className="h-2 w-2 rounded-full bg-primary" />}
        </span>
        <span className="text-sm font-medium">{titulo}</span>
      </span>
      <span className="mt-1.5 block text-xs leading-snug text-muted-foreground">
        {descripcion}
      </span>
    </button>
  );
}
