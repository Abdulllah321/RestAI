"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Bike,
  Copy,
  ExternalLink,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency } from "@/lib/utils";
import { DeliveryZonesTab, RiderCodSettlementsTab } from "./_components/zones-and-cod-tabs";

const CUSTOMER_APP_URL = (process.env.NEXT_PUBLIC_CUSTOMER_APP_URL || "http://localhost:4002").replace(/\/+$/, "");
const RIDER_APP_URL = (process.env.NEXT_PUBLIC_RIDER_APP_URL || "http://localhost:4003").replace(/\/+$/, "");

interface Rider {
  id: string;
  name: string;
  phone: string;
  vehicle_type: string;
  vehicle_plate: string | null;
  status: string;
  current_lat: number | null;
  current_lng: number | null;
  location_updated_at: string | null;
  active_deliveries: number;
}

interface DeliveryRow {
  id: string;
  order_id: string;
  order_number: string;
  order_total_cents: number;
  status: string;
  customer_name: string;
  customer_phone: string | null;
  delivery_address: string | null;
  rider_id: string | null;
  rider_name: string | null;
  rider_phone: string | null;
  rider_vehicle: string | null;
  last_lat: number | null;
  last_lng: number | null;
  updated_at: string;
}

interface UnassignedOrder {
  id: string;
  orderNumber: string;
  type: string;
  status: string;
  totalCents: number;
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  createdAt: string;
}

