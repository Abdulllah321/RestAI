"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Sparkles, Trash2, UtensilsCrossed } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@restai/ui/components/card";
import { Badge } from "@restai/ui/components/badge";
import { Button } from "@restai/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@restai/ui/components/dialog";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@restai/ui/components/select";
import { formatCurrency } from "@/lib/utils";
import { useMenuItems } from "@/hooks/use-menu";
import {
  useCateringPackages,
  useCreateCateringPackage,
  useDeleteCateringPackage,
  useUpdateCateringPackage,
  type CateringPackage,
  type CateringPackageItem,
} from "@/hooks/use-catering";
import { SERVICE_STYLES, labelForServiceStyle } from "./event-constants";

function toCents(dollars: string): number {
  const n = Number.parseFloat(dollars);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
}

function fromCents(cents: number | undefined | null): string {
  return ((cents ?? 0) / 100).toFixed(2);
}

interface DraftPackageItem {
  menuItemId: string | null;
  name: string;
  categoryLabel: string;
  unitLabel: string;
  quantity: number;
  unitPriceDollars: string;
}

export function CateringPackagesTab({ canManage }: { canManage: boolean }) {
  const { data: packages = [], isLoading } = useCateringPackages();
  const { data: menuItems = [] } = useMenuItems();
  const createPkg = useCreateCateringPackage();
  const updatePkg = useUpdateCateringPackage();
  const deletePkg = useDeleteCateringPackage();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CateringPackage | null>(null);

  const [name, setName] = useState("");
  const [serviceStyle, setServiceStyle] = useState("full_theka");
  const [description, setDescription] = useState("");
  const [pricePerGuest, setPricePerGuest] = useState("35.00");
  const [minGuests, setMinGuests] = useState("50");
  const [setupFee, setSetupFee] = useState("250.00");
  const [serviceCharge, setServiceCharge] = useState("200.00");
  const [isActive, setIsActive] = useState(true);
  const [items, setItems] = useState<DraftPackageItem[]>([]);
  const [menuSelectKey, setMenuSelectKey] = useState(0);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setServiceStyle("full_theka");
    setDescription("");
    setPricePerGuest("35.00");
    setMinGuests("50");
    setSetupFee("250.00");
    setServiceCharge("200.00");
    setIsActive(true);
    setItems([]);
    setDialogOpen(true);
  };

  const openEdit = (pkg: CateringPackage) => {
    setEditing(pkg);
    setName(pkg.name);
    setServiceStyle(pkg.service_style || "full_theka");
    setDescription(pkg.description || "");
    setPricePerGuest(fromCents(pkg.price_per_guest_cents));
    setMinGuests(String(pkg.min_guests ?? 50));
    setSetupFee(fromCents(pkg.setup_fee_cents));
    setServiceCharge(fromCents(pkg.service_charge_cents));
    setIsActive(pkg.is_active ?? true);
    setItems(
      (pkg.items ?? []).map((it: CateringPackageItem) => ({
        menuItemId: it.menuItemId ?? null,
        name: it.name,
        categoryLabel: it.categoryLabel || "Main Course",
        unitLabel: it.unitLabel || "tray",
        quantity: it.quantity || 1,
        unitPriceDollars: fromCents(it.unitPriceCents ?? 0),
      })),
    );
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Package name is required");
      return;
    }

    const payload = {
      name: name.trim(),
      serviceStyle,
      description: description.trim() || null,
      pricePerGuestCents: toCents(pricePerGuest),
      minGuests: Math.max(1, parseInt(minGuests, 10) || 50),
      setupFeeCents: toCents(setupFee),
      serviceChargeCents: toCents(serviceCharge),
      isActive,
      items: items
        .filter((it) => it.name.trim())
        .map((it) => ({
          menuItemId: it.menuItemId,
          name: it.name.trim(),
          categoryLabel: it.categoryLabel.trim() || "Main Course",
          unitLabel: it.unitLabel.trim() || "tray",
          quantity: Math.max(1, it.quantity),
          unitPriceCents: toCents(it.unitPriceDollars),
        })),
    };

    try {
      if (editing) {
        await updatePkg.mutateAsync({ id: editing.id, ...payload });
        toast.success("Catering package updated");
      } else {
        await createPkg.mutateAsync(payload);
        toast.success("Catering package created");
      }
      setDialogOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Could not save catering package");
    }
  };

  const handleDelete = async (pkg: CateringPackage) => {
    if (!confirm(`Delete catering package "${pkg.name}"? Existing contracts keep their saved pricing.`)) {
      return;
    }
    try {
      await deletePkg.mutateAsync(pkg.id);
      toast.success("Catering package removed");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete package");
    }
  };

  const busy = createPkg.isPending || updatePkg.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Catering Packages Master</h2>
          <p className="text-xs text-muted-foreground">
            Define standard per-guest packages, setup fees, and included dishes/live stations to reuse across Event Contracts.
          </p>
        </div>
        {canManage && (
          <Button onClick={openCreate} size="sm" className="gap-1.5">
            <Plus className="h-4 w-4" />
            New Package
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-52 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      ) : packages.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <UtensilsCrossed className="h-10 w-10 text-muted-foreground/50 mb-3" />
            <p className="text-sm font-medium">No catering packages configured yet</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md">
              Create master catering packages with your per-guest rates, minimum headcounts, and default Desi/banquet dishes so staff can quote new events in seconds.
            </p>
            {canManage && (
              <Button onClick={openCreate} className="mt-4 gap-1.5" size="sm">
                <Plus className="h-4 w-4" />
                Add First Package
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {packages.map((pkg) => (
            <Card key={pkg.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base leading-snug">{pkg.name}</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      {labelForServiceStyle(pkg.service_style)}
                    </p>
                  </div>
                  <Badge variant={pkg.is_active ? "default" : "secondary"}>
                    {pkg.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {pkg.description && (
                  <p className="text-xs text-muted-foreground line-clamp-2">{pkg.description}</p>
                )}
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/30 p-2.5 text-xs">
                  <div>
                    <span className="text-muted-foreground">Rate</span>
                    <p className="font-semibold tabular-nums">
                      {formatCurrency(pkg.price_per_guest_cents)} / guest
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Min Guests</span>
                    <p className="font-semibold tabular-nums">{pkg.min_guests} guests</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Setup / Rentals</span>
                    <p className="font-medium tabular-nums">{formatCurrency(pkg.setup_fee_cents)}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Staff / Service</span>
                    <p className="font-medium tabular-nums">{formatCurrency(pkg.service_charge_cents)}</p>
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    Included Dishes &amp; Stations ({pkg.items?.length ?? 0})
                  </p>
                  {pkg.items && pkg.items.length > 0 ? (
                    <ul className="space-y-0.5 text-xs text-muted-foreground">
                      {pkg.items.slice(0, 4).map((it, idx) => (
                        <li key={idx} className="truncate">
                          • {it.quantity}× {it.name} ({it.unitLabel})
                        </li>
                      ))}
                      {pkg.items.length > 4 && (
                        <li className="text-[11px] italic">+{pkg.items.length - 4} more items</li>
                      )}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">No preset menu lines</p>
                  )}
                </div>

                {canManage && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                    <Button variant="outline" size="sm" onClick={() => openEdit(pkg)} className="h-8 gap-1.5 text-xs">
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDelete(pkg)}
                      className="h-8 text-xs text-muted-foreground hover:text-destructive"
                      aria-label={`Delete ${pkg.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Catering Package" : "New Catering Package"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pkg-name">Package Name *</Label>
                <Input
                  id="pkg-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Royal Mughlai Wedding Package"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Service Style</Label>
                <Select value={serviceStyle} onValueChange={setServiceStyle}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICE_STYLES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-desc">Package Description</Label>
              <Input
                id="pkg-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Includes chafing dishes, setup crew, disposable/china tableware, live tandoor..."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="pkg-ppg">Per Guest ($)</Label>
                <Input
                  id="pkg-ppg"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricePerGuest}
                  onChange={(e) => setPricePerGuest(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pkg-min">Min Guests</Label>
                <Input
                  id="pkg-min"
                  type="number"
                  min="1"
                  value={minGuests}
                  onChange={(e) => setMinGuests(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pkg-setup">Setup Fee ($)</Label>
                <Input
                  id="pkg-setup"
                  type="number"
                  step="0.01"
                  min="0"
                  value={setupFee}
                  onChange={(e) => setSetupFee(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pkg-svc">Staff / Service ($)</Label>
                <Input
                  id="pkg-svc"
                  type="number"
                  step="0.01"
                  min="0"
                  value={serviceCharge}
                  onChange={(e) => setServiceCharge(e.target.value)}
                />
              </div>
            </div>

            {/* Included Dishes & Stations */}
            <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="flex items-center gap-1.5 text-sm font-semibold">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Default Dishes &amp; Live Stations
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    key={menuSelectKey}
                    onValueChange={(id) => {
                      const m = (menuItems as any[]).find((x) => x.id === id);
                      if (!m) return;
                      setItems((prev) => [
                        ...prev,
                        {
                          menuItemId: m.id,
                          name: m.name,
                          categoryLabel: m.category_name || "Main Course",
                          unitLabel: "tray",
                          quantity: 1,
                          unitPriceDollars: "0.00",
                        },
                      ]);
                      setMenuSelectKey((k) => k + 1);
                    }}
                  >
                    <SelectTrigger className="h-8 w-44 text-xs">
                      <SelectValue placeholder="+ Link menu dish" />
                    </SelectTrigger>
                    <SelectContent>
                      {(menuItems as any[]).map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        {
                          menuItemId: null,
                          name: "",
                          categoryLabel: "BBQ & Tandoor",
                          unitLabel: "station",
                          quantity: 1,
                          unitPriceDollars: "0.00",
                        },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Custom item
                  </Button>
                </div>
              </div>

              {items.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">
                  Add standard dishes or live BBQ/Tandoor stations included in this package.
                </p>
              ) : (
                <div className="space-y-2">
                  {items.map((it, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-md border border-border bg-background p-2 sm:grid-cols-12 items-center"
                    >
                      <Input
                        className="sm:col-span-5 h-8 text-xs"
                        placeholder="Dish or live station name"
                        value={it.name}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                          )
                        }
                      />
                      <Input
                        className="sm:col-span-2 h-8 text-xs"
                        placeholder="Unit"
                        value={it.unitLabel}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, unitLabel: e.target.value } : row,
                            ),
                          )
                        }
                      />
                      <Input
                        className="sm:col-span-2 h-8 text-xs tabular-nums"
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) }
                                : row,
                            ),
                          )
                        }
                      />
                      <Input
                        className="sm:col-span-2 h-8 text-xs tabular-nums"
                        type="number"
                        step="0.01"
                        min={0}
                        title="Add-on price ($0 if included in per-guest rate)"
                        value={it.unitPriceDollars}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, unitPriceDollars: e.target.value } : row,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="sm:col-span-1 flex justify-center text-muted-foreground hover:text-destructive"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>Active (available in New Event Contract selector)</span>
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : editing ? "Save Package" : "Create Package"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
