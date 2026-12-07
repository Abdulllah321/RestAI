"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@restai/ui/components/dialog";
import { Button } from "@restai/ui/components/button";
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
import { useBranchSettings } from "@/hooks/use-settings";
import {
  useCreateEvent,
  useUpdateEvent,
  type EventContract,
} from "@/hooks/use-events";
import {
  useCateringPackages,
  useCateringVenues,
  type CateringPackage,
} from "@/hooks/use-catering";
import { EVENT_TYPES, SERVICE_STYLES, EVENT_PRESETS } from "./event-constants";

interface DraftItem {
  menuItemId: string | null;
  name: string;
  categoryLabel: string;
  unitLabel: string;
  quantity: number;
  unitPriceDollars: string;
  prepNotes: string;
}

function toLocalInputValue(iso: string | undefined | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 7 * 86_400_000);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toCents(val: string): number {
  const num = parseFloat(val);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) : 0;
}

export function EventDialog({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial?: EventContract | null;
}) {
  const isEdit = Boolean(initial);
  const { data: menuItems = [] } = useMenuItems();
  const { data: branchSettings } = useBranchSettings();
  const { data: masterPackages = [] } = useCateringPackages();
  const { data: masterVenues = [] } = useCateringVenues();
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();

  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState("wedding");
  const [status, setStatus] = useState("inquiry");
  const [serviceStyle, setServiceStyle] = useState("full_theka");
  const [eventDate, setEventDate] = useState("");
  const [guestCount, setGuestCount] = useState("150");
  const [venueId, setVenueId] = useState<string | null>(null);
  const [venueName, setVenueName] = useState("");
  const [venueAddress, setVenueAddress] = useState("");
  const [hostName, setHostName] = useState("");
  const [hostPhone, setHostPhone] = useState("");
  const [hostEmail, setHostEmail] = useState("");
  const [packageId, setPackageId] = useState<string | null>(null);
  const [packageName, setPackageName] = useState("");
  const [pricePerGuest, setPricePerGuest] = useState("35.00");
  const [setupFee, setSetupFee] = useState("250.00");
  const [serviceCharge, setServiceCharge] = useState("200.00");
  const [discount, setDiscount] = useState("0.00");
  const [depositDue, setDepositDue] = useState("");
  const [dietaryNotes, setDietaryNotes] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [menuSelectKey, setMenuSelectKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setTitle(initial.title);
      setEventType(initial.event_type);
      setStatus(initial.status);
      setServiceStyle(initial.service_style);
      setEventDate(toLocalInputValue(initial.event_date));
      setGuestCount(String(initial.guest_count));
      setVenueId(initial.venue_id ?? null);
      setVenueName(initial.venue_name ?? "");
      setVenueAddress(initial.venue_address ?? "");
      setHostName(initial.host_name);
      setHostPhone(initial.host_phone ?? "");
      setHostEmail(initial.host_email ?? "");
      setPackageId(initial.package_id ?? null);
      setPackageName(initial.package_name ?? "");
      setPricePerGuest((initial.price_per_guest_cents / 100).toFixed(2));
      setSetupFee((initial.setup_fee_cents / 100).toFixed(2));
      setServiceCharge((initial.service_charge_cents / 100).toFixed(2));
      setDiscount((initial.discount_cents / 100).toFixed(2));
      setDepositDue(initial.deposit_due_cents > 0 ? (initial.deposit_due_cents / 100).toFixed(2) : "");
      setDietaryNotes(initial.dietary_notes ?? "");
      setNotes(initial.notes ?? "");
      setItems(
        (initial.items ?? []).map((it) => ({
          menuItemId: it.menu_item_id ?? it.menuItemId ?? null,
          name: it.name,
          categoryLabel: it.category_label ?? it.categoryLabel ?? "Main Course",
          unitLabel: it.unit_label ?? it.unitLabel ?? "tray",
          quantity: it.quantity,
          unitPriceDollars: ((it.unit_price_cents ?? it.unitPriceCents ?? 0) / 100).toFixed(2),
          prepNotes: it.prep_notes ?? it.prepNotes ?? "",
        })),
      );
    } else {
      setTitle("");
      setEventType("wedding");
      setStatus("inquiry");
      setServiceStyle("full_theka");
      setEventDate(toLocalInputValue(null));
      setGuestCount("150");
      setVenueId(null);
      setVenueName("");
      setVenueAddress("");
      setHostName("");
      setHostPhone("");
      setHostEmail("");
      setPackageId(null);
      setPackageName("");
      setPricePerGuest("35.00");
      setSetupFee("250.00");
      setServiceCharge("200.00");
      setDiscount("0.00");
      setDepositDue("");
      setDietaryNotes("100% Halal");
      setNotes("");
      setItems([]);
    }
  }, [open, initial]);

  const taxRate = branchSettings?.tax_rate ?? 825;
  const guestsNum = Math.max(1, parseInt(guestCount, 10) || 0);
  const perGuestCents = toCents(pricePerGuest);
  const setupCents = toCents(setupFee);
  const serviceCents = toCents(serviceCharge);
  const discountCents = toCents(discount);
  const itemsCents = items.reduce(
    (s, it) => s + Math.max(1, it.quantity) * toCents(it.unitPriceDollars),
    0,
  );
  const taxableBase = Math.max(
    0,
    guestsNum * perGuestCents + itemsCents + setupCents + serviceCents - discountCents,
  );
  const estTax = Math.round((taxableBase * taxRate) / 10000);
  const estTotal = taxableBase + estTax;

  const applyMasterPackage = (pkg: CateringPackage) => {
    setPackageId(pkg.id);
    setPackageName(pkg.name);
    setServiceStyle(pkg.service_style || "full_theka");
    setPricePerGuest((pkg.price_per_guest_cents / 100).toFixed(2));
    setSetupFee((pkg.setup_fee_cents / 100).toFixed(2));
    setServiceCharge((pkg.service_charge_cents / 100).toFixed(2));
    if (guestsNum < pkg.min_guests) {
      setGuestCount(String(pkg.min_guests));
    }
    setItems(
      (pkg.items ?? []).map((it) => ({
        menuItemId: it.menuItemId ?? null,
        name: it.name,
        categoryLabel: it.categoryLabel || "Main Course",
        unitLabel: it.unitLabel || "tray",
        quantity: it.quantity || 1,
        unitPriceDollars: ((it.unitPriceCents ?? 0) / 100).toFixed(2),
        prepNotes: "",
      })),
    );
  };

  const applyPreset = (presetName: string) => {
    const preset = EVENT_PRESETS.find((p) => p.name === presetName);
    if (!preset) return;
    setPackageId(null);
    setPackageName(preset.name);
    setServiceStyle(preset.serviceStyle);
    setPricePerGuest(preset.pricePerGuestDollars);
    setSetupFee(preset.setupFeeDollars);
    setServiceCharge(preset.serviceChargeDollars);
    setItems(
      preset.defaultItems.map((it) => ({
        menuItemId: null,
        name: it.name,
        categoryLabel: it.categoryLabel,
        unitLabel: it.unitLabel,
        quantity: it.quantity,
        unitPriceDollars: (it.unitPriceCents / 100).toFixed(2),
        prepNotes: "",
      })),
    );
  };

  const activeMasterPackages = masterPackages.filter((p) => p.is_active);
  const activeMasterVenues = masterVenues.filter((v) => v.is_active);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !hostName.trim() || !eventDate) {
      toast.error("Fill in event title, client name, and event date");
      return;
    }
    const parsedDate = new Date(eventDate);
    if (Number.isNaN(parsedDate.getTime())) {
      toast.error("Invalid event date/time");
      return;
    }

    const payload = {
      title: title.trim(),
      eventType,
      status,
      serviceStyle,
      eventDate: parsedDate.toISOString(),
      guestCount: guestsNum,
      venueId,
      venueName: venueName.trim() || null,
      venueAddress: venueAddress.trim() || null,
      hostName: hostName.trim(),
      hostPhone: hostPhone.trim() || null,
      hostEmail: hostEmail.trim() || null,
      packageId,
      packageName: packageName.trim() || null,
      pricePerGuestCents: perGuestCents,
      setupFeeCents: setupCents,
      serviceChargeCents: serviceCents,
      discountCents,
      depositDueCents: depositDue.trim() ? toCents(depositDue) : Math.round(estTotal * 0.3),
      dietaryNotes: dietaryNotes.trim() || null,
      notes: notes.trim() || null,
      items: items.map((it) => ({
        menuItemId: it.menuItemId,
        name: it.name.trim() || "Dish",
        categoryLabel: it.categoryLabel || "Main Course",
        unitLabel: it.unitLabel || "tray",
        quantity: Math.max(1, it.quantity),
        unitPriceCents: toCents(it.unitPriceDollars),
        prepNotes: it.prepNotes.trim() || null,
      })),
    };

    try {
      if (isEdit && initial) {
        await updateEvent.mutateAsync({ id: initial.id, ...payload });
        toast.success("Event contract updated");
      } else {
        await createEvent.mutateAsync(payload);
        toast.success("Event contract created");
      }
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Could not save event contract");
    }
  };

  const busy = createEvent.isPending || updateEvent.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Event Contract" : "New Event Contract"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {!isEdit && (
            <div className="space-y-2 rounded-lg border border-dashed border-border bg-muted/25 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Quick-fill from Catering Packages Master
                </p>
                {activeMasterPackages.length > 0 && (
                  <Select
                    value={packageId ?? ""}
                    onValueChange={(id) => {
                      const pkg = activeMasterPackages.find((p) => p.id === id);
                      if (pkg) applyMasterPackage(pkg);
                    }}
                  >
                    <SelectTrigger className="h-8 w-64 text-xs">
                      <SelectValue placeholder="Choose Catering Package..." />
                    </SelectTrigger>
                    <SelectContent>
                      {activeMasterPackages.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} ({formatCurrency(p.price_per_guest_cents)}/guest)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeMasterPackages.length > 0
                  ? activeMasterPackages.slice(0, 4).map((p) => (
                      <Button
                        key={p.id}
                        type="button"
                        variant={packageId === p.id ? "default" : "outline"}
                        size="sm"
                        onClick={() => applyMasterPackage(p)}
                        className="h-8 text-xs"
                      >
                        {p.name} ({formatCurrency(p.price_per_guest_cents)}/guest)
                      </Button>
                    ))
                  : EVENT_PRESETS.map((p) => (
                      <Button
                        key={p.name}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => applyPreset(p.name)}
                        className="h-8 text-xs"
                      >
                        {p.name} (${p.pricePerGuestDollars}/guest)
                      </Button>
                    ))}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="evt-title">Event Title *</Label>
              <Input
                id="evt-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Khan Family Walima Reception"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Event Type</Label>
              <Select value={eventType} onValueChange={setEventType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EVENT_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Service Style</Label>
              <Select value={serviceStyle} onValueChange={setServiceStyle}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SERVICE_STYLES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-date">Event Date &amp; Time *</Label>
              <Input
                id="evt-date"
                type="datetime-local"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-guests">Guest Headcount *</Label>
              <Input
                id="evt-guests"
                type="number"
                min={1}
                value={guestCount}
                onChange={(e) => setGuestCount(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="evt-host">Client / Host Name *</Label>
              <Input
                id="evt-host"
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="e.g., Tariq Ahmed"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-phone">Phone</Label>
              <Input
                id="evt-phone"
                value={hostPhone}
                onChange={(e) => setHostPhone(e.target.value)}
                placeholder="(732) 555-0194"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-email">Email</Label>
              <Input
                id="evt-email"
                type="email"
                value={hostEmail}
                onChange={(e) => setHostEmail(e.target.value)}
                placeholder="client@example.com"
              />
            </div>
            {activeMasterVenues.length > 0 && (
              <div className="space-y-1.5 sm:col-span-3">
                <Label>Saved Venue / Banquet Hall (Master)</Label>
                <Select
                  value={venueId ?? "custom"}
                  onValueChange={(id) => {
                    if (id === "custom") {
                      setVenueId(null);
                      return;
                    }
                    const v = activeMasterVenues.find((x) => x.id === id);
                    if (!v) return;
                    setVenueId(v.id);
                    setVenueName(v.name);
                    setVenueAddress(v.address || "");
                    if (!notes.trim() && v.notes) {
                      setNotes(
                        `${v.notes}${v.outdoor_grill_allowed ? "" : " (Note: outdoor live grill not permitted)"}`,
                      );
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a saved venue or enter custom below..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">Custom / Client Venue</SelectItem>
                    {activeMasterVenues.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.name} (max {v.max_capacity} guests)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-1">
              <Label htmlFor="evt-venue">Venue / Hall Name</Label>
              <Input
                id="evt-venue"
                value={venueName}
                onChange={(e) => {
                  setVenueId(null);
                  setVenueName(e.target.value);
                }}
                placeholder="e.g., Royal Ballroom"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="evt-address">Venue Address</Label>
              <Input
                id="evt-address"
                value={venueAddress}
                onChange={(e) => setVenueAddress(e.target.value)}
                placeholder="Street, City, State, ZIP"
              />
            </div>
          </div>

          {/* Menu Dishes & Live Stations */}
          <div className="space-y-3 rounded-lg border border-border p-3.5 bg-muted/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-sm font-semibold">Contracted Menu, Degs &amp; Live Stations</Label>
              <div className="flex items-center gap-2">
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
                        prepNotes: "",
                      },
                    ]);
                    setMenuSelectKey((k) => k + 1);
                  }}
                >
                  <SelectTrigger className="h-8 w-48 text-xs">
                    <SelectValue placeholder="+ Link dish from menu" />
                  </SelectTrigger>
                  <SelectContent>
                    {(menuItems as any[]).map((m) => (
                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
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
                        prepNotes: "",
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
              <p className="text-xs text-muted-foreground py-2">
                Add menu dishes (needed for Kitchen Prep sync) or custom live BBQ / Tandoor stations. Leave item price at $0.00 if included in the per-guest package rate.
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
                      placeholder="Dish / station name"
                      value={it.name}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                        )
                      }
                    />
                    <Input
                      className="sm:col-span-2 h-8 text-xs"
                      placeholder="Unit (deg, tray)"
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
                      placeholder="$ unit"
                      title="Extra charge per unit ($0 if covered by per-guest package)"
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
                      aria-label="Remove line"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pricing */}
          <div className="grid gap-3 sm:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="evt-ppg">Per Guest ($)</Label>
              <Input
                id="evt-ppg"
                type="number"
                step="0.01"
                min="0"
                value={pricePerGuest}
                onChange={(e) => setPricePerGuest(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-setup">Setup / Rentals ($)</Label>
              <Input
                id="evt-setup"
                type="number"
                step="0.01"
                min="0"
                value={setupFee}
                onChange={(e) => setSetupFee(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-svc">Labor / Staff ($)</Label>
              <Input
                id="evt-svc"
                type="number"
                step="0.01"
                min="0"
                value={serviceCharge}
                onChange={(e) => setServiceCharge(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-disc">Discount ($)</Label>
              <Input
                id="evt-disc"
                type="number"
                step="0.01"
                min="0"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-dep">Deposit Due ($)</Label>
              <Input
                id="evt-dep"
                type="number"
                step="0.01"
                min="0"
                placeholder="30% auto"
                value={depositDue}
                onChange={(e) => setDepositDue(e.target.value)}
              />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>Package ({guestsNum} × {formatCurrency(perGuestCents)}) + Add-ons &amp; Fees</span>
              <span className="tabular-nums">{formatCurrency(taxableBase)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Estimated Sales Tax ({(taxRate / 100).toFixed(2)}%)</span>
              <span className="tabular-nums">{formatCurrency(estTax)}</span>
            </div>
            <div className="flex justify-between font-bold text-base border-t pt-1">
              <span>Contract Total</span>
              <span className="tabular-nums text-primary">{formatCurrency(estTotal)}</span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="evt-diet">Halal &amp; Dietary Notes</Label>
              <Input
                id="evt-diet"
                value={dietaryNotes}
                onChange={(e) => setDietaryNotes(e.target.value)}
                placeholder="Zabiha Halal, nut-free, separate veg buffet..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-pkg">Package Label</Label>
              <Input
                id="evt-pkg"
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                placeholder="e.g., Royal Mughlai Wedding Package"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="evt-notes">Timeline, Load-in &amp; Logistics Notes</Label>
              <textarea
                id="evt-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Setup time, live grill power/ventilation notes, serving schedule..."
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving..." : isEdit ? "Save Changes" : "Create Contract"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
