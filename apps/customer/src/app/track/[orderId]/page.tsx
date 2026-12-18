"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { formatMoney } from "../../../lib/currency";
import { PaymentSlipCard } from "../../_components/payment-slip-card";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  MapPin,
  Phone,
  Star,
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";

interface TrackPayload {
  order: {
    id: string;
    orderNumber: string;
    status: string;
    type: string;
    customerName: string | null;
    totalCents: number;
    createdAt: string;
  };
  eta?: {
    prepMin: number;
    minMinutes: number;
    maxMinutes: number;
    bottleneckItem: { name: string; prepMin: number } | null;
    summaryText: string;
    estimatedArrivalIso: string;
  };
  branch: { id: string; name: string; address: string | null; phone: string | null } | null;
  items: Array<{ id: string; name: string; quantity: number; unitPriceCents: number; notes: string | null }>;
  delivery: {
    id: string;
    status: string;
    deliveryAddress: string | null;
    lastLat: number | null;
    lastLng: number | null;
    updatedAt: string;
  } | null;
  rider: {
    id: string;
    name: string;
    phone: string;
    vehicleType: string;
    vehiclePlate: string | null;
    currentLat: number | null;
    currentLng: number | null;
  } | null;
}

const STEPS = [
  { key: "kitchen", label: "Preparing", icon: ChefHat },
  { key: "assigned", label: "Rider Assigned", icon: Bike },
  { key: "on_the_way", label: "On the Way", icon: MapPin },
  { key: "delivered", label: "Delivered", icon: CheckCircle2 },
];

function computeStageIndex(data: TrackPayload): number {
  const delStatus = data.delivery?.status;
  if (delStatus === "delivered" || data.order.status === "completed") return 3;
  if (delStatus === "on_the_way") return 2;
  if (delStatus === "assigned" || delStatus === "picked_up") return 1;
  return 0;
}

