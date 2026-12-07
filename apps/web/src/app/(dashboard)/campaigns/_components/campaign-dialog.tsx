"use client";

import { useEffect, useState } from "react";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@restai/ui/components/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { DatePicker } from "@restai/ui/components/date-picker";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import {
  useCreateCampaign,
  useUpdateCampaign,
  type Campaign,
  type CampaignStatus,
  type CreateCampaignInput,
  type UpdateCampaignInput,
} from "@/hooks/use-campaigns";
import { useLoyaltyPrograms } from "@/hooks/use-loyalty";
import { daysOfWeek, isoToLimaDate, limaDayEndIso, limaDayStartIso } from "./campaign-utils";

type FormState = {
  name: string;
  description: string;
  status: CampaignStatus;
  startsAt: string;
  endsAt: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  multiplier: string;
  bonusPoints: string;
  tierId: string;
};

function emptyForm(): FormState {
  return {
    name: "",
    description: "",
    status: "draft",
    startsAt: "",
    endsAt: "",
    daysOfWeek: [],
    startTime: "",
    endTime: "",
    multiplier: "100",
    bonusPoints: "0",
    tierId: "",
  };
}

function campaignToForm(c: Campaign): FormState {
  return {
    name: c.name ?? "",
    description: c.description ?? "",
    status: (c.status as CampaignStatus) ?? "draft",
    startsAt: isoToLimaDate(c.starts_at),
    endsAt: isoToLimaDate(c.ends_at),
    daysOfWeek: Array.isArray(c.days_of_week) ? c.days_of_week.map(Number) : [],
    startTime: c.start_time ?? "",
    endTime: c.end_time ?? "",
    multiplier: String(c.multiplier ?? 100),
    bonusPoints: String(c.bonus_points ?? 0),
    tierId: c.tier_id ?? "",
  };
}

function parseIntOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

type Errors = Partial<Record<"name" | "multiplier" | "bonusPoints" | "dates" | "times", string>>;

function validate(form: FormState): Errors {
  const errors: Errors = {};

  if (!form.name.trim()) errors.name = "Give the campaign a name.";

  const multiplier = parseIntOrNull(form.multiplier);
  if (multiplier === null) {
    errors.multiplier = "Enter a whole number (100 = no extra).";
  } else if (multiplier < 100) {
    errors.multiplier = "Must be 100 or more: anything lower would deduct points from the customer.";
  } else if (multiplier > 10_000) {
    errors.multiplier = "The maximum is 10000 (100x). Check the number.";
  }

  const bonus = parseIntOrNull(form.bonusPoints);
  if (bonus === null) errors.bonusPoints = "Enter a whole number greater than or equal to 0.";
  else if (bonus > 100_000) errors.bonusPoints = "The maximum is 100000 points.";

  if (form.startsAt && form.endsAt && form.endsAt < form.startsAt) {
    errors.dates = "End date cannot be earlier than start date.";
  }

  if (form.startTime && form.endTime && form.startTime === form.endTime) {
    errors.times = "Start time and end time cannot be the same.";
  }

  return errors;
}

/**
 * Alta y edición de campañas.
 *
 * OJO con el contrato: en la CREACIÓN los campos opcionales de la API no admiten
 * `null` (`z.string().optional()`, no `.nullable()`), así que las claves vacías
 * se omiten; en la EDICIÓN sí se manda `null` para limpiar de verdad un campo.
 * Las fechas viajan como instante ISO en Z calculado sobre el día civil de Lima.
 */
