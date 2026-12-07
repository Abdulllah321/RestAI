"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@restai/ui/components/card";
import { Button } from "@restai/ui/components/button";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import {
  AlertTriangle,
  Gift,
  Info,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth-store";
import { hasPermission } from "@/lib/permissions";
import {
  useReferralConfig,
  useUpdateReferralConfig,
  type ReferralConfig,
} from "@/hooks/use-referrals";

const MAX_POINTS = 100_000;
const MAX_CAP = 10_000;

type FormState = {
  referrerPoints: string;
  refereePoints: string;
  capEnabled: boolean;
  cap: string;
};

function toForm(config: ReferralConfig): FormState {
  return {
    referrerPoints: String(config.referrerPoints ?? 0),
    refereePoints: String(config.refereePoints ?? 0),
    capEnabled: config.monthlyCapPerReferrer != null,
    cap: config.monthlyCapPerReferrer != null ? String(config.monthlyCapPerReferrer) : "5",
  };
}

/**
 * Valida un campo de puntos: entero >= 0 y dentro del tope de cordura del
 * servidor. Devuelve el mensaje de error, o null si el valor es válido.
 */
function validatePoints(raw: string, label: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return `Enter how many points ${label} receives (0 if you don't want to reward them).`;
  if (!/^\d+$/.test(trimmed)) return "Enter a whole number, with no decimals or signs.";
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return "Enter a valid whole number.";
  if (value > MAX_POINTS) return `Maximum is ${MAX_POINTS.toLocaleString("en-US")} points.`;
  return null;
}

function validateCap(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return "Enter the monthly cap or disable the limit.";
  if (!/^\d+$/.test(trimmed)) return "Enter a whole number, with no decimals or signs.";
  const value = Number(trimmed);
  if (value < 1) return "The cap must be 1 or higher. To remove it, disable the limit.";
  if (value > MAX_CAP) return `Maximum is ${MAX_CAP.toLocaleString("en-US")} referrals per month.`;
  return null;
}

function CardSkeleton() {
  return (
    <Card>
      <CardContent className="p-5 space-y-4">
        <div className="h-5 w-56 animate-pulse rounded bg-muted" />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="h-16 animate-pulse rounded bg-muted" />
          <div className="h-16 animate-pulse rounded bg-muted" />
        </div>
        <div className="h-10 w-40 animate-pulse rounded bg-muted" />
      </CardContent>
    </Card>
  );
}

/**
 * Configuración del programa de referidos.
 *
 * Hasta ahora los puntos de referido solo se leían y nadie los escribía nunca:
 * todo referido pagaba 0 y el módulo entero era decorativo. Este formulario es
 * el que convierte la pantalla en un programa que de verdad premia.
 */
export function ReferralConfigCard() {
  const role = useAuthStore((s) => s.user?.role);
  const canEdit = hasPermission(role, "loyalty:update");

  const { data: config, isLoading, error, refetch, isFetching } = useReferralConfig();
  const updateConfig = useUpdateReferralConfig();

  const [form, setForm] = useState<FormState | null>(null);
  const [touched, setTouched] = useState(false);

  // Re-sincroniza el formulario con lo que hay guardado cada vez que llega
  // configuración nueva (primera carga o refetch tras guardar).
  useEffect(() => {
    if (config) setForm(toForm(config));
  }, [config]);

  if (isLoading) return <CardSkeleton />;

  if (error) {
    return (
      <Card>
        <CardContent className="p-5">
          <div
            role="alert"
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm text-destructive">
              Could not load referral settings: {(error as Error).message}
            </p>
            <Button
              variant="outline"
              className="h-10 shrink-0"
              onClick={() => refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
              Retry
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // data: null no es un error — es que todavía no hay programa activo.
  if (!config) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
          <Sparkles className="h-10 w-10 text-muted-foreground" />
          <div>
            <p className="font-medium text-foreground">
              Create a loyalty program first
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Referral points are paid out from the active program. Without an active
              loyalty program there are no points to distribute.
            </p>
          </div>
          <Link href="/loyalty">
            <Button className="h-10">Go to Loyalty</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (!form) return <CardSkeleton />;

  const referrerError = validatePoints(form.referrerPoints, "the referrer");
  const refereeError = validatePoints(form.refereePoints, "the invitee");
  const capError = form.capEnabled ? validateCap(form.cap) : null;
  const hasErrors = !!(referrerError || refereeError || capError);

  const savedBothZero = config.referrerPoints === 0 && config.refereePoints === 0;
  const savedOneZero =
    !savedBothZero && (config.referrerPoints === 0 || config.refereePoints === 0);

  const draftBothZero =
    form.referrerPoints.trim() === "0" && form.refereePoints.trim() === "0";

  const dirty =
    String(config.referrerPoints) !== form.referrerPoints.trim() ||
    String(config.refereePoints) !== form.refereePoints.trim() ||
    (config.monthlyCapPerReferrer != null) !== form.capEnabled ||
    (form.capEnabled && String(config.monthlyCapPerReferrer ?? "") !== form.cap.trim());

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (hasErrors || !form) return;

    updateConfig.mutate(
      {
        referrerPoints: Number(form.referrerPoints.trim()),
        refereePoints: Number(form.refereePoints.trim()),
        // Explícito siempre: null quita el tope, un entero lo fija.
        monthlyCapPerReferrer: form.capEnabled ? Number(form.cap.trim()) : null,
      },
      {
        onSuccess: (data) => {
          setTouched(false);
          toast.success(
            data.referrerPoints === 0 && data.refereePoints === 0
              ? "Saved, but the program was left at 0 points: it will not reward anyone"
              : "Saved. Will apply to referrals registered from now on",
          );
        },
        onError: (err) =>
          toast.error(
            `Could not save referral settings: ${(err as Error).message}`,
          ),
      },
    );
  }

  return (
    <Card>
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Gift className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="font-medium text-foreground">Referral payout</p>
              <p className="text-sm text-muted-foreground">
                Points awarded when the invitee completes their first order.
                Active program: <span className="font-medium">{config.programName}</span>.
              </p>
              {/*
                El importe se SELLA en el momento en que el invitado se registra
                con el código (referral.service.ts → registerReferral), no cuando
                paga. Sin decirlo, el dueño sube los puntos, ve completarse los
                referidos que ya estaban abiertos y concluye que no funciona.
              */}
              <p className="mt-1 text-xs text-muted-foreground">
                Applies to referrals registered from now on: already pending ones
                keep the points they were registered with.
              </p>
            </div>
          </div>
        </div>

        {savedBothZero && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="text-sm text-amber-900 dark:text-amber-200">
              At 0 points, the referral program rewards no one: your customers can
              invite, but neither they nor their invitees receive anything. Assign
              points for the program to work.
            </p>
          </div>
        )}

        {savedOneZero && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="text-sm text-amber-900 dark:text-amber-200">
              {config.referrerPoints === 0
                ? "The referrer receives nothing: without a reward for the promoter, almost no one shares their code."
                : "The invitee receives nothing: without a welcome reward, the code loses its appeal."}
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ref-referrer-points">Points for referrer</Label>
              <Input
                id="ref-referrer-points"
                className="h-10"
                inputMode="numeric"
                autoComplete="off"
                value={form.referrerPoints}
                disabled={!canEdit || updateConfig.isPending}
                aria-invalid={touched && !!referrerError}
                aria-describedby={
                  touched && referrerError ? "ref-referrer-points-error" : undefined
                }
                onChange={(e) =>
                  setForm((p) => (p ? { ...p, referrerPoints: e.target.value } : p))
                }
              />
              {touched && referrerError ? (
                <p
                  id="ref-referrer-points-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {referrerError}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  The customer who shares their code.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="ref-referee-points">Points for invitee</Label>
              <Input
                id="ref-referee-points"
                className="h-10"
                inputMode="numeric"
                autoComplete="off"
                value={form.refereePoints}
                disabled={!canEdit || updateConfig.isPending}
                aria-invalid={touched && !!refereeError}
                aria-describedby={
                  touched && refereeError ? "ref-referee-points-error" : undefined
                }
                onChange={(e) =>
                  setForm((p) => (p ? { ...p, refereePoints: e.target.value } : p))
                }
              />
              {touched && refereeError ? (
                <p
                  id="ref-referee-points-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {refereeError}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  The new customer, upon completing their first order.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Anti-fraud cap</p>
            </div>

            <label
              htmlFor="ref-cap-enabled"
              className={`flex h-10 items-center gap-3 ${
                canEdit ? "cursor-pointer" : "cursor-not-allowed opacity-70"
              }`}
            >
              <input
                id="ref-cap-enabled"
                type="checkbox"
                className="h-5 w-5 shrink-0 rounded border-input accent-primary"
                checked={form.capEnabled}
                disabled={!canEdit || updateConfig.isPending}
                onChange={(e) =>
                  setForm((p) => (p ? { ...p, capEnabled: e.target.checked } : p))
                }
              />
              <span className="text-sm text-foreground">
                Limit how many rewarded referrals per month per customer
              </span>
            </label>

            {form.capEnabled && (
              <div className="max-w-xs space-y-2 pl-8">
                <Label htmlFor="ref-cap">Max rewarded referrals per month</Label>
                <Input
                  id="ref-cap"
                  className="h-10"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.cap}
                  disabled={!canEdit || updateConfig.isPending}
                  aria-invalid={touched && !!capError}
                  aria-describedby={touched && capError ? "ref-cap-error" : undefined}
                  onChange={(e) => setForm((p) => (p ? { ...p, cap: e.target.value } : p))}
                />
                {touched && capError ? (
                  <p id="ref-cap-error" role="alert" className="text-xs text-destructive">
                    {capError}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    The referrer earns up to this many referrals per month; beyond this
                    cap they stop earning, while the invitee still receives their points.
                  </p>
                )}
              </div>
            )}

            {!form.capEnabled && (
              <p className="pl-8 text-xs text-muted-foreground">
                No cap: the same customer can earn for every friend they bring in.
              </p>
            )}
          </div>

          {canEdit ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                className="h-10"
                disabled={updateConfig.isPending || !dirty}
              >
                <Save className="mr-2 h-4 w-4" />
                {updateConfig.isPending ? "Saving..." : "Save settings"}
              </Button>
              {dirty && !updateConfig.isPending && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  onClick={() => {
                    setForm(toForm(config));
                    setTouched(false);
                  }}
                >
                  Discard changes
                </Button>
              )}
              {draftBothZero && dirty && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  You will leave the program with no reward for anyone.
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Only an administrator can change referral points.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
