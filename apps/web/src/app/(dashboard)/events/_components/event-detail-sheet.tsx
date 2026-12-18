"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Calendar,
  CheckSquare,
  ChefHat,
  DollarSign,
  Edit,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  ShoppingBasket,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@restai/ui/components/sheet";
import { Badge } from "@restai/ui/components/badge";
import { Button } from "@restai/ui/components/button";
import { BazarListDialog } from "./bazar-list-dialog";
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
import { apiFetch } from "@/lib/fetcher";
import {
  useDeleteEvent,
  useEventDetail,
  useRecordEventPayment,
  useSendEventToKitchen,
  useUpdateEvent,
  type EventContract,
} from "@/hooks/use-events";
import { useCateringVendors } from "@/hooks/use-catering";
import {
  EVENT_STATUS_META,
  labelForEventType,
  labelForServiceStyle,
  labelForVendorSpecialty,
} from "./event-constants";

function printEventSheet(ev: EventContract) {
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) {
    toast.error("Allow pop-ups to print the contract");
    return;
  }
  const itemsHtml = (ev.items ?? [])
    .map(
      (it) =>
        `<tr><td>${it.name}</td><td>${it.category_label || ""}</td><td>${it.quantity} ${it.unit_label || ""}</td><td style="text-align:right">${it.unit_price_cents ? formatCurrency((it.unit_price_cents || 0) * it.quantity) : "Included"}</td></tr>`,
    )
    .join("");
  const staffHtml = (ev.staff_assigned ?? [])
    .map((s) => `<li><strong>${s.name}</strong> — ${s.role}${s.phone ? ` (${s.phone})` : ""}</li>`)
    .join("");
  const equipHtml = (ev.equipment_checklist ?? [])
    .map((e) => `<li>[${e.done ? "x" : " "}] ${e.label}</li>`)
    .join("");

  win.document.write(`<!DOCTYPE html><html><head><title>${ev.event_number} - ${ev.title}</title>
    <style>
      body { font-family: system-ui, sans-serif; padding: 32px; color: #111; line-height: 1.5; }
      h1 { margin: 0 0 4px; font-size: 22px; }
      .meta { color: #555; font-size: 13px; margin-bottom: 18px; }
      table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; }
      th, td { border-bottom: 1px solid #ddd; padding: 7px 6px; text-align: left; }
      th { background: #f5f5f5; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 14px; }
      .box { border: 1px solid #ddd; border-radius: 8px; padding: 12px; font-size: 13px; }
      @media print { body { padding: 12px; } }
    </style></head><body>
    <h1>${ev.title}</h1>
    <div class="meta">${ev.event_number} · ${labelForEventType(ev.event_type)} · ${labelForServiceStyle(ev.service_style)} · ${new Date(ev.event_date).toLocaleString("en-US")}</div>
    <div class="grid">
      <div class="box">
        <strong>Client / Host</strong><br/>
        ${ev.host_name}<br/>
        ${ev.host_phone || ""}<br/>
        ${ev.host_email || ""}
      </div>
      <div class="box">
        <strong>Venue &amp; Scale</strong><br/>
        ${ev.venue_name || "TBD"}<br/>
        ${ev.venue_address || ""}<br/>
        <strong>${ev.guest_count} guests</strong> (${formatCurrency(ev.price_per_guest_cents)}/guest)
      </div>
    </div>
    <h3>Contracted Menu &amp; Live Stations</h3>
    <table><thead><tr><th>Dish / Station</th><th>Section</th><th>Qty</th><th style="text-align:right">Total</th></tr></thead>
    <tbody>${itemsHtml || "<tr><td colspan='4'>Standard per-guest package menu</td></tr>"}</tbody></table>
    <div class="grid">
      <div class="box">
        <strong>Assigned Crew</strong>
        <ul>${staffHtml || "<li>Not assigned yet</li>"}</ul>
      </div>
      <div class="box">
        <strong>Equipment Checklist</strong>
        <ul>${equipHtml || "<li>None</li>"}</ul>
      </div>
    </div>
    ${ev.dietary_notes ? `<p><strong>Dietary / Halal Notes:</strong> ${ev.dietary_notes}</p>` : ""}
    ${ev.notes ? `<p><strong>Logistics Notes:</strong> ${ev.notes}</p>` : ""}
    <div class="box" style="margin-top:16px">
      <strong>Financial Summary</strong><br/>
      Total Contract: <strong>${formatCurrency(ev.total_cents)}</strong> · Paid: <strong>${formatCurrency(ev.paid_cents)}</strong> · Balance Due: <strong>${formatCurrency(ev.balance_due_cents)}</strong>
    </div>
    <script>window.onload = () => { window.print(); };</script>
    </body></html>`);
  win.document.close();
}

