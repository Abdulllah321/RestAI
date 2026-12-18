"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { formatMoney } from "../../lib/currency";
import {
  Bike,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  History,
  LogOut,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Power,
  Radio,
  RefreshCw,
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";
const STORAGE_KEY = "restai_rider_id";

interface DeliveryItem {
  name: string;
  quantity: number;
  notes: string | null;
}

interface RiderDelivery {
  id: string;
  orderId: string;
  orderNumber: string;
  orderTotalCents: number;
  status: string;
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  items: DeliveryItem[];
}

interface CompletedDelivery {
  id: string;
  orderNumber: string;
  customerName: string;
  orderTotalCents: number;
  deliveredAt: string | null;
  deliveryAddress: string | null;
}

interface RiderPayload {
  rider: {
    id: string;
    name: string;
    phone: string;
    vehicleType: string;
    vehiclePlate: string | null;
    status: "available" | "on_delivery" | "offline";
    currentLat: number | null;
    currentLng: number | null;
  };
  branch: { name: string; address: string | null; phone: string | null } | null;
  stats?: {
    activeCount: number;
    deliveredToday: number;
    totalDelivered: number;
    todayOrderValueCents: number;
  };
  deliveries: RiderDelivery[];
  history?: CompletedDelivery[];
}

function playNewOrderChime() {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate([200, 100, 200, 100, 300]);
    }
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.3);
    });
  } catch {
    // ignore autoplay restriction
  }
}

