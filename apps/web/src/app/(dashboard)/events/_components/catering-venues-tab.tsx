"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Building2, Flame, MapPin, Pencil, Phone, Plus, Trash2, Users } from "lucide-react";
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
  useCateringVenues,
  useCreateCateringVenue,
  useDeleteCateringVenue,
  useUpdateCateringVenue,
  type CateringVenue,
} from "@/hooks/use-catering";

export function CateringVenuesTab({ canManage }: { canManage: boolean }) {
  const { data: venues = [], isLoading } = useCateringVenues();
  const createVenue = useCreateCateringVenue();
  const updateVenue = useUpdateCateringVenue();
  const deleteVenue = useDeleteCateringVenue();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CateringVenue | null>(null);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [maxCapacity, setMaxCapacity] = useState("250");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [outdoorGrillAllowed, setOutdoorGrillAllowed] = useState(true);
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setAddress("");
    setMaxCapacity("250");
    setContactName("");
    setContactPhone("");
    setOutdoorGrillAllowed(true);
    setNotes("");
    setIsActive(true);
    setDialogOpen(true);
  };

  const openEdit = (venue: CateringVenue) => {
    setEditing(venue);
    setName(venue.name);
    setAddress(venue.address || "");
    setMaxCapacity(String(venue.max_capacity ?? 250));
    setContactName(venue.contact_name || "");
    setContactPhone(venue.contact_phone || "");
    setOutdoorGrillAllowed(Boolean(venue.outdoor_grill_allowed));
    setNotes(venue.notes || "");
    setIsActive(venue.is_active ?? true);
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Venue / hall name is required");
      return;
    }

    const payload = {
      name: name.trim(),
      address: address.trim() || null,
      maxCapacity: Math.max(1, parseInt(maxCapacity, 10) || 250),
      contactName: contactName.trim() || null,
      contactPhone: contactPhone.trim() || null,
      outdoorGrillAllowed,
      notes: notes.trim() || null,
      isActive,
    };

    try {
      if (editing) {
        await updateVenue.mutateAsync({ id: editing.id, ...payload });
        toast.success("Venue updated");
      } else {
        await createVenue.mutateAsync(payload);
        toast.success("Venue created");
      }
      setDialogOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Could not save venue");
    }
  };

  const handleDelete = async (venue: CateringVenue) => {
    if (!confirm(`Delete venue "${venue.name}"? Existing event contracts keep their saved venue address.`)) {
      return;
    }
    try {
      await deleteVenue.mutateAsync(venue.id);
      toast.success("Venue removed");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete venue");
    }
  };

  const busy = createVenue.isPending || updateVenue.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Venues &amp; Banquet Halls Master</h2>
          <p className="text-xs text-muted-foreground">
            Save repeat banquet halls, corporate atriums, and in-house event spaces with guest capacity, dock/load-in instructions, and live-grill clearance.
          </p>
        </div>
        {canManage && (
          <Button onClick={openCreate} size="sm" className="gap-1.5">
            <Plus className="h-4 w-4" />
            New Venue
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      ) : venues.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <Building2 className="h-10 w-10 text-muted-foreground/50 mb-3" />
            <p className="text-sm font-medium">No venues or banquet halls added yet</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md">
              Register partner banquet halls and your in-house private dining spaces so addresses, capacity limits, and live BBQ rules autofill in new Event Contracts.
            </p>
            {canManage && (
              <Button onClick={openCreate} className="mt-4 gap-1.5" size="sm">
                <Plus className="h-4 w-4" />
                Add First Venue
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {venues.map((venue) => (
            <Card key={venue.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base leading-snug">{venue.name}</CardTitle>
                  <Badge variant={venue.is_active ? "default" : "secondary"}>
                    {venue.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {venue.address && (
                  <p className="flex items-start gap-1.5 text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{venue.address}</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="gap-1 font-normal">
                    <Users className="h-3 w-3" />
                    Max {venue.max_capacity} guests
                  </Badge>
                  <Badge
                    variant="outline"
                    className={
                      venue.outdoor_grill_allowed
                        ? "gap-1 font-normal border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                        : "gap-1 font-normal text-muted-foreground"
                    }
                  >
                    <Flame className="h-3 w-3" />
                    {venue.outdoor_grill_allowed ? "Live Grill Allowed" : "No Live Grill"}
                  </Badge>
                </div>

                {(venue.contact_name || venue.contact_phone) && (
                  <div className="space-y-0.5 text-muted-foreground">
                    {venue.contact_name && <p>Hall Coordinator: {venue.contact_name}</p>}
                    {venue.contact_phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="h-3 w-3" />
                        {venue.contact_phone}
                      </p>
                    )}
                  </div>
                )}

                {venue.notes && (
                  <p className="text-muted-foreground line-clamp-2 rounded bg-muted/30 p-2">
                    {venue.notes}
                  </p>
                )}

                {canManage && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                    <Button variant="outline" size="sm" onClick={() => openEdit(venue)} className="h-8 gap-1.5 text-xs">
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDelete(venue)}
                      className="h-8 text-xs text-muted-foreground hover:text-destructive"
                      aria-label={`Delete ${venue.name}`}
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
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Venue / Hall" : "New Venue / Hall"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="ven-name">Venue / Hall Name *</Label>
                <Input
                  id="ven-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Royal Ballroom (Edison, NJ)"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ven-cap">Max Capacity</Label>
                <Input
                  id="ven-cap"
                  type="number"
                  min="1"
                  value={maxCapacity}
                  onChange={(e) => setMaxCapacity(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ven-addr">Full Address</Label>
              <Input
                id="ven-addr"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street address, city, state, ZIP"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ven-cname">Hall Coordinator</Label>
                <Input
                  id="ven-cname"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Venue manager name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ven-cphone">Hall Phone</Label>
                <Input
                  id="ven-cphone"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+1 (732) 555-0102"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ven-notes">Load-in, Kitchen Access &amp; Setup Notes</Label>
              <textarea
                id="ven-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Service elevator at rear dock; outdoor patio permits charcoal grill until 10:30 PM."
                className="flex min-h-[72px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={outdoorGrillAllowed}
                  onChange={(e) => setOutdoorGrillAllowed(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <span>Outdoor Live Charcoal Grill / Tandoor Setup Permitted</span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <span>Active (available in New Event Contract selector)</span>
              </label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : editing ? "Save Venue" : "Create Venue"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
