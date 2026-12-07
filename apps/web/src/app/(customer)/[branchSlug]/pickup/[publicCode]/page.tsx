"use client";

import { use, useEffect, useState } from "react";
import { ChefHat, CheckCircle2, Clock } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";

interface PickupTicket {
  id: string;
  orderNumber: string;
  type: string;
  label: string | null;
  createdAt: string;
}

interface PickupBoardData {
  branch: { id: string; name: string; slug: string };
  preparing: PickupTicket[];
  ready: PickupTicket[];
}

export default function PickupBoardPage({
  params,
}: {
  params: Promise<{ branchSlug: string; publicCode: string }>;
}) {
  const { publicCode } = use(params);
  const [data, setData] = useState<PickupBoardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`${API_URL}/api/customer/pickup-board/${publicCode}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.success) {
          setError(json.error?.message || "Pickup board not found");
          return;
        }
        setData(json.data);
        setError(null);
      } catch {
        if (active) setError("Unable to reach server");
      }
    };
    void load();
    const id = setInterval(() => void load(), 8000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [publicCode]);

  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
        <div className="text-center space-y-2">
          <p className="text-xl font-bold">{error}</p>
          <p className="text-sm text-zinc-400">Check the pickup display link and try again.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50 p-6 md:p-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400">
            Order Pickup Status
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">
            {data?.branch.name || "Loading..."}
          </h1>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm text-zinc-300">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
          Live Updates
        </div>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">Preparing</h2>
              <p className="text-xs text-zinc-400">In the kitchen now</p>
            </div>
          </div>

          {(!data || data.preparing.length === 0) ? (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-zinc-800 text-zinc-500">
              <span className="flex items-center gap-2 text-sm">
                <Clock className="h-4 w-4" />
                No orders currently preparing
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {data.preparing.map((o) => (
                <div
                  key={o.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 text-center"
                >
                  <p className="font-mono text-2xl font-extrabold tracking-tight text-amber-300">
                    #{o.orderNumber}
                  </p>
                  {o.label && (
                    <p className="mt-1 truncate text-xs font-medium text-zinc-400">{o.label}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-6">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-emerald-300">Ready for Pickup</h2>
              <p className="text-xs text-emerald-400/80">Please collect at the counter</p>
            </div>
          </div>

          {(!data || data.ready.length === 0) ? (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-emerald-500/20 text-zinc-500">
              <span className="text-sm">Orders ready for pickup will appear here</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {data.ready.map((o) => (
                <div
                  key={o.id}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-center shadow-sm"
                >
                  <p className="font-mono text-3xl font-extrabold tracking-tight text-emerald-300">
                    #{o.orderNumber}
                  </p>
                  {o.label && (
                    <p className="mt-1 truncate text-xs font-semibold text-emerald-100">
                      {o.label}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
