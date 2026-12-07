"use client";

import { useState } from "react";
import { Button } from "@restai/ui/components/button";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Badge } from "@restai/ui/components/badge";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@restai/ui/components/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { Link2, Unlink, Plus, Trash2, Layers } from "lucide-react";
import {
  useMenuItems,
  useCreateMenuItem,
  useUpdateMenuItem,
  useItemModifierGroups,
  useLinkModifierGroup,
  useUnlinkModifierGroup,
} from "@/hooks/use-menu";
import { useKitchenStations } from "@/hooks/use-kitchen";
import { toast } from "sonner";
import { ImageUploadButton } from "./image-upload-button";

function Skeleton({ className }: { className?: string }) {
  return (
    <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />
  );
}

export function ProductDialog({
  open,
  onOpenChange,
  categories,
  allModifierGroups,
  initial,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  categories: any[];
  allModifierGroups: any[];
  initial?: any;
}) {
  const isEdit = !!initial;
  const createItem = useCreateMenuItem();
  const updateItem = useUpdateMenuItem();
  const linkGroup = useLinkModifierGroup();
  const unlinkGroup = useUnlinkModifierGroup();

  const { data: linkedGroups, isLoading: linkedLoading } =
    useItemModifierGroups(initial?.id ?? "");

  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [priceSoles, setPriceSoles] = useState(
    initial ? (initial.price / 100).toFixed(2) : ""
  );
  const [categoryId, setCategoryId] = useState(
    initial?.category_id ?? initial?.categoryId ?? categories[0]?.id ?? ""
  );
  const [prepTime, setPrepTime] = useState<string>(
    initial?.preparation_time_min?.toString() ?? ""
  );
  const [imageUrl, setImageUrl] = useState<string>(
    initial?.image_url ?? initial?.imageUrl ?? ""
  );
  const [stationId, setStationId] = useState<string>(
    initial?.station_id ?? initial?.stationId ?? ""
  );
  const [isCombo, setIsCombo] = useState<boolean>(
    Boolean(initial?.is_combo ?? initial?.isCombo ?? false)
  );
  const [comboItems, setComboItems] = useState<
    Array<{ componentItemId: string; quantity: number }>
  >(() =>
    (initial?.combo_items ?? []).map((ci: any) => ({
      componentItemId: ci.component_item_id,
      quantity: ci.quantity ?? 1,
    }))
  );
  const { data: stations = [] } = useKitchenStations();
  const { data: allMenuItems = [] } = useMenuItems();
  const [linkKey, setLinkKey] = useState(0);
  const [comboAddKey, setComboAddKey] = useState(0);

  const loading = createItem.isPending || updateItem.isPending;
  const linkedGroupIds = (linkedGroups ?? []).map((g: any) => g.id);
  const unlinkedGroups = allModifierGroups.filter(
    (g: any) => !linkedGroupIds.includes(g.id)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !priceSoles) return;

    const priceInCents = Math.round(parseFloat(priceSoles) * 100);
    if (isNaN(priceInCents) || priceInCents < 0) {
      toast.error("Invalid price");
      return;
    }

    if (!categoryId) {
      toast.error("Select a category");
      return;
    }

    const payload: any = {
      name: name.trim(),
      description: description.trim() || undefined,
      price: priceInCents,
      categoryId,
      stationId: stationId || null,
      imageUrl: imageUrl || undefined,
      preparationTimeMin: prepTime ? parseInt(prepTime, 10) : undefined,
      isCombo,
      comboItems: isCombo ? comboItems.filter((ci) => ci.componentItemId) : [],
    };

    try {
      if (isEdit) {
        await updateItem.mutateAsync({ id: initial.id, ...payload });
        toast.success("Product updated");
      } else {
        await createItem.mutateAsync(payload);
        toast.success("Product created");
      }
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || "Error saving product");
    }
  };

  const handleLink = async (groupId: string) => {
    if (!initial?.id) return;
    try {
      await linkGroup.mutateAsync({ itemId: initial.id, groupId });
      toast.success("Group linked");
    } catch (err: any) {
      toast.error(err.message || "Error linking group");
    }
  };

  const handleUnlink = async (groupId: string) => {
    if (!initial?.id) return;
    try {
      await unlinkGroup.mutateAsync({ itemId: initial.id, groupId });
      toast.success("Group unlinked");
    } catch (err: any) {
      toast.error(err.message || "Error unlinking group");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit Product" : "New Product"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2 col-span-2 sm:col-span-1">
              <Label htmlFor="prod-name">Name</Label>
              <Input
                id="prod-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Chicken Dum Biryani"
                required
              />
            </div>
            <div className="space-y-2 col-span-2 sm:col-span-1">
              <Label htmlFor="prod-cat">Category</Label>
              <Select value={categoryId || "none"} onValueChange={(v) => setCategoryId(v === "none" ? "" : v)}>
                <SelectTrigger disabled={categories.length === 0}>
                  <SelectValue placeholder={categories.length === 0 ? "Create a category first" : "Select category"} />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="prod-desc">Description</Label>
            <Input
              id="prod-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prod-station">Kitchen station override (optional)</Label>
            <Select value={stationId || "inherit"} onValueChange={(v) => setStationId(v === "inherit" ? "" : v)}>
              <SelectTrigger id="prod-station">
                <SelectValue placeholder="Inherit from category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="inherit">Inherit from category</SelectItem>
                {stations.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="prod-price">Price ($)</Label>
              <Input
                id="prod-price"
                type="number"
                step="0.01"
                min="0"
                value={priceSoles}
                onChange={(e) => setPriceSoles(e.target.value)}
                placeholder="0.00"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="prod-prep">Prep time (min)</Label>
              <Input
                id="prod-prep"
                type="number"
                min="0"
                value={prepTime}
                onChange={(e) => setPrepTime(e.target.value)}
                placeholder="15"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Image</Label>
            <ImageUploadButton
              currentUrl={imageUrl || null}
              onUploaded={(url) => setImageUrl(url)}
            />
          </div>

          <div className="space-y-3 rounded-lg border border-border p-4 bg-muted/30">
            <label className="flex items-center justify-between cursor-pointer">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" />
                <div>
                  <p className="text-sm font-medium">Combo / Platter</p>
                  <p className="text-xs text-muted-foreground">
                    Automatically deducts stock for every component dish when sold
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={isCombo}
                onChange={(e) => setIsCombo(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
            </label>

            {isCombo && (
              <div className="space-y-2 pt-2 border-t border-border/60">
                {comboItems.length > 0 ? (
                  <div className="space-y-2">
                    {comboItems.map((ci, idx) => {
                      const comp = (allMenuItems as any[]).find(
                        (m) => m.id === ci.componentItemId
                      );
                      return (
                        <div
                          key={ci.componentItemId}
                          className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2"
                        >
                          <span className="text-sm font-medium truncate flex-1">
                            {comp?.name ?? "Component dish"}
                          </span>
                          <div className="flex items-center gap-2">
                            <Input
                              type="number"
                              min={1}
                              max={20}
                              value={ci.quantity}
                              onChange={(e) => {
                                const q = Math.max(1, parseInt(e.target.value, 10) || 1);
                                setComboItems((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, quantity: q } : row))
                                );
                              }}
                              className="h-8 w-16 text-center tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setComboItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-muted-foreground hover:text-destructive transition-colors"
                              aria-label="Remove component"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground text-center py-1">
                    No component dishes added yet
                  </p>
                )}

                {(() => {
                  const selectedIds = new Set(comboItems.map((ci) => ci.componentItemId));
                  const candidates = (allMenuItems as any[]).filter(
                    (m) => m.id !== initial?.id && !m.is_combo && !selectedIds.has(m.id)
                  );
                  if (candidates.length === 0) return null;
                  return (
                    <Select
                      key={comboAddKey}
                      onValueChange={(id) => {
                        setComboItems((prev) => [...prev, { componentItemId: id, quantity: 1 }]);
                        setComboAddKey((k) => k + 1);
                      }}
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="+ Add dish to platter..." />
                      </SelectTrigger>
                      <SelectContent>
                        {candidates.map((m: any) => (
                          <SelectItem key={m.id} value={m.id}>
                            <span className="inline-flex items-center gap-1.5">
                              <Plus className="h-3 w-3" />
                              {m.name}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Modifier Groups section — only visible when editing */}
          {isEdit && (
            <div className="space-y-3 rounded-lg border border-border p-4 bg-muted/30">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">
                  Modifier Groups
                </Label>
                <Badge variant="secondary" className="text-[10px]">
                  {linkedGroupIds.length} linked
                </Badge>
              </div>

              {/* Linked groups */}
              {linkedLoading ? (
                <Skeleton className="h-10" />
              ) : linkedGroupIds.length > 0 ? (
                <div className="space-y-2">
                  {(linkedGroups ?? []).map((g: any) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <Link2 className="h-3.5 w-3.5 text-primary" />
                        <span className="text-sm font-medium">{g.name}</span>
                        <span className="text-[10px] text-muted-foreground">
                          ({g.modifiers?.length ?? 0} options)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnlink(g.id)}
                        className="text-muted-foreground hover:text-destructive transition-colors"
                        disabled={unlinkGroup.isPending}
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground text-center py-2">
                  No linked groups
                </p>
              )}

              {/* Add group dropdown */}
              {unlinkedGroups.length > 0 && (
                <Select key={linkKey} onValueChange={(v) => { handleLink(v); setLinkKey((k) => k + 1); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="+ Link group..." />
                  </SelectTrigger>
                  <SelectContent>
                    {unlinkedGroups.map((g: any) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name} ({g.modifiers?.length ?? 0} options)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Saving..." : isEdit ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
