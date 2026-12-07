"use client";

import { useState, useEffect } from "react";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@restai/ui/components/select";
import { DatePicker } from "@restai/ui/components/date-picker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { useCreateReward, useUpdateReward } from "@/hooks/use-loyalty";
import { useMenuItems } from "@/hooks/use-menu";
import { toast } from "sonner";

type RewardType = "discount" | "free_item";

const defaultForm = {
  name: "",
  description: "",
  pointsCost: 100,
  rewardType: "discount" as RewardType,
  discountType: "percentage" as "percentage" | "fixed",
  discountValue: 10,
  menuItemId: "",
  stockRemaining: "", // empty = ilimitado
  maxPerCustomer: "", // empty = ilimitado
  startsAt: "",
  expiresAt: "",
};

// Convert an ISO/date string from the API into a YYYY-MM-DD string for DatePicker.
function toDateInputValue(value: any): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function RewardDialog({
  open,
  onOpenChange,
  programId,
  editData,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  programId: string;
  editData?: {
    id: string;
    name: string;
    description?: string | null;
    points_cost: number;
    reward_type?: string | null;
    discount_type: string;
    discount_value: number;
    menu_item_id?: string | null;
    stock_remaining?: number | null;
    max_per_customer?: number | null;
    starts_at?: string | null;
    expires_at?: string | null;
    is_active: boolean;
  } | null;
}) {
  const createReward = useCreateReward();
  const updateReward = useUpdateReward();
  const { data: menuItems } = useMenuItems();
  const isEdit = !!editData;
  const [form, setForm] = useState(defaultForm);

  const menuItemsList: any[] = menuItems ?? [];

  useEffect(() => {
    if (editData) {
      setForm({
        name: editData.name,
        description: editData.description || "",
        pointsCost: editData.points_cost,
        rewardType: (editData.reward_type as RewardType) || "discount",
        discountType: editData.discount_type as "percentage" | "fixed",
        discountValue: editData.discount_value,
        menuItemId: editData.menu_item_id || "",
        stockRemaining: editData.stock_remaining != null ? String(editData.stock_remaining) : "",
        maxPerCustomer: editData.max_per_customer != null ? String(editData.max_per_customer) : "",
        startsAt: toDateInputValue(editData.starts_at),
        expiresAt: toDateInputValue(editData.expires_at),
      });
    } else {
      setForm(defaultForm);
    }
  }, [editData]);

  function buildPayload(): Record<string, any> | null {
    if (!form.name.trim()) {
      toast.error("Name is required");
      return null;
    }

    const isDiscount = form.rewardType === "discount";

    if (!isDiscount && !form.menuItemId) {
      toast.error("Select the free product");
      return null;
    }

    if (isDiscount && form.discountType === "percentage") {
      if (form.discountValue < 1 || form.discountValue > 100) {
        toast.error("Percentage must be between 1 and 100");
        return null;
      }
    }
    if (isDiscount && form.discountValue < 1) {
      toast.error("Discount value must be greater than 0");
      return null;
    }

    const parseOptionalInt = (v: string): number | null => {
      const t = v.trim();
      if (t === "") return null;
      const n = parseInt(t, 10);
      return Number.isNaN(n) ? null : n;
    };

    const stockRemaining = parseOptionalInt(form.stockRemaining);
    const maxPerCustomer = parseOptionalInt(form.maxPerCustomer);
    if (stockRemaining != null && stockRemaining < 0) {
      toast.error("Stock cannot be negative");
      return null;
    }
    if (maxPerCustomer != null && maxPerCustomer < 1) {
      toast.error("Limit per customer must be at least 1");
      return null;
    }

    return {
      name: form.name,
      description: form.description || undefined,
      pointsCost: form.pointsCost,
      rewardType: form.rewardType,
      // discount fields only meaningful for discount rewards
      discountType: isDiscount ? form.discountType : undefined,
      discountValue: isDiscount ? form.discountValue : undefined,
      menuItemId: isDiscount ? null : form.menuItemId,
      stockRemaining,
      maxPerCustomer,
      startsAt: form.startsAt || null,
      expiresAt: form.expiresAt || null,
    };
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = buildPayload();
    if (!payload) return;

    if (isEdit) {
      updateReward.mutate(
        { id: editData!.id, ...payload },
        {
          onSuccess: () => {
            onOpenChange(false);
            toast.success("Reward updated");
          },
          onError: (err) => toast.error(`Error: ${(err as Error).message}`),
        },
      );
    } else {
      createReward.mutate(
        { programId, ...payload },
        {
          onSuccess: () => {
            setForm(defaultForm);
            onOpenChange(false);
            toast.success("Reward created successfully");
          },
          onError: (err) => toast.error(`Error: ${(err as Error).message}`),
        },
      );
    }
  }

  const isPending = createReward.isPending || updateReward.isPending;
  const isDiscount = form.rewardType === "discount";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Reward" : "Create Reward"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="rwd-name">Name *</Label>
            <Input id="rwd-name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rwd-desc">Description</Label>
            <Input id="rwd-desc" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rwd-cost">Points cost</Label>
            <Input id="rwd-cost" type="number" min={1} value={form.pointsCost} onChange={(e) => setForm((p) => ({ ...p, pointsCost: parseInt(e.target.value) || 1 }))} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="rwd-type">Reward type</Label>
            <Select value={form.rewardType} onValueChange={(v) => setForm((p) => ({ ...p, rewardType: v as RewardType }))}>
              <SelectTrigger>
                <SelectValue placeholder="Reward type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="discount">Discount</SelectItem>
                <SelectItem value="free_item">Free product</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isDiscount ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="rwd-dtype">Discount type</Label>
                <Select value={form.discountType} onValueChange={(v) => setForm((p) => ({ ...p, discountType: v as "percentage" | "fixed" }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Discount type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percentage">Percentage (%)</SelectItem>
                    <SelectItem value="fixed">Fixed amount (cents)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="rwd-dval">Discount value</Label>
                <Input
                  id="rwd-dval"
                  type="number"
                  min={1}
                  max={form.discountType === "percentage" ? 100 : undefined}
                  value={form.discountValue}
                  onChange={(e) => setForm((p) => ({ ...p, discountValue: parseInt(e.target.value) || 1 }))}
                />
                <p className="text-xs text-muted-foreground">
                  {form.discountType === "percentage" ? "Discount percentage (1 to 100)" : "Amount in cents (e.g., 500 = S/ 5.00)"}
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="rwd-item">Free product *</Label>
              <Select value={form.menuItemId || undefined} onValueChange={(v) => setForm((p) => ({ ...p, menuItemId: v }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a product" />
                </SelectTrigger>
                <SelectContent>
                  {menuItemsList.length === 0 ? (
                    <SelectItem value="__none" disabled>No products available</SelectItem>
                  ) : (
                    menuItemsList.map((item: any) => (
                      <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">The customer receives this product for free upon redeeming</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="rwd-stock">Available stock</Label>
              <Input
                id="rwd-stock"
                type="number"
                min={0}
                placeholder="Unlimited"
                value={form.stockRemaining}
                onChange={(e) => setForm((p) => ({ ...p, stockRemaining: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Empty = unlimited</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rwd-maxpc">Limit per customer</Label>
              <Input
                id="rwd-maxpc"
                type="number"
                min={1}
                placeholder="Unlimited"
                value={form.maxPerCustomer}
                onChange={(e) => setForm((p) => ({ ...p, maxPerCustomer: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Empty = unlimited</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Available from</Label>
              <DatePicker
                value={form.startsAt}
                onChange={(v) => setForm((p) => ({ ...p, startsAt: v ?? "" }))}
                placeholder="Select..."
              />
            </div>
            <div className="space-y-2">
              <Label>Available until</Label>
              <DatePicker
                value={form.expiresAt}
                onChange={(v) => setForm((p) => ({ ...p, expiresAt: v ?? "" }))}
                placeholder="Select..."
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isPending || !form.name}>
              {isPending ? (isEdit ? "Saving..." : "Creating...") : (isEdit ? "Save" : "Create Reward")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Re-export with old name for backward compat
export { RewardDialog as CreateRewardDialog };