export default function LiveOrderTrackerPage() {
  const params = useParams<{ orderId: string }>();
  const orderId = params?.orderId;

  const [data, setData] = useState<TrackPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTrack = useCallback(async () => {
    if (!orderId) return;
    try {
      const res = await fetch(`${API_URL}/api/delivery/public/track/${orderId}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error?.message || "Order not found");
      setData(json.data);
      setError(null);
    } catch (err: any) {
      setError(err?.message || "Unable to load live order status");
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    loadTrack();
    const es = new EventSource(`${API_URL}/api/delivery/public/track/${orderId}/stream`);
    es.addEventListener("snapshot", (ev: MessageEvent) => {
      try {
        setData(JSON.parse(ev.data));
        setError(null);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [orderId, loadTrack]);

  if (error) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="text-center space-y-2 max-w-sm">
          <Clock className="h-10 w-10 text-zinc-500 mx-auto" />
          <h1 className="text-lg font-semibold">Order Not Found</h1>
          <p className="text-sm text-zinc-400">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
        Loading live tracker...
      </div>
    );
  }

  const stageIdx = computeStageIndex(data);
  const lat = data.delivery?.lastLat ?? data.rider?.currentLat ?? null;
  const lng = data.delivery?.lastLng ?? data.rider?.currentLng ?? null;

  const osmUrl =
    lat !== null && lng !== null
      ? `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.008},${lat - 0.006},${lng + 0.008},${lat + 0.006}&layer=mapnik&marker=${lat},${lng}`
      : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-14">
      <header className="border-b border-zinc-800 bg-zinc-950/90 backdrop-blur px-4 py-4">
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wider text-emerald-400 font-semibold">
              Live Order Tracker
            </div>
            <h1 className="text-lg font-bold mt-0.5">
              {data.branch?.name || "RestAI"} · #{data.order.orderNumber}
            </h1>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            Auto-updating
          </span>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        {/* Dish-Aware Live ETA Banner */}
        {data.eta && stageIdx < 3 && (
          <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs text-emerald-300/90 font-medium">
                  Estimated {data.order.type === "delivery" ? "Delivery" : "Pickup Ready"} Time
                </div>
                <div className="text-base font-bold text-white">
                  {stageIdx === 2
                    ? "Arriving in ~10–15 min"
                    : `~${data.eta.minMinutes}–${data.eta.maxMinutes} min`}
                </div>
                <div className="text-[11px] text-zinc-300">
                  {data.eta.bottleneckItem && data.eta.bottleneckItem.prepMin >= 15
                    ? `${data.eta.bottleneckItem.name} cooked fresh (~${data.eta.prepMin} min prep)`
                    : `Quick kitchen prep (~${data.eta.prepMin} min)`}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4-Step Progress Bar */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              const active = idx <= stageIdx;
              const current = idx === stageIdx;
              return (
                <div key={step.key} className="flex flex-col items-center text-center gap-1.5">
                  <div
                    className={`h-10 w-10 rounded-full flex items-center justify-center border transition ${
                      current
                        ? "bg-emerald-500 text-zinc-950 border-emerald-400 shadow-lg shadow-emerald-500/25"
                        : active
                          ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                          : "bg-zinc-900 text-zinc-500 border-zinc-800"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className={`text-[11px] font-medium ${active ? "text-zinc-100" : "text-zinc-500"}`}>
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Live OpenStreetMap Rider Pin */}
        {osmUrl ? (
          <section className="rounded-2xl border border-zinc-800 overflow-hidden bg-zinc-900">
            <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-xs">
              <span className="font-medium flex items-center gap-1.5 text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                Rider Live GPS Location
              </span>
              <a
                href={`https://www.google.com/maps?q=${lat},${lng}`}
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 hover:underline"
              >
                Open in Maps ↗
              </a>
            </div>
            <iframe
              title="Rider Live Map"
              src={osmUrl}
              className="w-full h-64 border-0"
              loading="lazy"
            />
          </section>
        ) : (
          <section className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-5 text-center space-y-1.5">
            <MapPin className="h-6 w-6 text-zinc-500 mx-auto" />
            <p className="text-sm font-medium text-zinc-300">
              {stageIdx === 0
                ? "Your food is being freshly prepared in our kitchen"
                : "Waiting for rider GPS signal..."}
            </p>
            <p className="text-xs text-zinc-500">
              Live map pin will appear automatically as soon as your rider begins moving.
            </p>
          </section>
        )}

        {/* Rider Info Card */}
        {data.rider && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center">
                <Bike className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold">{data.rider.name}</div>
                <div className="text-xs text-zinc-400 capitalize">
                  {data.rider.vehicleType}
                  {data.rider.vehiclePlate ? ` · ${data.rider.vehiclePlate}` : ""}
                </div>
              </div>
            </div>
            <a
              href={`tel:${data.rider.phone}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold px-3.5 py-2 text-xs"
            >
              <Phone className="h-3.5 w-3.5" />
              Call Rider
            </a>
          </section>
        )}

        {/* Order Receipt Summary */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="uppercase tracking-wider font-semibold">Order Summary</span>
            <span className="capitalize">{data.order.type}</span>
          </div>
          <div className="divide-y divide-zinc-800/80 text-sm">
            {data.items.map((it) => (
              <div key={it.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-emerald-400 mr-1.5">{it.quantity}×</span>
                  <span>{it.name}</span>
                  {it.notes && <div className="text-xs text-zinc-500">{it.notes}</div>}
                </div>
                <span className="text-zinc-300">{formatMoney(it.unitPriceCents * it.quantity, (data.branch as any)?.currency)}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-zinc-800 flex items-center justify-between font-bold">
            <span>Total</span>
            <span className="text-emerald-400">{formatMoney(data.order.totalCents, (data.branch as any)?.currency)}</span>
          </div>
        </section>

        <PaymentSlipCard
          orderId={data.order.id}
          orderTotalCents={data.order.totalCents}
          currency={(data.branch as any)?.currency}
          customerName={data.order.customerName}
          variant="dark"
        />

        {/* Post-Order Feedback CTA */}
        <Link
          href={`/feedback/${data.order.id}`}
          className="w-full flex items-center justify-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 py-3.5 text-sm font-semibold text-amber-300 transition"
        >
          <Star className="h-4 w-4" />
          Rate Your Meal &amp; Delivery Experience
        </Link>
      </main>
    </div>
  );
}
