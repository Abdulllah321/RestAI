"use client";

import { useCallback, useEffect, useState } from "react";
import { formatMoney, getCurrencySymbol } from "../lib/currency";
import {
  Building2,
  Calendar,
  CalendarHeart,
  CheckCircle2,
  CheckSquare,
  ChefHat,
  DollarSign,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Square,
  Users,
  X,
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";
const AUTH_KEY = "restai_events_team_auth_v1";

interface AuthSession {
  accessToken: string;
  branchId: string;
  userName: string;
  userRole: string;
}

interface EventSummary {
  id: string;
  event_number: string;
  title: string;
  event_type: string;
  status: string;
  event_date: string;
  guest_count: number;
  venue_name: string | null;
  venue_address: string | null;
  service_style: string;
  host_name: string;
  host_phone: string | null;
  total_cents: number;
  paid_cents: number;
  balance_due_cents: number;
  item_count: number;
  linked_order_id: string | null;
}

interface EventDetail extends EventSummary {
  dietary_notes: string | null;
  notes: string | null;
  equipment_checklist: Array<{ label: string; done: boolean }> | null;
  staff_assigned: Array<{ name: string; role: string; phone?: string }> | null;
  items?: Array<{ id: string; name: string; quantity: number; unit_label: string; unit_price_cents: number }>;
  payments?: Array<{ id: string; amount_cents: number; method: string; milestone: string; created_at: string }>;
}

interface DashboardSummary {
  total: number;
  upcoming14d: number;
  confirmedCount: number;
  contractedTotalCents: number;
  collectedCents: number;
  balanceDueCents: number;
  upcomingGuests: number;
}

let activeEventsCurrency = "USD";
function fmtUsd(cents: number) {
  return formatMoney(cents, activeEventsCurrency);
}

export default function EventsTeamAppPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<"events" | "new" | "catalog">("events");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [currency, setCurrency] = useState("USD");
  activeEventsCurrency = currency;
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Selected Event Detail Drawer
  const [activeEvent, setActiveEvent] = useState<EventDetail | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payMilestone, setPayMilestone] = useState("deposit");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // New Event Form
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState("wedding");
  const [newDate, setNewDate] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
  const [newGuests, setNewGuests] = useState("150");
  const [newPricePerGuest, setNewPricePerGuest] = useState("25");
  const [newHostName, setNewHostName] = useState("");
  const [newHostPhone, setNewHostPhone] = useState("");
  const [newVenue, setNewVenue] = useState("");
  const [newStyle, setNewStyle] = useState("full_theka");
  const [creating, setCreating] = useState(false);

  // Catering Master Catalog
  const [packages, setPackages] = useState<any[]>([]);
  const [venues, setVenues] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3500);
  };

  useEffect(() => {
    try {
      const saved = localStorage.getItem(AUTH_KEY);
      if (saved) setSession(JSON.parse(saved));
    } catch {
      // ignore
    }
  }, []);

  const authFetch = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!session) throw new Error("Not signed in");
      const res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.accessToken}`,
          "x-branch-id": session.branchId,
          ...(init?.headers || {}),
        },
      });
      const json = await res.json();
      if (!json.success) {
        if (res.status === 401) {
          localStorage.removeItem(AUTH_KEY);
          setSession(null);
        }
        throw new Error(json.error?.message || "Request failed");
      }
      return json.data;
    },
    [session],
  );

  const loadEvents = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (search.trim()) qs.set("q", search.trim());
      const [data, br] = await Promise.all([
        authFetch(`/api/events?${qs.toString()}`),
        authFetch("/api/settings/branch").catch(() => null),
      ]);
      if (br?.currency) setCurrency(br.currency);
      setEvents(data?.events || []);
      setSummary(data?.summary || null);
    } catch (err: any) {
      showToast(err?.message || "Failed to load events");
    } finally {
      setLoading(false);
    }
  }, [session, statusFilter, search, authFetch]);

  const loadCatalog = useCallback(async () => {
    if (!session) return;
    try {
      const [pkgs, vns, vnds] = await Promise.all([
        authFetch("/api/catering/packages").catch(() => []),
        authFetch("/api/catering/venues").catch(() => []),
        authFetch("/api/catering/vendors").catch(() => []),
      ]);
      setPackages(Array.isArray(pkgs) ? pkgs : pkgs?.packages || []);
      setVenues(Array.isArray(vns) ? vns : vns?.venues || []);
      setVendors(Array.isArray(vnds) ? vnds : vnds?.vendors || []);
    } catch {
      // ignore
    }
  }, [session, authFetch]);

  useEffect(() => {
    if (session) {
      loadEvents();
      loadCatalog();
    }
  }, [session, loadEvents, loadCatalog]);

  const openDetail = async (id: string) => {
    try {
      const detail = await authFetch(`/api/events/${id}`);
      setActiveEvent(detail);
    } catch (err: any) {
      showToast(err?.message || "Could not load contract detail");
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginErr(null);
    try {
      const res = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error?.message || "Invalid credentials");

      const token = json.data.accessToken;
      let branchId = json.data.user?.branchId || json.data.branches?.[0]?.id || "";
      if (!branchId) {
        const brRes = await fetch(`${API_URL}/api/branches`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const brJson = await brRes.json();
        branchId = brJson?.data?.[0]?.id || "";
      }
      if (!branchId) throw new Error("No branch assigned to this account");

      const next: AuthSession = {
        accessToken: token,
        branchId,
        userName: json.data.user?.name || email.trim(),
        userRole: json.data.user?.role || "staff",
      };
      localStorage.setItem(AUTH_KEY, JSON.stringify(next));
      setSession(next);
    } catch (err: any) {
      setLoginErr(err?.message || "Sign in failed");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleToggleEquipment = async (idx: number) => {
    if (!activeEvent) return;
    const list = [...(activeEvent.equipment_checklist || [])];
    list[idx] = { ...list[idx], done: !list[idx].done };
    setActiveEvent({ ...activeEvent, equipment_checklist: list });
    try {
      await authFetch(`/api/events/${activeEvent.id}`, {
        method: "PATCH",
        body: JSON.stringify({ equipmentChecklist: list }),
      });
    } catch (err: any) {
      showToast(err?.message || "Could not save checklist");
    }
  };

  const handleStatusChange = async (nextStatus: string) => {
    if (!activeEvent) return;
    setBusyAction("status");
    try {
      await authFetch(`/api/events/${activeEvent.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast(`Stage updated to ${nextStatus.replace("_", " ")}`);
      await Promise.all([openDetail(activeEvent.id), loadEvents()]);
    } catch (err: any) {
      showToast(err?.message || "Status update failed");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendWhatsApp = async () => {
    if (!activeEvent) return;
    setBusyAction("wa");
    try {
      await authFetch(`/api/events/${activeEvent.id}/send-whatsapp`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      showToast(`Contract & balance sent to ${activeEvent.host_phone} on WhatsApp!`);
    } catch (err: any) {
      showToast(err?.message || "Add a client phone number first");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendToKitchen = async () => {
    if (!activeEvent) return;
    setBusyAction("kitchen");
    try {
      await authFetch(`/api/events/${activeEvent.id}/send-to-kitchen`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      showToast("Prep order sent straight to Kitchen Pass!");
      await Promise.all([openDetail(activeEvent.id), loadEvents()]);
    } catch (err: any) {
      showToast(err?.message || "Link menu trays first to fire kitchen prep");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEvent) return;
    const cents = Math.round(parseFloat(payAmount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return;
    setBusyAction("pay");
    try {
      await authFetch(`/api/events/${activeEvent.id}/payments`, {
        method: "POST",
        body: JSON.stringify({ amountCents: cents, method: payMethod, milestone: payMilestone }),
      });
      setPayAmount("");
      showToast(`Recorded ${fmtUsd(cents)} payment`);
      await Promise.all([openDetail(activeEvent.id), loadEvents()]);
    } catch (err: any) {
      showToast(err?.message || "Payment failed");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newHostName.trim()) return;
    setCreating(true);
    try {
      await authFetch("/api/events", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          eventType: newType,
          eventDate: new Date(newDate).toISOString(),
          guestCount: Math.max(1, parseInt(newGuests, 10) || 50),
          pricePerGuestCents: Math.round((parseFloat(newPricePerGuest) || 0) * 100),
          hostName: newHostName.trim(),
          hostPhone: newHostPhone.trim() || null,
          venueName: newVenue.trim() || null,
          serviceStyle: newStyle,
          status: "quoted",
        }),
      });
      setNewTitle("");
      setNewHostName("");
      setNewHostPhone("");
      setNewVenue("");
      showToast("New Event Contract created!");
      setTab("events");
      await loadEvents();
    } catch (err: any) {
      showToast(err?.message || "Could not create event");
    } finally {
      setCreating(false);
    }
  };

  // ── STAFF LOGIN SCREEN ──────────────────────────────────────────────────────
  if (!session) {
    return (
      <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] flex items-center justify-center p-6">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded-[32px] bg-white border border-black/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.06)] p-6 space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="h-14 w-14 rounded-2xl bg-[#1d1d1f] text-[#ff6b35] flex items-center justify-center mx-auto">
              <CalendarHeart className="h-7 w-7" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">RestAI Events</h1>
            <p className="text-xs text-[#6e6e73]">
              Sign in with your Events Coordinator or Manager account
            </p>
          </div>

          <div className="space-y-3">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Staff Email"
              required
              className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
              className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
            />
          </div>

          {loginErr && <p className="text-xs text-red-600">{loginErr}</p>}

          <button
            type="submit"
            disabled={loggingIn}
            className="w-full rounded-2xl bg-[#1d1d1f] text-white font-semibold py-3.5 text-sm active:scale-[0.98] transition-transform duration-150"
          >
            {loggingIn ? "Signing in…" : "Sign In to Events Team App"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] pb-24">
      {/* Toast Pill */}
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 rounded-2xl bg-[#1d1d1f] text-white px-4 py-2.5 text-xs font-semibold shadow-xl">
          {toastMsg}
        </div>
      )}

      {/* Translucent Top Header */}
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/80 backdrop-blur-2xl backdrop-saturate-[180%]">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#1d1d1f] text-[#ff6b35] flex items-center justify-center">
              <CalendarHeart className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight leading-tight">RestAI Events Team</h1>
              <p className="text-[11px] text-[#6e6e73]">
                {session.userName} · <span className="capitalize">{session.userRole.replace("_", " ")}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadEvents}
              className="h-9 w-9 rounded-full bg-[#f5f5f7] flex items-center justify-center text-[#1d1d1f]"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={() => {
                localStorage.removeItem(AUTH_KEY);
                setSession(null);
              }}
              className="h-9 w-9 rounded-full bg-[#f5f5f7] flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f]"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-5 space-y-5">
        {/* TAB 1: CONTRACTS PIPELINE */}
        {tab === "events" && (
          <>
            {summary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-white border border-black/[0.06] p-4">
                  <div className="text-[11px] text-[#6e6e73] font-medium">Upcoming (14d)</div>
                  <div className="text-2xl font-bold mt-1 tabular-nums">{summary.upcoming14d}</div>
                </div>
                <div className="rounded-2xl bg-white border border-black/[0.06] p-4">
                  <div className="text-[11px] text-[#6e6e73] font-medium">Guests Booked</div>
                  <div className="text-2xl font-bold mt-1 tabular-nums">{summary.upcomingGuests}</div>
                </div>
                <div className="rounded-2xl bg-white border border-black/[0.06] p-4">
                  <div className="text-[11px] text-[#6e6e73] font-medium">Collected</div>
                  <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
                    {fmtUsd(summary.collectedCents)}
                  </div>
                </div>
                <div className="rounded-2xl bg-white border border-black/[0.06] p-4">
                  <div className="text-[11px] text-[#6e6e73] font-medium">Balance Due</div>
                  <div className="text-2xl font-bold text-[#ff6b35] mt-1 tabular-nums">
                    {fmtUsd(summary.balanceDueCents)}
                  </div>
                </div>
              </div>
            )}

            {/* Search & Stage Filter */}
            <div className="space-y-3">
              <div className="relative">
                <Search className="h-4 w-4 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search wedding, client, phone, venue, or EVT-#..."
                  className="w-full rounded-2xl bg-white border border-black/[0.06] pl-10 pr-4 py-2.5 text-sm"
                />
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {["all", "inquiry", "quoted", "confirmed", "in_prep", "completed"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize ${
                      statusFilter === st ? "bg-[#1d1d1f] text-white" : "bg-white text-[#6e6e73] border border-black/[0.06]"
                    }`}
                  >
                    {st.replace("_", " ")}
                  </button>
                ))}
              </div>
            </div>

            {/* Event Cards */}
            <div className="grid gap-3 sm:grid-cols-2">
              {events.length === 0 ? (
                <div className="sm:col-span-2 rounded-3xl bg-white border border-black/[0.06] p-10 text-center space-y-2">
                  <CalendarHeart className="h-8 w-8 text-[#86868b] mx-auto" />
                  <p className="text-sm font-medium">No events in this stage</p>
                  <button
                    onClick={() => setTab("new")}
                    className="rounded-full bg-[#1d1d1f] text-white px-4 py-2 text-xs font-semibold"
                  >
                    + Book New Event
                  </button>
                </div>
              ) : (
                events.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => openDetail(ev.id)}
                    className="text-left rounded-[22px] bg-white border border-black/[0.06] p-4 space-y-3 shadow-[0_2px_10px_rgba(0,0,0,0.03)] active:scale-[0.985] transition-transform duration-150"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#ff6b35]">
                          {ev.event_number} · {ev.status.replace("_", " ")}
                        </span>
                        <h3 className="text-base font-bold tracking-tight mt-0.5">{ev.title}</h3>
                      </div>
                      <span className="text-sm font-bold tabular-nums">{fmtUsd(ev.total_cents)}</span>
                    </div>

                    <div className="space-y-1 text-xs text-[#6e6e73]">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" />
                        {new Date(ev.event_date).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                        {" · "}
                        <strong className="text-[#1d1d1f]">{ev.guest_count} guests</strong>
                      </div>
                      <div className="flex items-center gap-1.5 truncate">
                        <Users className="h-3.5 w-3.5 shrink-0" />
                        {ev.host_name}
                        {ev.venue_name ? ` · ${ev.venue_name}` : ""}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-black/[0.05] flex items-center justify-between text-xs">
                      <span className="text-emerald-600 font-semibold tabular-nums">
                        Paid: {fmtUsd(ev.paid_cents)}
                      </span>
                      <span className="text-[#ff6b35] font-semibold tabular-nums">
                        Due: {fmtUsd(ev.balance_due_cents)}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </>
        )}

        {/* TAB 2: NEW EVENT BOOKING */}
        {tab === "new" && (
          <form
            onSubmit={handleCreateEvent}
            className="max-w-lg mx-auto rounded-[28px] bg-white border border-black/[0.06] p-5 space-y-4 shadow-[0_4px_20px_rgba(0,0,0,0.04)]"
          >
            <h2 className="text-xl font-bold tracking-tight">Book New Event / Catering Contract</h2>

            <div className="space-y-3">
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Event Title (e.g. Khan Family Walima)"
                required
                className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value)}
                  className="rounded-xl bg-[#f5f5f7] px-3 py-2.5 text-sm"
                >
                  <option value="wedding">Wedding</option>
                  <option value="walima">Walima</option>
                  <option value="mehndi_sangeet">Mehndi / Sangeet</option>
                  <option value="nikkah">Nikkah</option>
                  <option value="corporate">Corporate</option>
                  <option value="birthday">Birthday</option>
                  <option value="catering_drop">Catering Trays Drop</option>
                </select>
                <select
                  value={newStyle}
                  onChange={(e) => setNewStyle(e.target.value)}
                  className="rounded-xl bg-[#f5f5f7] px-3 py-2.5 text-sm"
                >
                  <option value="full_theka">Full Event Contract</option>
                  <option value="live_bbq_tandoor">Live BBQ &amp; Tandoor</option>
                  <option value="buffet_setup">Buffet Setup</option>
                  <option value="drop_off_trays">Drop-Off Trays</option>
                  <option value="in_house_banquet">In-House Banquet</option>
                </select>
              </div>
              <input
                type="datetime-local"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                required
                className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-[#6e6e73] pl-1">Guests</label>
                  <input
                    type="number"
                    min="1"
                    value={newGuests}
                    onChange={(e) => setNewGuests(e.target.value)}
                    className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm mt-0.5"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#6e6e73] pl-1">Price / Guest ({getCurrencySymbol(currency)})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={newPricePerGuest}
                    onChange={(e) => setNewPricePerGuest(e.target.value)}
                    className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm mt-0.5"
                  />
                </div>
              </div>
              <input
                value={newHostName}
                onChange={(e) => setNewHostName(e.target.value)}
                placeholder="Client / Host Full Name"
                required
                className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm"
              />
              <input
                value={newHostPhone}
                onChange={(e) => setNewHostPhone(e.target.value)}
                placeholder="Client WhatsApp Phone (+92300...)"
                className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm"
              />
              <input
                value={newVenue}
                onChange={(e) => setNewVenue(e.target.value)}
                placeholder="Venue / Marquee / Hall Name"
                className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-2xl bg-[#1d1d1f] text-white font-semibold py-3.5 text-sm active:scale-[0.98] transition-transform duration-150"
            >
              {creating ? "Creating Contract…" : "Save Event Contract"}
            </button>
          </form>
        )}

        {/* TAB 3: CATERING MASTER CATALOG */}
        {tab === "catalog" && (
          <div className="space-y-5">
            <section className="rounded-3xl bg-white border border-black/[0.06] p-5 space-y-3">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Package className="h-4 w-4 text-[#ff6b35]" /> Catering Packages ({packages.length})
              </h2>
              {packages.length === 0 ? (
                <p className="text-xs text-[#6e6e73]">No packages configured yet.</p>
              ) : (
                <div className="divide-y divide-black/[0.05]">
                  {packages.map((p: any) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-semibold">{p.name}</div>
                        <div className="text-xs text-[#6e6e73]">Min {p.min_guests} guests</div>
                      </div>
                      <span className="font-bold tabular-nums">{fmtUsd(p.price_per_guest_cents)}/guest</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-3xl bg-white border border-black/[0.06] p-5 space-y-3">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#ff6b35]" /> Partner Venues ({venues.length})
              </h2>
              {venues.length === 0 ? (
                <p className="text-xs text-[#6e6e73]">No venues saved yet.</p>
              ) : (
                <div className="divide-y divide-black/[0.05]">
                  {venues.map((v: any) => (
                    <div key={v.id} className="py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-semibold">{v.name}</div>
                        <div className="text-xs text-[#6e6e73]">{v.address || "Address TBD"}</div>
                      </div>
                      <span className="text-xs font-semibold text-[#6e6e73]">Cap: {v.capacity || "—"}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-3xl bg-white border border-black/[0.06] p-5 space-y-3">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Users className="h-4 w-4 text-[#ff6b35]" /> Catering Crew &amp; Vendors ({vendors.length})
              </h2>
              {vendors.length === 0 ? (
                <p className="text-xs text-[#6e6e73]">No catering crew/vendors added yet.</p>
              ) : (
                <div className="divide-y divide-black/[0.05]">
                  {vendors.map((v: any) => (
                    <div key={v.id} className="py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-semibold">{v.name}</div>
                        <div className="text-xs text-[#6e6e73] capitalize">{v.specialty}</div>
                      </div>
                      {v.phone && (
                        <a href={`tel:${v.phone}`} className="text-xs font-semibold text-emerald-600">
                          {v.phone}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* ON-SITE EVENT BEO & CHECKLIST DRAWER */}
      {activeEvent && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveEvent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-[32px] sm:rounded-[32px] bg-white p-5 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#ff6b35]">
                  {activeEvent.event_number}
                </div>
                <h2 className="text-xl font-bold tracking-tight">{activeEvent.title}</h2>
                <p className="text-xs text-[#6e6e73] mt-0.5">
                  {activeEvent.host_name} {activeEvent.host_phone ? `· ${activeEvent.host_phone}` : ""}
                </p>
              </div>
              <button
                onClick={() => setActiveEvent(null)}
                className="h-8 w-8 rounded-full bg-[#f5f5f7] flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 1-Tap Action Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                disabled={busyAction === "wa"}
                onClick={handleSendWhatsApp}
                className="rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {busyAction === "wa" ? "Sending…" : "Send BEO on WhatsApp"}
              </button>
              <button
                disabled={busyAction === "kitchen" || Boolean(activeEvent.linked_order_id)}
                onClick={handleSendToKitchen}
                className="rounded-xl bg-[#1d1d1f] disabled:opacity-60 text-white py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <ChefHat className="h-3.5 w-3.5" />
                {activeEvent.linked_order_id ? "Kitchen Prep Active ✓" : "Send Prep to Kitchen"}
              </button>
            </div>

            {/* Stage Selector */}
            <div className="flex items-center justify-between rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5">
              <span className="text-xs font-semibold text-[#6e6e73]">Contract Stage</span>
              <select
                value={activeEvent.status}
                onChange={(e) => handleStatusChange(e.target.value)}
                className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold border border-black/[0.08]"
              >
                <option value="inquiry">Inquiry</option>
                <option value="quoted">Quoted</option>
                <option value="confirmed">Confirmed</option>
                <option value="in_prep">In Kitchen Prep</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            {/* Venue & Guest Info */}
            <div className="rounded-2xl border border-black/[0.06] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-[#ff6b35]" />
                <span>{activeEvent.venue_name || "Venue TBD"}</span>
              </div>
              <div className="flex items-center gap-2">
                <Users className="h-3.5 w-3.5 text-[#6e6e73]" />
                <span>
                  <strong>{activeEvent.guest_count} guests</strong> · {activeEvent.service_style.replace(/_/g, " ")}
                </span>
              </div>
              {activeEvent.host_phone && (
                <a href={`tel:${activeEvent.host_phone}`} className="inline-flex items-center gap-1.5 text-emerald-600 font-semibold pt-1">
                  <Phone className="h-3.5 w-3.5" /> Call Client
                </a>
              )}
            </div>

            {/* Live On-Site Equipment Checklist */}
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73]">
                On-Site Setup &amp; Equipment Checklist
              </div>
              <div className="space-y-1.5">
                {(activeEvent.equipment_checklist || []).map((eq, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleToggleEquipment(idx)}
                    className="w-full text-left rounded-xl bg-[#f5f5f7] px-3 py-2.5 flex items-center gap-2.5 text-xs"
                  >
                    {eq.done ? (
                      <CheckSquare className="h-4 w-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-[#86868b] shrink-0" />
                    )}
                    <span className={eq.done ? "line-through text-[#86868b]" : "font-medium"}>{eq.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Payment Ledger & Quick Record Deposit */}
            <form onSubmit={handleRecordPayment} className="rounded-2xl border border-black/[0.06] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold flex items-center gap-1">
                  <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
                  Paid {fmtUsd(activeEvent.paid_cents)} / {fmtUsd(activeEvent.total_cents)}
                </span>
                <span className="font-bold text-[#ff6b35]">Due {fmtUsd(activeEvent.balance_due_cents)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={`Amount (${getCurrencySymbol(currency)})`}
                  className="rounded-xl bg-[#f5f5f7] px-3 py-2 text-xs"
                />
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="rounded-xl bg-[#f5f5f7] px-2 py-2 text-xs"
                >
                  <option value="cash">Cash</option>
                  <option value="transfer">Bank Transfer</option>
                  <option value="card">Card</option>
                  <option value="zelle">Zelle</option>
                </select>
                <select
                  value={payMilestone}
                  onChange={(e) => setPayMilestone(e.target.value)}
                  className="rounded-xl bg-[#f5f5f7] px-2 py-2 text-xs"
                >
                  <option value="deposit">Deposit</option>
                  <option value="installment">Installment</option>
                  <option value="final_balance">Final</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busyAction === "pay" || !payAmount}
                className="w-full rounded-xl bg-emerald-600 text-white py-2 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Record Payment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Floating Bottom 3-Tab Dock */}
      <nav className="fixed bottom-4 inset-x-4 z-40 max-w-sm mx-auto">
        <div className="rounded-[28px] border border-white/70 bg-white/85 backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.12)] grid grid-cols-3 p-1.5">
          {(
            [
              { key: "events", label: "Contracts", icon: CalendarHeart },
              { key: "new", label: "New Event", icon: Plus },
              { key: "catalog", label: "Catalog", icon: Package },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`rounded-2xl py-2 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-transform duration-150 active:scale-[0.94] ${
                  active ? "bg-[#1d1d1f] text-white" : "text-[#6e6e73]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
