"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";

interface ReservationRow {
  id: string;
  table_id: string | null;
  table_number: number | null;
  customer_name: string;
  customer_phone: string | null;
  party_size: number;
  reserved_for: string;
  kind: "reservation" | "waitlist";
  status: "confirmed" | "waiting" | "seated" | "completed" | "cancelled" | "no_show";
  reminder_sent: boolean;
  notes: string | null;
}

interface TableOption {
  id: string;
  number: number;
  capacity: number;
}

export default function ReservationsPage() {
  const [dateFilter, setDateFilter] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "reservation" | "waitlist">("all");
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [summary, setSummary] = useState({ todayConfirmed: 0, todayGuests: 0, waitlistCount: 0, seatedCount: 0 });
  const [tables, setTables] = useState<TableOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Form
  const [kind, setKind] = useState<"reservation" | "waitlist">("reservation");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [partySize, setPartySize] = useState("4");
  const [reservedFor, setReservedFor] = useState(() => {
    const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [tableId, setTableId] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (dateFilter) qs.set("date", dateFilter);
      if (kindFilter !== "all") qs.set("kind", kindFilter);
      const [res, tbls] = await Promise.all([
        apiFetch<{ summary: typeof summary; reservations: ReservationRow[] }>(`/api/reservations?${qs.toString()}`),
        apiFetch<TableOption[]>("/api/tables").catch(() => []),
      ]);
      setRows(res?.reservations || []);
      if (res?.summary) setSummary(res.summary);
      setTables(Array.isArray(tbls) ? tbls : (tbls as any)?.tables || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load reservations");
    } finally {
      setLoading(false);
    }
  }, [dateFilter, kindFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await apiFetch("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          kind,
          customerName: name.trim(),
          customerPhone: phone.trim() || null,
          partySize: Math.max(1, parseInt(partySize, 10) || 2),
          reservedFor: kind === "reservation" ? new Date(reservedFor).toISOString() : new Date().toISOString(),
          tableId: tableId || null,
          notes: notes.trim() || null,
        }),
      });
      toast.success(kind === "waitlist" ? `Added ${name.trim()} to waitlist` : `Booked table for ${name.trim()}`);
      setName("");
      setPhone("");
      setNotes("");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not create booking");
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (id: string, status: ReservationRow["status"]) => {
    try {
      await apiFetch(`/api/reservations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      toast.success(`Updated to ${status.replace("_", " ")}`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not update status");
    }
  };

  const handleNotify = async (r: ReservationRow) => {
    try {
      await apiFetch(`/api/reservations/${r.id}/notify`, { method: "POST" });
      toast.success(r.kind === "waitlist" ? `Sent "Table Ready!" to ${r.customer_name} on WhatsApp` : `Sent reminder to ${r.customer_name} on WhatsApp`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not send WhatsApp message");
    }
  };

  const handleDelete = async (r: ReservationRow) => {
    if (!confirm(`Delete booking for ${r.customer_name}?`)) return;
    try {
      await apiFetch(`/api/reservations/${r.id}`, { method: "DELETE" });
      toast.success("Booking deleted");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not delete");
    }
  };

  const badgeCls = (s: string) => {
    if (s === "confirmed") return "bg-sky-500/15 text-sky-400 border-sky-500/30";
    if (s === "waiting") return "bg-amber-500/15 text-amber-400 border-amber-500/30";
    if (s === "seated" || s === "completed") return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
    return "bg-muted text-muted-foreground border-border";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <CalendarClock className="h-6 w-6 text-emerald-500" />
            Table Reservations &amp; Waitlist
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage advance bookings and walk-in waitlists with automatic 1-hour WhatsApp reminders and 1-tap &ldquo;Table Ready&rdquo; pings.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Today&apos;s Confirmed</div>
          <div className="text-2xl font-bold tabular-nums mt-1">{summary.todayConfirmed}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Today&apos;s Expected Guests</div>
          <div className="text-2xl font-bold tabular-nums mt-1">{summary.todayGuests}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Active Waitlist</div>
          <div className="text-2xl font-bold tabular-nums text-amber-400 mt-1">{summary.waitlistCount}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Currently Seated</div>
          <div className="text-2xl font-bold tabular-nums text-emerald-400 mt-1">{summary.seatedCount}</div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* New Booking / Waitlist Form */}
        <form onSubmit={handleCreate} className="lg:col-span-4 rounded-xl border bg-card p-5 space-y-3">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <Plus className="h-4 w-4 text-emerald-500" />
            New Booking / Waitlist
          </h2>
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border bg-muted/40 p-1 text-xs">
            {(["reservation", "waitlist"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-md py-1.5 font-semibold capitalize ${kind === k ? "bg-background shadow-sm" : "text-muted-foreground"}`}
              >
                {k}
              </button>
            ))}
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Guest Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Usman Khan" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="text-xs text-muted-foreground">WhatsApp / Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-1234567" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Guests</label>
              <input type="number" min="1" max="50" value={partySize} onChange={(e) => setPartySize(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm font-mono" />
            </div>
          </div>
          {kind === "reservation" && (
            <div>
              <label className="text-xs text-muted-foreground">Date &amp; Time</label>
              <input type="datetime-local" value={reservedFor} onChange={(e) => setReservedFor(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
            </div>
          )}
          <div>
            <label className="text-xs text-muted-foreground">Assign Table (optional)</label>
            <select value={tableId} onChange={(e) => setTableId(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
              <option value="">Unassigned (pick at arrival)</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.number} ({t.capacity} seats)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Notes (optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Birthday table, window seat..." className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
          </div>
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? "Saving..." : kind === "waitlist" ? "Add to Waitlist" : "Confirm Reservation"}
          </Button>
        </form>

        {/* List */}
        <div className="lg:col-span-8 rounded-xl border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
              {(["all", "reservation", "waitlist"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`rounded-md px-3 py-1 capitalize font-medium ${kindFilter === k ? "bg-background shadow-sm" : "text-muted-foreground"}`}
                >
                  {k === "all" ? "All" : `${k}s`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="rounded-lg border bg-background px-2.5 py-1 text-xs font-mono" />
              {dateFilter && (
                <button type="button" onClick={() => setDateFilter("")} className="text-xs text-muted-foreground hover:text-foreground">
                  Clear
                </button>
              )}
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
              No reservations or waitlist entries found.
            </p>
          ) : (
            <div className="space-y-3">
              {rows.map((r) => (
                <div key={r.id} className="rounded-xl border bg-background/50 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{r.customer_name}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${badgeCls(r.status)}`}>
                        {r.status.replace("_", " ")}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px]">
                        <Users className="h-3 w-3" /> {r.party_size}
                      </span>
                      {r.table_number && (
                        <span className="rounded-full bg-emerald-500/10 text-emerald-400 px-2 py-0.5 text-[11px] font-mono">
                          Table {r.table_number}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(r.reserved_for).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                      </span>
                      {r.customer_phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" /> +{r.customer_phone}
                        </span>
                      )}
                      {r.reminder_sent && <span className="text-emerald-400 text-[10px]">✓ Reminder sent</span>}
                    </div>
                    {r.notes && <div className="text-xs text-muted-foreground italic">{r.notes}</div>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.customer_phone && (r.status === "confirmed" || r.status === "waiting") && (
                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleNotify(r)}>
                        <MessageCircle className="h-3.5 w-3.5 mr-1 text-emerald-500" />
                        {r.kind === "waitlist" ? "Table Ready" : "Remind"}
                      </Button>
                    )}
                    {(r.status === "confirmed" || r.status === "waiting") && (
                      <Button size="sm" className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white" onClick={() => updateStatus(r.id, "seated")}>
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Seat
                      </Button>
                    )}
                    {r.status === "seated" && (
                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => updateStatus(r.id, "completed")}>
                        Complete
                      </Button>
                    )}
                    {(r.status === "confirmed" || r.status === "waiting") && (
                      <button onClick={() => updateStatus(r.id, "cancelled")} className="p-1.5 text-muted-foreground hover:text-destructive" title="Cancel">
                        <XCircle className="h-4 w-4" />
                      </button>
                    )}
                    <button onClick={() => handleDelete(r)} className="p-1.5 text-muted-foreground hover:text-destructive" title="Delete">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
