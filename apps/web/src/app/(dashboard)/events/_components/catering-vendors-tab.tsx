"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ChefHat, Mail, Pencil, Phone, Plus, Trash2 } from "lucide-react";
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
import {
  useCateringVendors,
  useCreateCateringVendor,
  useDeleteCateringVendor,
  useUpdateCateringVendor,
  type CateringVendor,
} from "@/hooks/use-catering";
import {
  RATE_TYPES,
  VENDOR_SPECIALTIES,
  labelForRateType,
  labelForVendorSpecialty,
} from "./event-constants";

function toCents(dollars: string): number {
  const n = Number.parseFloat(dollars);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
}

function fromCents(cents: number | undefined | null): string {
  return ((cents ?? 0) / 100).toFixed(2);
}

export function CateringVendorsTab({ canManage }: { canManage: boolean }) {
  const { data: vendors = [], isLoading } = useCateringVendors();
  const createVendor = useCreateCateringVendor();
  const updateVendor = useUpdateCateringVendor();
  const deleteVendor = useDeleteCateringVendor();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CateringVendor | null>(null);

  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("full_catering");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [defaultRate, setDefaultRate] = useState("450.00");
  const [rateType, setRateType] = useState("per_event");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setSpecialty("full_catering");
    setContactName("");
    setPhone("");
    setEmail("");
    setDefaultRate("450.00");
    setRateType("per_event");
    setNotes("");
    setIsActive(true);
    setDialogOpen(true);
  };

  const openEdit = (v: CateringVendor) => {
    setEditing(v);
    setName(v.name);
    setSpecialty(v.specialty || "full_catering");
    setContactName(v.contact_name || "");
    setPhone(v.phone || "");
    setEmail(v.email || "");
    setDefaultRate(fromCents(v.default_rate_cents));
    setRateType(v.rate_type || "per_event");
    setNotes(v.notes || "");
    setIsActive(v.is_active ?? true);
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Caterer / vendor name is required");
      return;
    }

    const payload = {
      name: name.trim(),
      specialty,
      contactName: contactName.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      defaultRateCents: toCents(defaultRate),
      rateType,
      notes: notes.trim() || null,
      isActive,
    };

    try {
      if (editing) {
        await updateVendor.mutateAsync({ id: editing.id, ...payload });
        toast.success("Caterer / vendor updated");
      } else {
        await createVendor.mutateAsync(payload);
        toast.success("Caterer / vendor added");
      }
      setDialogOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Could not save caterer / vendor");
    }
  };

  const handleDelete = async (v: CateringVendor) => {
    if (!confirm(`Delete "${v.name}" from the Caterers & Vendors directory?`)) return;
    try {
      await deleteVendor.mutateAsync(v.id);
      toast.success("Caterer / vendor removed");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete vendor");
    }
  };

  const busy = createVendor.isPending || updateVendor.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Caterers &amp; Live Station Vendors Master</h2>
          <p className="text-xs text-muted-foreground">
            Manage in-house master chefs, live BBQ &amp; tandoor teams, biryani deg specialists, rental partners, and service captains for quick event assignment.
          </p>
        </div>
        {canManage && (
          <Button onClick={openCreate} size="sm" className="gap-1.5">
            <Plus className="h-4 w-4" />
            New Caterer / Vendor
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      ) : vendors.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <ChefHat className="h-10 w-10 text-muted-foreground/50 mb-3" />
            <p className="text-sm font-medium">No caterers or specialty vendors added yet</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md">
              Add your BBQ pitmasters, tandoor crews, deg specialists, and equipment rental partners so managers can assign them directly to event contracts.
            </p>
            {canManage && (
              <Button onClick={openCreate} className="mt-4 gap-1.5" size="sm">
                <Plus className="h-4 w-4" />
                Add First Caterer / Vendor
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {vendors.map((v) => (
            <Card key={v.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base leading-snug">{v.name}</CardTitle>
                    <Badge variant="outline" className="text-[11px] font-normal">
                      {labelForVendorSpecialty(v.specialty)}
                    </Badge>
                  </div>
                  <Badge variant={v.is_active ? "default" : "secondary"}>
                    {v.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="space-y-1 text-muted-foreground">
                  {v.contact_name && (
                    <p className="text-foreground font-medium">Contact: {v.contact_name}</p>
                  )}
                  {v.phone && (
                    <p className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5" />
                      {v.phone}
                    </p>
                  )}
                  {v.email && (
                    <p className="flex items-center gap-1.5 truncate">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      {v.email}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between rounded-lg bg-muted/30 px-2.5 py-2">
                  <span className="text-muted-foreground">Default Rate</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(v.default_rate_cents)} / {labelForRateType(v.rate_type)}
                  </span>
                </div>

                {v.notes && (
                  <p className="text-muted-foreground line-clamp-2">{v.notes}</p>
                )}

                {canManage && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                    <Button variant="outline" size="sm" onClick={() => openEdit(v)} className="h-8 gap-1.5 text-xs">
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDelete(v)}
                      className="h-8 text-xs text-muted-foreground hover:text-destructive"
                      aria-label={`Delete ${v.name}`}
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
            <DialogTitle>{editing ? "Edit Caterer / Vendor" : "New Caterer / Vendor"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="vnd-name">Business or Chef Name *</Label>
                <Input
                  id="vnd-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Ustad Bilal Biryani & Deg Crew"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Specialty</Label>
                <Select value={specialty} onValueChange={setSpecialty}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VENDOR_SPECIALTIES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="vnd-contact">Primary Contact</Label>
                <Input
                  id="vnd-contact"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Lead chef / coordinator"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vnd-phone">Phone</Label>
                <Input
                  id="vnd-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 (732) 555-0190"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vnd-email">Email</Label>
                <Input
                  id="vnd-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="crew@example.com"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="vnd-rate">Default Rate ($)</Label>
                <Input
                  id="vnd-rate"
                  type="number"
                  step="0.01"
                  min="0"
                  value={defaultRate}
                  onChange={(e) => setDefaultRate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Billing Basis</Label>
                <Select value={rateType} onValueChange={setRateType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RATE_TYPES.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vnd-notes">Notes &amp; Equipment Brought</Label>
              <textarea
                id="vnd-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Brings twin charcoal pits, skewers, and copper deg burners."
                className="flex min-h-[72px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>Active (available when assigning Event Crew)</span>
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : editing ? "Save Changes" : "Add Caterer / Vendor"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