export function EventDetailSheet({
  eventId,
  onClose,
  onEdit,
}: {
  eventId: string | null;
  onClose: () => void;
  onEdit: (ev: EventContract) => void;
}) {
  const { data: ev, isLoading } = useEventDetail(eventId);
  const updateEvent = useUpdateEvent();
  const recordPayment = useRecordEventPayment();
  const sendToKitchen = useSendEventToKitchen();
  const deleteEvent = useDeleteEvent();

  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("zelle");
  const [payMilestone, setPayMilestone] = useState("deposit");
  const [payRef, setPayRef] = useState("");
  const [newStaffName, setNewStaffName] = useState("");
  const [newStaffRole, setNewStaffRole] = useState("");
  const [sendingWa, setSendingWa] = useState(false);
  const [bazarOpen, setBazarOpen] = useState(false);

  const handleSendWhatsApp = async () => {
    if (!ev) return;
    if (!ev.host_phone) {
      toast.error("Add a client phone number in Edit Contract first");
      return;
    }
    setSendingWa(true);
    try {
      const res: any = await apiFetch(`/api/events/${ev.id}/send-whatsapp`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (res?.delivered || res?.data?.delivered) {
        toast.success(`Contract & deposit summary sent to ${ev.host_phone} on WhatsApp!`);
      } else {
        toast.success(`Contract queued for ${ev.host_phone} (link WhatsApp in WhatsApp Bot tab to deliver live)`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not send contract via WhatsApp");
    } finally {
      setSendingWa(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ev) return;
    const cents = Math.round(parseFloat(payAmount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      toast.error("Enter a valid payment amount");
      return;
    }
    try {
      await recordPayment.mutateAsync({
        eventId: ev.id,
        amountCents: cents,
        method: payMethod,
        milestone: payMilestone,
        reference: payRef.trim() || undefined,
      });
      setPayAmount("");
      setPayRef("");
      toast.success("Payment recorded");
    } catch (err: any) {
      toast.error(err?.message || "Could not record payment");
    }
  };

  const toggleEquipment = async (idx: number) => {
    if (!ev) return;
    const next = ev.equipment_checklist.map((item, i) =>
      i === idx ? { ...item, done: !item.done } : item,
    );
    await updateEvent.mutateAsync({ id: ev.id, equipmentChecklist: next });
  };

  const addStaff = async () => {
    if (!ev || !newStaffName.trim() || !newStaffRole.trim()) return;
    const next = [
      ...(ev.staff_assigned ?? []),
      { name: newStaffName.trim(), role: newStaffRole.trim() },
    ];
    await updateEvent.mutateAsync({ id: ev.id, staffAssigned: next });
    setNewStaffName("");
    setNewStaffRole("");
    toast.success("Crew member assigned");
  };

  const { data: masterVendors = [] } = useCateringVendors();
  const [vendorSelectKey, setVendorSelectKey] = useState(0);

  const assignMasterVendor = async (vendorId: string) => {
    if (!ev) return;
    const vendor = masterVendors.find((v) => v.id === vendorId);
    if (!vendor) return;
    const next = [
      ...(ev.staff_assigned ?? []),
      {
        name: vendor.contact_name ? `${vendor.name} (${vendor.contact_name})` : vendor.name,
        role: labelForVendorSpecialty(vendor.specialty),
        ...(vendor.phone ? { phone: vendor.phone } : {}),
      },
    ];
    await updateEvent.mutateAsync({ id: ev.id, staffAssigned: next });
    setVendorSelectKey((k) => k + 1);
    toast.success(`${vendor.name} assigned to event`);
  };

  const removeStaff = async (idx: number) => {
    if (!ev) return;
    const next = (ev.staff_assigned ?? []).filter((_, i) => i !== idx);
    await updateEvent.mutateAsync({ id: ev.id, staffAssigned: next });
  };

  return (
    <Sheet open={Boolean(eventId)} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl space-y-5">
        {isLoading || !ev ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            Loading event contract...
          </div>
        ) : (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                <div>
                  <p className="text-xs font-mono text-muted-foreground">{ev.event_number}</p>
                  <SheetTitle className="text-xl">{ev.title}</SheetTitle>
                </div>
                <Badge className={EVENT_STATUS_META[ev.status]?.badgeClass}>
                  {EVENT_STATUS_META[ev.status]?.label ?? ev.status}
                </Badge>
              </div>
            </SheetHeader>

            {/* Quick actions */}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => onEdit(ev)}>
                <Edit className="h-3.5 w-3.5 mr-1.5" />
                Edit Contract
              </Button>
              <Button size="sm" variant="outline" onClick={() => printEventSheet(ev)}>
                <Printer className="h-3.5 w-3.5 mr-1.5" />
                Print BEO / Contract
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={sendingWa}
                onClick={handleSendWhatsApp}
                className="border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
              >
                <MessageCircle className="h-3.5 w-3.5 mr-1.5" />
                {sendingWa ? "Sending..." : "Send on WhatsApp"}
              </Button>
              {ev.linked_order_id ? (
                <Link
                  href="/orders"
                  className="inline-flex h-8 items-center rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                >
                  <ChefHat className="h-3.5 w-3.5 mr-1.5" />
                  Kitchen Prep Active →
                </Link>
              ) : (
                <Button
                  size="sm"
                  disabled={sendToKitchen.isPending}
                  onClick={async () => {
                    try {
                      await sendToKitchen.mutateAsync(ev.id);
                      toast.success("Scheduled prep order sent to Kitchen & Orders!");
                    } catch (err: any) {
                      toast.error(err?.message || "Link menu dishes first to send prep");
                    }
                  }}
                >
                  <ChefHat className="h-3.5 w-3.5 mr-1.5" />
                  Send Prep to Kitchen
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setBazarOpen(true)}>
                <ShoppingBasket className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
                Bazar List
              </Button>
            </div>

            {/* Status selector */}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <Label className="text-xs text-muted-foreground">Contract Stage</Label>
              <Select
                value={ev.status}
                onValueChange={async (val) => {
                  await updateEvent.mutateAsync({ id: ev.id, status: val });
                  toast.success("Status updated");
                }}
              >
                <SelectTrigger className="h-8 w-44 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="inquiry">Inquiry</SelectItem>
                  <SelectItem value="quoted">Quoted</SelectItem>
                  <SelectItem value="confirmed">Confirmed</SelectItem>
                  <SelectItem value="in_prep">In Kitchen Prep</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Logistics summary */}
            <div className="space-y-2 rounded-lg border p-3.5 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Calendar className="h-4 w-4 shrink-0" />
                <span className="text-foreground font-medium">
                  {new Date(ev.event_date).toLocaleString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Users className="h-4 w-4 shrink-0" />
                <span>
                  <strong className="text-foreground">{ev.guest_count} guests</strong> ·{" "}
                  {labelForServiceStyle(ev.service_style)}
                </span>
              </div>
              {(ev.venue_name || ev.venue_address) && (
                <div className="flex items-start gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {ev.venue_name}
                    {ev.venue_address ? ` — ${ev.venue_address}` : ""}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2 text-muted-foreground">
                <Phone className="h-4 w-4 shrink-0" />
                <span>
                  {ev.host_name}
                  {ev.host_phone ? ` · ${ev.host_phone}` : ""}
                  {ev.host_email ? ` · ${ev.host_email}` : ""}
                </span>
              </div>
              {ev.dietary_notes && (
                <p className="text-xs rounded bg-muted/40 p-2">
                  <strong>Dietary / Halal:</strong> {ev.dietary_notes}
                </p>
              )}
              {ev.notes && (
                <p className="text-xs text-muted-foreground">
                  <strong>Notes:</strong> {ev.notes}
                </p>
              )}
            </div>

            {/* Financials & Record Payment */}
            <div className="space-y-3 rounded-lg border p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold flex items-center gap-1.5">
                  <DollarSign className="h-4 w-4 text-primary" />
                  Payments &amp; Balance
                </span>
                <span className="text-sm font-bold tabular-nums">
                  {formatCurrency(ev.paid_cents)} / {formatCurrency(ev.total_cents)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{
                    width: `${ev.total_cents > 0 ? Math.min(100, Math.round((ev.paid_cents / ev.total_cents) * 100)) : 0}%`,
                  }}
                />
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Deposit target: {formatCurrency(ev.deposit_due_cents)}</span>
                <span className="font-semibold text-foreground">
                  Balance due: {formatCurrency(ev.balance_due_cents)}
                </span>
              </div>

              <form onSubmit={handleRecordPayment} className="grid gap-2 pt-2 border-t sm:grid-cols-4">
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Amount $"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="h-8 text-xs"
                />
                <Select value={payMethod} onValueChange={setPayMethod}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="zelle">Zelle</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="check">Check</SelectItem>
                    <SelectItem value="transfer">Transfer</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={payMilestone} onValueChange={setPayMilestone}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="deposit">Deposit</SelectItem>
                    <SelectItem value="installment">Installment</SelectItem>
                    <SelectItem value="final_balance">Final Balance</SelectItem>
                  </SelectContent>
                </Select>
                <Button type="submit" size="sm" className="h-8 text-xs" disabled={recordPayment.isPending}>
                  Record
                </Button>
                <Input
                  placeholder="Reference # (optional)"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  className="h-8 text-xs sm:col-span-4"
                />
              </form>

              {(ev.payments ?? []).length > 0 && (
                <div className="space-y-1.5 pt-2 border-t">
                  {(ev.payments ?? []).map((p) => (
                    <div key={p.id} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        {p.milestone.replace("_", " ")} · {p.method.toUpperCase()}
                        {p.reference ? ` (${p.reference})` : ""}
                      </span>
                      <span className="font-semibold tabular-nums">
                        +{formatCurrency(p.amount_cents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Menu Items */}
            <div className="space-y-2 rounded-lg border p-3.5">
              <p className="text-sm font-semibold">Contracted Menu &amp; Stations ({ev.items?.length ?? 0})</p>
              {(ev.items ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No itemized dishes added yet.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {(ev.items ?? []).map((it, idx) => (
                    <li key={it.id ?? idx} className="flex items-center justify-between border-b border-border/50 pb-1 last:border-0">
                      <span>
                        <strong>{it.quantity}×</strong> {it.name}{" "}
                        <span className="text-muted-foreground">({it.unit_label})</span>
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {(it.unit_price_cents ?? 0) > 0
                          ? formatCurrency((it.unit_price_cents ?? 0) * it.quantity)
                          : "Package"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Crew Assigned */}
            <div className="space-y-2.5 rounded-lg border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Event Crew &amp; Live Station Chefs</p>
                {masterVendors.filter((v) => v.is_active).length > 0 && (
                  <Select
                    key={vendorSelectKey}
                    onValueChange={(id) => void assignMasterVendor(id)}
                  >
                    <SelectTrigger className="h-8 w-56 text-xs">
                      <SelectValue placeholder="+ Assign from Caterers Master" />
                    </SelectTrigger>
                    <SelectContent>
                      {masterVendors
                        .filter((v) => v.is_active)
                        .map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            {v.name} — {labelForVendorSpecialty(v.specialty)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="space-y-1.5">
                {(ev.staff_assigned ?? []).map((s, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs rounded bg-muted/40 px-2.5 py-1.5">
                    <span>
                      <strong>{s.name}</strong> — {s.role}
                      {s.phone ? ` · ${s.phone}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => void removeStaff(idx)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-1.5">
                <Input
                  placeholder="Staff name"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  className="h-8 text-xs"
                />
                <Input
                  placeholder="Role (e.g., Tandoor Chef)"
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value)}
                  className="h-8 text-xs"
                />
                <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void addStaff()}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Equipment Checklist */}
            <div className="space-y-2 rounded-lg border p-3.5">
              <p className="text-sm font-semibold">Equipment &amp; Load-Out Checklist</p>
              <div className="space-y-1.5">
                {(ev.equipment_checklist ?? []).map((eqItem, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void toggleEquipment(idx)}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted/50"
                  >
                    {eqItem.done ? (
                      <CheckSquare className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-muted-foreground shrink-0" />
                    )}
                    <span className={eqItem.done ? "line-through text-muted-foreground" : ""}>
                      {eqItem.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t">
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={async () => {
                  await deleteEvent.mutateAsync(ev.id);
                  toast.success("Event deleted");
                  onClose();
                }}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Delete Event
              </Button>
            </div>
          </>
        )}
      </SheetContent>
      <BazarListDialog eventId={ev?.id || null} open={bazarOpen} onClose={() => setBazarOpen(false)} />
    </Sheet>
  );
}