export default function RiderMobileAppPage() {
  const params = useParams<{ riderId: string }>();
  const router = useRouter();
  const riderId = params?.riderId;

  const [tab, setTab] = useState<"active" | "map" | "history">("active");
  const [data, setData] = useState<RiderPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gpsActive, setGpsActive] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [togglingDuty, setTogglingDuty] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastPostRef = useRef<number>(0);
  const knownDeliveryIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  useEffect(() => {
    if (riderId && typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, riderId);
    }
  }, [riderId]);

  const loadRider = useCallback(async () => {
    if (!riderId) return;
    try {
      const res = await fetch(`${API_URL}/api/delivery/public/rider/${riderId}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error?.message || "Rider not found");
      const payload: RiderPayload = json.data;
      setData(payload);

      if (payload.rider.currentLat && payload.rider.currentLng) {
        setCoords((prev) => prev || { lat: payload.rider.currentLat!, lng: payload.rider.currentLng! });
      }

      const ids = new Set(payload.deliveries.map((d) => d.id));
      if (!initializedRef.current) {
        knownDeliveryIdsRef.current = ids;
        initializedRef.current = true;
      } else {
        for (const del of payload.deliveries) {
          if (!knownDeliveryIdsRef.current.has(del.id)) {
            playNewOrderChime();
            setNotice(`New Delivery Assigned: #${del.orderNumber} (${del.customerName})`);
            if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
              new Notification(`New Delivery #${del.orderNumber}`, {
                body: `${del.customerName}${del.deliveryAddress ? ` — ${del.deliveryAddress}` : ""}`,
              });
            }
          }
        }
        knownDeliveryIdsRef.current = ids;
      }

      setError(null);
    } catch (err: any) {
      setError(err?.message || "Could not load rider app");
    }
  }, [riderId]);

  useEffect(() => {
    loadRider();
    const t = setInterval(loadRider, 6000);
    return () => clearInterval(t);
  }, [loadRider]);

  const postLocation = useCallback(
    async (lat: number, lng: number) => {
      if (!riderId) return;
      setCoords({ lat, lng });
      try {
        await fetch(`${API_URL}/api/delivery/public/rider/${riderId}/location`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat, lng }),
        });
      } catch {
        // silent retry
      }
    },
    [riderId],
  );

  const toggleLiveGps = () => {
    if (gpsActive) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      watchIdRef.current = null;
      setGpsActive(false);
      setNotice("Live GPS sharing paused");
      return;
    }

    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    if (!navigator.geolocation) {
      setNotice("Browser geolocation unavailable — tap 'Simulate GPS' to test");
      return;
    }

    setGpsActive(true);
    setNotice("Streaming live GPS to customers...");
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - lastPostRef.current < 4000) return;
        lastPostRef.current = now;
        postLocation(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setNotice("GPS permission blocked — tap 'Simulate GPS' to test live map");
        setGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 3000 },
    );
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const simulateGps = async () => {
    const baseLat = coords?.lat ?? 24.8607;
    const baseLng = coords?.lng ?? 67.0011;
    const nextLat = baseLat + (Math.random() - 0.45) * 0.0025;
    const nextLng = baseLng + (Math.random() - 0.45) * 0.0025;
    await postLocation(nextLat, nextLng);
    setNotice(`GPS pin moved to ${nextLat.toFixed(5)}, ${nextLng.toFixed(5)}`);
  };

  const toggleDuty = async () => {
    if (!riderId || !data) return;
    const nextStatus = data.rider.status === "offline" ? "available" : "offline";
    setTogglingDuty(true);
    try {
      await fetch(`${API_URL}/api/delivery/public/rider/${riderId}/availability`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(nextStatus === "available" ? "You are Online & ready for orders" : "You are now Offline");
      await loadRider();
    } finally {
      setTogglingDuty(false);
    }
  };

  const handleLogout = () => {
    if (typeof window !== "undefined") localStorage.removeItem(STORAGE_KEY);
    router.push("/");
  };

  const updateStatus = async (deliveryId: string, status: "picked_up" | "on_the_way" | "delivered") => {
    if (!riderId) return;
    setBusyId(deliveryId);
    try {
      const res = await fetch(`${API_URL}/api/delivery/public/delivery/${deliveryId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          riderId,
          status,
          ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error?.message || "Failed to update");
      setNotice(
        status === "delivered"
          ? "Delivered! Customer notified on WhatsApp & 30-min feedback scheduled."
          : `Status updated to "${status.replace("_", " ")}" & sent to customer on WhatsApp!`,
      );
      await loadRider();
    } catch (err: any) {
      setNotice(err?.message || "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  if (error) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-sm text-center space-y-3">
          <Bike className="h-10 w-10 text-zinc-500 mx-auto" />
          <h1 className="text-lg font-semibold">Rider App Unavailable</h1>
          <p className="text-sm text-zinc-400">{error}</p>
          <button
            onClick={handleLogout}
            className="rounded-xl bg-emerald-500 text-zinc-950 font-semibold px-4 py-2 text-xs"
          >
            Back to Rider Login
          </button>
        </div>
      </div>
    );
  }

  const isOffline = data?.rider.status === "offline";
  const lat = coords?.lat ?? data?.rider.currentLat ?? null;
  const lng = coords?.lng ?? data?.rider.currentLng ?? null;
  const osmUrl =
    lat !== null && lng !== null
      ? `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.01},${lat - 0.008},${lng + 0.01},${lat + 0.008}&layer=mapnik&marker=${lat},${lng}`
      : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-24">
      <header className="sticky top-0 z-20 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur px-4 py-3">
        <div className="max-w-md mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <Bike className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm truncate">{data?.rider.name || "Loading..."}</div>
              <div className="text-[11px] text-zinc-400 truncate">
                {data?.branch?.name || "RestAI Delivery"} ·{" "}
                <span className="capitalize">{data?.rider.vehicleType}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={togglingDuty}
              onClick={toggleDuty}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold border transition ${
                isOffline
                  ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                  : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              }`}
            >
              <Power className="h-3 w-3" />
              {isOffline ? "Offline" : "Online"}
            </button>
            <button
              onClick={handleLogout}
              className="h-8 w-8 rounded-full border border-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white"
              title="Sign Out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {tab === "active" && (
          <>
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radio className={`h-4 w-4 ${gpsActive ? "text-emerald-400 animate-pulse" : "text-zinc-500"}`} />
                  <span className="text-sm font-semibold">Live GPS Broadcast</span>
                </div>
                <span
                  className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                    gpsActive ? "bg-emerald-500/20 text-emerald-300" : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {gpsActive ? "Streaming" : "Paused"}
                </span>
              </div>

              {coords && (
                <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  Pin: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={toggleLiveGps}
                  className={`rounded-xl py-2.5 text-xs font-bold transition ${
                    gpsActive
                      ? "bg-red-500/20 text-red-300 border border-red-500/30"
                      : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                  }`}
                >
                  {gpsActive ? "Pause Live GPS" : "Start Live GPS"}
                </button>
                <button
                  onClick={simulateGps}
                  className="rounded-xl py-2.5 text-xs font-medium border border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-800"
                >
                  Simulate GPS Move
                </button>
              </div>
              {notice && <p className="text-xs text-emerald-400">{notice}</p>}
            </section>

            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Active Deliveries ({data?.deliveries.length || 0})
              </h2>
              <button
                onClick={loadRider}
                className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1"
              >
                <RefreshCw className="h-3 w-3" /> Refresh
              </button>
            </div>

            {!data || data.deliveries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-800 p-8 text-center space-y-2">
                <Package className="h-8 w-8 text-zinc-600 mx-auto" />
                <p className="text-sm font-medium text-zinc-300">No active deliveries right now</p>
                <p className="text-xs text-zinc-500">
                  Keep this screen open — new dispatched orders will ring and appear automatically.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {data.deliveries.map((del) => {
                  const cleanPhone = del.customerPhone?.replace(/\D/g, "") || "";
                  const mapsUrl = del.deliveryAddress
                    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(del.deliveryAddress)}`
                    : null;

                  return (
                    <div
                      key={del.id}
                      className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4 space-y-3.5 shadow-lg"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-base font-bold">Order #{del.orderNumber}</div>
                          <div className="text-sm text-zinc-300 mt-0.5">{del.customerName}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-bold text-emerald-400">
                            {formatMoney(del.orderTotalCents, (data?.branch as any)?.currency)}
                          </div>
                          <span className="inline-block mt-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 capitalize font-medium">
                            {del.status.replace("_", " ")}
                          </span>
                        </div>
                      </div>

                      {del.items && del.items.length > 0 && (
                        <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/90 p-3 space-y-1">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400">
                            Bag Verification ({del.items.reduce((s, i) => s + i.quantity, 0)} items)
                          </div>
                          {del.items.map((it, idx) => (
                            <div key={idx} className="text-xs text-zinc-200 flex items-center gap-1.5">
                              <span className="font-bold text-emerald-400">{it.quantity}×</span>
                              <span>{it.name}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {del.deliveryAddress && (
                        <div className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-3 text-xs text-zinc-300 flex items-start gap-2">
                          <MapPin className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>{del.deliveryAddress}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2">
                        {cleanPhone && (
                          <a
                            href={`tel:+${cleanPhone}`}
                            className="flex items-center justify-center gap-1 rounded-xl border border-zinc-700 bg-zinc-800/70 py-2.5 text-xs font-semibold text-zinc-100"
                          >
                            <Phone className="h-3.5 w-3.5 text-emerald-400" />
                            Call
                          </a>
                        )}
                        {cleanPhone && (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-300"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Chat
                          </a>
                        )}
                        {mapsUrl && (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 py-2.5 text-xs font-semibold text-sky-300"
                          >
                            <Navigation className="h-3.5 w-3.5" />
                            Maps
                          </a>
                        )}
                      </div>

                      <div className="pt-1">
                        {del.status === "assigned" && (
                          <button
                            disabled={busyId === del.id}
                            onClick={() => updateStatus(del.id, "picked_up")}
                            className="w-full rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold py-3.5 text-sm transition"
                          >
                            {busyId === del.id ? "Updating..." : "1. Mark Picked Up from Kitchen"}
                          </button>
                        )}
                        {del.status === "picked_up" && (
                          <button
                            disabled={busyId === del.id}
                            onClick={() => updateStatus(del.id, "on_the_way")}
                            className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold py-3.5 text-sm transition"
                          >
                            {busyId === del.id ? "Updating..." : "2. Start Delivery (On the Way)"}
                          </button>
                        )}
                        {del.status === "on_the_way" && (
                          <button
                            disabled={busyId === del.id}
                            onClick={() => updateStatus(del.id, "delivered")}
                            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold py-3.5 text-sm flex items-center justify-center gap-2 transition"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            {busyId === del.id ? "Completing..." : "3. Mark Delivered"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "map" && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Your Live GPS Pin</h2>
              <button
                onClick={simulateGps}
                className="text-xs px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-200"
              >
                Simulate Move
              </button>
            </div>
            {osmUrl ? (
              <div className="rounded-2xl border border-zinc-800 overflow-hidden bg-zinc-900">
                <iframe title="Rider Live Map" src={osmUrl} className="w-full h-[60vh] border-0" />
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center space-y-3">
                <MapPin className="h-8 w-8 text-zinc-500 mx-auto" />
                <p className="text-sm text-zinc-300">No GPS coordinates yet</p>
                <button
                  onClick={toggleLiveGps}
                  className="rounded-xl bg-emerald-500 text-zinc-950 font-bold px-4 py-2.5 text-xs"
                >
                  Start Live GPS
                </button>
              </div>
            )}
          </section>
        )}

        {tab === "history" && (
          <section className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-center">
                <div className="text-xl font-bold text-emerald-400">{data?.stats?.deliveredToday || 0}</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">Today</div>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-center">
                <div className="text-xl font-bold text-amber-400">
                  {formatMoney(data?.stats?.todayOrderValueCents || 0, (data?.branch as any)?.currency, { trimZeroDecimals: true })}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">Orders Value</div>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-center">
                <div className="text-xl font-bold text-sky-400">{data?.stats?.totalDelivered || 0}</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">All-Time</div>
              </div>
            </div>

            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Completed Deliveries
            </h2>

            {!data?.history || data.history.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-500">
                Completed deliveries will appear here with timestamps and totals.
              </div>
            ) : (
              <div className="space-y-2.5">
                {data.history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>#{h.orderNumber}</span>
                        <span className="text-zinc-400 font-normal truncate">· {h.customerName}</span>
                      </div>
                      {h.deliveredAt && (
                        <div className="text-[11px] text-zinc-500 mt-0.5">
                          Delivered {new Date(h.deliveredAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-bold text-emerald-400 shrink-0 flex items-center">
                      <DollarSign className="h-3.5 w-3.5" />
                      {formatMoney(h.orderTotalCents, (data?.branch as any)?.currency)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="max-w-md mx-auto grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => setTab("active")}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold relative ${
              tab === "active" ? "text-emerald-400" : "text-zinc-500"
            }`}
          >
            <div className="relative">
              <ClipboardList className="h-5 w-5" />
              {(data?.deliveries.length || 0) > 0 && (
                <span className="absolute -top-1.5 -right-2.5 h-4 min-w-4 px-1 rounded-full bg-emerald-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center">
                  {data?.deliveries.length}
                </span>
              )}
            </div>
            Active
          </button>

          <button
            type="button"
            onClick={() => setTab("map")}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
              tab === "map" ? "text-emerald-400" : "text-zinc-500"
            }`}
          >
            <MapIcon className="h-5 w-5" />
            Live Map
          </button>

          <button
            type="button"
            onClick={() => setTab("history")}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
              tab === "history" ? "text-emerald-400" : "text-zinc-500"
            }`}
          >
            <History className="h-5 w-5" />
            History
          </button>
        </div>
      </nav>
    </div>
  );
}
