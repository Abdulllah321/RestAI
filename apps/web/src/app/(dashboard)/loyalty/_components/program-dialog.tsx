"use client";

import { useState } from "react";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { useCreateProgram, useUpdateProgram } from "@/hooks/use-loyalty";
import { toast } from "sonner";

export function ProgramDialog({
  open,
  onOpenChange,
  editData,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editData?: any;
}) {
  const createProgram = useCreateProgram();
  const updateProgram = useUpdateProgram();
  const isEdit = !!editData;

  const [form, setForm] = useState({
    name: editData?.name || "Points Program",
    pointsPerCurrencyUnit: editData?.points_per_currency_unit || 1,
    currencyPerPoint: editData?.currency_per_point || 100,
    isActive: editData?.is_active ?? true,
    // Empty string = never expires
    pointsExpireAfterDays:
      editData?.points_expire_after_days != null
        ? String(editData.points_expire_after_days)
        : "",
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const trimmedDays = form.pointsExpireAfterDays.trim();
    const parsedDays = trimmedDays === "" ? null : parseInt(trimmedDays, 10);
    if (parsedDays != null && (Number.isNaN(parsedDays) || parsedDays < 1)) {
      toast.error("Expiration days must be a number greater than or equal to 1");
      return;
    }

    const payload = {
      name: form.name,
      pointsPerCurrencyUnit: form.pointsPerCurrencyUnit,
      currencyPerPoint: form.currencyPerPoint,
      isActive: form.isActive,
      pointsExpireAfterDays: parsedDays,
    };

    const mutation = isEdit ? updateProgram : createProgram;
    const data = isEdit ? { id: editData.id, ...payload } : payload;

    mutation.mutate(data, {
      onSuccess: () => {
        onOpenChange(false);
        toast.success(isEdit ? "Program updated" : "Program created successfully");
      },
      onError: (err) => toast.error(`Error: ${(err as Error).message}`),
    });
  }

  // Points simulator
  const exampleSpend = 50;
  const pointsEarned = exampleSpend * form.pointsPerCurrencyUnit;
  const pointValue = form.currencyPerPoint / 100;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Program" : "Create Loyalty Program"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="prog-name">Program name</Label>
            <Input id="prog-name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prog-ppu">Points per sol spent</Label>
            <Input
              id="prog-ppu"
              type="number"
              min={1}
              value={form.pointsPerCurrencyUnit}
              onChange={(e) => setForm((p) => ({ ...p, pointsPerCurrencyUnit: parseInt(e.target.value) || 1 }))}
            />
            <p className="text-xs text-muted-foreground">How many points the customer earns per S/ 1.00 spent</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="prog-cpp">Value per point (cents)</Label>
            <Input
              id="prog-cpp"
              type="number"
              min={1}
              value={form.currencyPerPoint}
              onChange={(e) => setForm((p) => ({ ...p, currencyPerPoint: parseInt(e.target.value) || 100 }))}
            />
            <p className="text-xs text-muted-foreground">Value in cents of each point when redeemed (100 = S/ 1.00)</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="prog-expiry">Points expire after (days)</Label>
            <Input
              id="prog-expiry"
              type="number"
              min={1}
              placeholder="Never"
              value={form.pointsExpireAfterDays}
              onChange={(e) => setForm((p) => ({ ...p, pointsExpireAfterDays: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">Leave empty so points never expire</p>
          </div>

          {/* Active toggle */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <Label htmlFor="prog-active" className="cursor-pointer">Active program</Label>
              <p className="text-xs text-muted-foreground">If inactive, customers will not earn points</p>
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                id="prog-active"
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              {form.isActive ? "Active" : "Inactive"}
            </label>
          </div>

          {/* Simulator */}
          <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-2">
            <p className="text-sm font-medium text-foreground">Preview</p>
            <p className="text-xs text-muted-foreground">
              If your customer spends <span className="font-bold text-foreground">S/ {exampleSpend}.00</span>, they earn{" "}
              <span className="font-bold text-primary">{pointsEarned} points</span>.
            </p>
            <p className="text-xs text-muted-foreground">
              With <span className="font-bold text-foreground">100 points</span> accumulated, they can redeem{" "}
              <span className="font-bold text-primary">S/ {(100 * pointValue).toFixed(2)}</span> in discounts.
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={createProgram.isPending || updateProgram.isPending}>
              {(createProgram.isPending || updateProgram.isPending) ? "Saving..." : isEdit ? "Save Changes" : "Create Program"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