export function CampaignDialog({
  open,
  onOpenChange,
  editData,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editData?: Campaign | null;
}) {
  const isEdit = !!editData;
  const createCampaign = useCreateCampaign();
  const updateCampaign = useUpdateCampaign();
  const isPending = isEdit ? updateCampaign.isPending : createCampaign.isPending;

  const { data: programsData } = useLoyaltyPrograms();
  const programs: any[] = Array.isArray(programsData) ? programsData : [];
  // Todos los niveles de todos los programas: una campaña puede acotarse a uno.
  const tiers: any[] = programs.flatMap((p: any) =>
    (p.tiers ?? []).map((t: any) => ({ ...t, programName: p.name })),
  );

  const [form, setForm] = useState<FormState>(() =>
    editData ? campaignToForm(editData) : emptyForm(),
  );
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(editData ? campaignToForm(editData) : emptyForm());
    setTouched(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editData?.id]);

  const errors = validate(form);
  const hasErrors = Object.keys(errors).length > 0;

  const multiplier = parseIntOrNull(form.multiplier) ?? 100;
  const bonus = parseIntOrNull(form.bonusPoints) ?? 0;
  const noBenefit = multiplier === 100 && bonus === 0;

  function toggleDay(day: number) {
    setForm((p) => ({
      ...p,
      daysOfWeek: p.daysOfWeek.includes(day)
        ? p.daysOfWeek.filter((d) => d !== day)
        : [...p.daysOfWeek, day],
    }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (hasErrors) return;

    if (isEdit && editData) {
      const payload: UpdateCampaignInput = {
        id: editData.id,
        name: form.name.trim(),
        description: form.description.trim() || null,
        status: form.status,
        startsAt: form.startsAt ? limaDayStartIso(form.startsAt) : null,
        endsAt: form.endsAt ? limaDayEndIso(form.endsAt) : null,
        daysOfWeek: form.daysOfWeek,
        startTime: form.startTime || null,
        endTime: form.endTime || null,
        multiplier,
        bonusPoints: bonus,
        tierId: form.tierId || null,
      };

      updateCampaign.mutate(payload, {
        onSuccess: () => {
          onOpenChange(false);
          toast.success("Campaign updated");
        },
        onError: (err) =>
          toast.error(`Could not update campaign: ${(err as Error).message}`),
      });
      return;
    }

    // Creación: las claves vacías NO se envían (la API rechaza null aquí).
    const payload: CreateCampaignInput = {
      name: form.name.trim(),
      status: form.status,
      daysOfWeek: form.daysOfWeek,
      multiplier,
      bonusPoints: bonus,
    };
    if (form.description.trim()) payload.description = form.description.trim();
    if (form.startsAt) payload.startsAt = limaDayStartIso(form.startsAt);
    if (form.endsAt) payload.endsAt = limaDayEndIso(form.endsAt);
    if (form.startTime) payload.startTime = form.startTime;
    if (form.endTime) payload.endTime = form.endTime;
    if (form.tierId) payload.tierId = form.tierId;

    createCampaign.mutate(payload, {
      onSuccess: () => {
        setForm(emptyForm());
        onOpenChange(false);
        toast.success("Campaign created");
      },
      onError: (err) =>
        toast.error(`Could not create campaign: ${(err as Error).message}`),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit campaign" : "Create campaign"}</DialogTitle>
          <DialogDescription>
            Define the points benefit and when it applies. You can then announce it
            by email to a customer segment.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="max-h-[65vh] space-y-4 overflow-y-auto pr-1"
        >
          <div className="space-y-2">
            <Label htmlFor="cmp-name">Name *</Label>
            <Input
              id="cmp-name"
              className="h-10"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g., Happy Hour double points"
              aria-invalid={touched && !!errors.name}
            />
            {touched && errors.name && (
              <p role="alert" className="text-xs text-destructive">
                {errors.name}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cmp-desc">Description</Label>
            <Input
              id="cmp-desc"
              className="h-10"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Used as the announcement text if you don't write another"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="cmp-status">Status</Label>
            <Select
              value={form.status}
              onValueChange={(v) => setForm((p) => ({ ...p, status: v as CampaignStatus }))}
            >
              <SelectTrigger id="cmp-status" className="h-10">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="paused">Paused</SelectItem>
                <SelectItem value="ended">Ended</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Only active campaigns grant the points benefit.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Start date</Label>
              <DatePicker
                value={form.startsAt}
                onChange={(v) => setForm((p) => ({ ...p, startsAt: v ?? "" }))}
                placeholder="Select..."
              />
            </div>
            <div className="space-y-2">
              <Label>End date</Label>
              <DatePicker
                value={form.endsAt}
                onChange={(v) => setForm((p) => ({ ...p, endsAt: v ?? "" }))}
                placeholder="Select..."
              />
            </div>
          </div>
          {touched && errors.dates && (
            <p role="alert" className="text-xs text-destructive">
              {errors.dates}
            </p>
          )}
          <p className="-mt-2 text-xs text-muted-foreground">
            Saved as full days in Lima time: the campaign stays valid until the
            end of the end date.
          </p>

          <div className="space-y-2">
            <Label>Days of the week</Label>
            <div className="flex flex-wrap gap-2">
              {daysOfWeek.map((day) => {
                const selected = form.daysOfWeek.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => toggleDay(day.value)}
                    aria-pressed={selected}
                    aria-label={day.full}
                    className={`h-10 min-w-[3rem] rounded-md border px-3 text-sm font-medium transition-colors ${
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              With none selected, it applies every day.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="cmp-start-time">Start time</Label>
              <Input
                id="cmp-start-time"
                className="h-10"
                type="time"
                value={form.startTime}
                onChange={(e) => setForm((p) => ({ ...p, startTime: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cmp-end-time">End time</Label>
              <Input
                id="cmp-end-time"
                className="h-10"
                type="time"
                value={form.endTime}
                onChange={(e) => setForm((p) => ({ ...p, endTime: e.target.value }))}
              />
            </div>
          </div>
          {touched && errors.times && (
            <p role="alert" className="text-xs text-destructive">
              {errors.times}
            </p>
          )}
          <p className="-mt-2 text-xs text-muted-foreground">
            Lima time (UTC-5). Leave blank to apply all day.
          </p>

          <div className="space-y-4 border-t border-border pt-4">
            <p className="text-sm font-medium text-foreground">Points benefit</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cmp-mult">Multiplier (x100)</Label>
                <Input
                  id="cmp-mult"
                  className="h-10"
                  inputMode="numeric"
                  value={form.multiplier}
                  onChange={(e) => setForm((p) => ({ ...p, multiplier: e.target.value }))}
                  aria-invalid={touched && !!errors.multiplier}
                />
                {touched && errors.multiplier ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errors.multiplier}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    100 = 1x (no extra); 200 = double points.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="cmp-bonus">Bonus points</Label>
                <Input
                  id="cmp-bonus"
                  className="h-10"
                  inputMode="numeric"
                  value={form.bonusPoints}
                  onChange={(e) => setForm((p) => ({ ...p, bonusPoints: e.target.value }))}
                  aria-invalid={touched && !!errors.bonusPoints}
                />
                {touched && errors.bonusPoints ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errors.bonusPoints}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Fixed points added to every order.
                  </p>
                )}
              </div>
            </div>

            {noBenefit && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <p className="text-xs text-amber-900 dark:text-amber-200">
                  With multiplier 100 and 0 bonus points, the campaign gives no
                  benefit: the customer won&apos;t notice anything.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cmp-tier">Tier (optional)</Label>
            <Select
              value={form.tierId || "all"}
              onValueChange={(v) => setForm((p) => ({ ...p, tierId: v === "all" ? "" : v }))}
            >
              <SelectTrigger id="cmp-tier" className="h-10">
                <SelectValue placeholder="All customers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All customers</SelectItem>
                {tiers.map((tier: any) => (
                  <SelectItem key={tier.id} value={tier.id}>
                    {tier.name}
                    {tier.programName ? ` (${tier.programName})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Restricts the benefit to customers in a specific tier.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" className="h-10" disabled={isPending}>
              {isEdit
                ? isPending
                  ? "Saving..."
                  : "Save changes"
                : isPending
                  ? "Creating..."
                  : "Create campaign"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