export default function RidersPage() {
  const [activeTab, setActiveTab] = useState<"dispatch" | "zones" | "cod">("dispatch");
  const [riders, setRiders] = useState<Rider[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [unassigned, setUnassigned] = useState<UnassignedOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicleType, setVehicleType] = useState<"motorbike" | "car" | "bicycle" | "scooter">("motorbike");
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [adding, setAdding] = useState(false);

  const [selectedRiderByOrder, setSelectedRiderByOrder] = useState<Record<string, string>>({});
  const [assigningOrderId, setAssigningOrderId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [ridersRes, activeRes]: any = await Promise.all([
        apiFetch("/api/delivery/riders"),
        apiFetch("/api/delivery/active"),
      ]);
      setRiders(Array.isArray(ridersRes) ? ridersRes : ridersRes?.data || []);
      const activeData = activeRes?.deliveries ? activeRes : activeRes?.data;
      setDeliveries(activeData?.deliveries || []);
      setUnassigned(activeData?.unassignedOrders || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load riders & deliveries");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const id = setInterval(loadData, 10000);
    return () => clearInterval(id);
  }, [loadData]);

  const handleAddRider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      toast.error("Rider name and phone are required");
      return;
    }
    setAdding(true);
    try {
      await apiFetch("/api/delivery/riders", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          vehicleType,
          vehiclePlate: vehiclePlate.trim() || null,
        }),
      });
      toast.success(`Added rider ${name.trim()}`);
      setName("");
      setPhone("");
      setVehiclePlate("");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not add rider");
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteRider = async (rider: Rider) => {
    if (!confirm(`Remove rider ${rider.name}?`)) return;
    try {
      await apiFetch(`/api/delivery/riders/${rider.id}`, { method: "DELETE" });
      toast.success("Rider removed");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not remove rider");
    }
  };

  const handleAssign = async (order: UnassignedOrder) => {
    const riderId = selectedRiderByOrder[order.id] || riders[0]?.id;
    if (!riderId) {
      toast.error("Add a rider first before dispatching");
      return;
    }
    setAssigningOrderId(order.id);
    try {
      const res: any = await apiFetch("/api/delivery/assign", {
        method: "POST",
        body: JSON.stringify({
          orderId: order.id,
          riderId,
          customerPhone: order.customerPhone || undefined,
          deliveryAddress: order.deliveryAddress || undefined,
        }),
      });
      toast.success(
        res?.whatsappSent || res?.data?.whatsappSent
          ? `Rider dispatched! Live tracking link sent to customer on WhatsApp.`
          : `Rider dispatched to Order #${order.orderNumber}`,
      );
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Dispatch failed");
    } finally {
      setAssigningOrderId(null);
    }
  };

  const copyUrl = (fullUrl: string, label: string) => {
    navigator.clipboard.writeText(fullUrl);
    toast.success(`${label} copied: ${fullUrl}`);
  };

  const statusBadge = (status: string) => {
    switch (status) {
      case "available":
      case "delivered":
        return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
      case "on_delivery":
      case "on_the_way":
        return "bg-amber-500/15 text-amber-400 border-amber-500/30";
      case "picked_up":
      case "assigned":
        return "bg-sky-500/15 text-sky-400 border-sky-500/30";
      default:
        return "bg-muted text-muted-foreground border-border";
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bike className="h-6 w-6 text-emerald-500" />
            Riders & Live Delivery Dispatch
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage delivery riders, dispatch orders with 1 click, and stream live GPS updates to customers on WhatsApp.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadData}>
          <RefreshCw className="h-4 w-4 mr-1.5" />
          Refresh
        </Button>
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex rounded-lg border bg-muted/40 p-1">
        {(
          [
            { key: "dispatch", label: "Dispatch & Riders" },
            { key: "zones", label: "Delivery Zones & Fees" },
            { key: "cod", label: "COD Cash Settlements" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === t.key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === "zones" ? (
        <DeliveryZonesTab />
      ) : activeTab === "cod" ? (
        <RiderCodSettlementsTab />
      ) : (
      <>
      {/* Add Rider Form + Riders Roster */}
      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleAddRider}
          className="rounded-xl border bg-card p-5 space-y-3 h-fit"
        >
          <h2 className="font-semibold text-base flex items-center gap-2">
            <Plus className="h-4 w-4 text-emerald-500" />
            Add Delivery Rider
          </h2>
          <div>
            <label className="text-xs text-muted-foreground">Rider Full Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Bilal Ahmed"
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Phone / WhatsApp</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+92 300 1234567"
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground">Vehicle</label>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as any)}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                <option value="motorbike">Motorbike</option>
                <option value="scooter">Scooter</option>
                <option value="car">Car</option>
                <option value="bicycle">Bicycle</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Plate (optional)</label>
              <input
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
                placeholder="KHI-4821"
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={adding}>
            {adding ? "Adding..." : "Save Rider & Generate App Link"}
          </Button>
        </form>

        <div className="lg:col-span-2 rounded-xl border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-base">Active Riders ({riders.length})</h2>
            <span className="text-xs text-muted-foreground">
              Share each rider&apos;s personal mobile link — no app store download needed
            </span>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading riders...</p>
          ) : riders.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center border border-dashed rounded-lg">
              No riders added yet. Add your first rider on the left to start dispatching!
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {riders.map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg border bg-background/50 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold flex items-center gap-2">
                        {r.name}
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full border capitalize ${statusBadge(r.status)}`}
                        >
                          {r.status.replace("_", " ")}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                        <Phone className="h-3 w-3" /> {r.phone} · <span className="capitalize">{r.vehicle_type}</span>
                        {r.vehicle_plate ? ` (${r.vehicle_plate})` : ""}
                      </div>
                      {r.current_lat && r.current_lng && (
                        <div className="text-[11px] text-emerald-500 mt-1 flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          GPS Live ({r.current_lat.toFixed(4)}, {r.current_lng.toFixed(4)})
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteRider(r)}
                      className="text-muted-foreground hover:text-destructive p-1"
                      title="Remove rider"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 text-xs h-8"
                      onClick={() => copyUrl(`${RIDER_APP_URL}/${r.id}`, "Rider App link")}
                    >
                      <Copy className="h-3 w-3 mr-1" />
                      Copy Rider Link
                    </Button>
                    <a
                      href={`${RIDER_APP_URL}/${r.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center justify-center rounded-md border px-2.5 text-xs hover:bg-muted"
                      title="Open Rider App"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Unassigned Delivery / Takeout Orders Ready for Dispatch */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <Send className="h-4 w-4 text-amber-500" />
            Ready to Dispatch ({unassigned.length})
          </h2>
          <span className="text-xs text-muted-foreground">
            Assigning a rider sends their name, phone &amp; live GPS tracker link to the customer&apos;s WhatsApp
          </span>
        </div>

        {unassigned.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center border border-dashed rounded-lg">
            No unassigned delivery or takeout orders right now.
          </p>
        ) : (
          <div className="space-y-2.5">
            {unassigned.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 bg-background/40"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-sm flex items-center gap-2">
                    <span>#{ord.orderNumber}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-muted capitalize">{ord.type}</span>
                    <span className="text-emerald-500 font-medium">{formatCurrency(ord.totalCents)}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {ord.customerName}
                    {ord.customerPhone ? ` · +${ord.customerPhone}` : ""}
                    {ord.deliveryAddress ? ` · 📍 ${ord.deliveryAddress}` : ""}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={selectedRiderByOrder[ord.id] || riders[0]?.id || ""}
                    onChange={(e) =>
                      setSelectedRiderByOrder((prev) => ({ ...prev, [ord.id]: e.target.value }))
                    }
                    className="rounded-lg border bg-background px-3 py-1.5 text-sm"
                  >
                    {riders.length === 0 ? (
                      <option value="">No riders available</option>
                    ) : (
                      riders.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.status.replace("_", " ")})
                        </option>
                      ))
                    )}
                  </select>
                  <Button
                    size="sm"
                    disabled={riders.length === 0 || assigningOrderId === ord.id}
                    onClick={() => handleAssign(ord)}
                  >
                    <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                    {assigningOrderId === ord.id ? "Dispatching..." : "Dispatch Rider"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live & Recent Deliveries */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <h2 className="font-semibold text-base">Live &amp; Recent Deliveries ({deliveries.length})</h2>
        {deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">No deliveries dispatched yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="pb-2 pr-3">Order</th>
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Rider</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3">GPS</th>
                  <th className="pb-2 text-right">Customer Tracker</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {deliveries.map((d) => (
                  <tr key={d.id} className="hover:bg-muted/30">
                    <td className="py-3 pr-3 font-medium">
                      #{d.order_number}
                      <div className="text-xs text-muted-foreground">{formatCurrency(d.order_total_cents)}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <div>{d.customer_name}</div>
                      <div className="text-xs text-muted-foreground truncate max-w-[200px]">
                        {d.delivery_address || d.customer_phone || "—"}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div>{d.rider_name || "Unassigned"}</div>
                      <div className="text-xs text-muted-foreground">{d.rider_phone || ""}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full border capitalize ${statusBadge(d.status)}`}
                      >
                        {d.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-xs">
                      {d.last_lat && d.last_lng ? (
                        <span className="text-emerald-500">
                          {d.last_lat.toFixed(4)}, {d.last_lng.toFixed(4)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Waiting for GPS</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => copyUrl(`${CUSTOMER_APP_URL}/track/${d.order_id}`, "Live tracking link")}
                        >
                          <Copy className="h-3 w-3 mr-1" /> Copy
                        </Button>
                        <a
                          href={`${CUSTOMER_APP_URL}/track/${d.order_id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-7 items-center rounded-md border px-2 text-xs hover:bg-muted"
                        >
                          Track <ExternalLink className="h-3 w-3 ml-1" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}
