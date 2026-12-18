"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Banknote,
  Building2,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  Phone,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency, getActiveCurrencySymbol } from "@/lib/utils";
import { useInventoryItems } from "@/hooks/use-inventory";

interface Supplier {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  category: string;
  payment_terms: string;
  opening_balance_cents: number;
  poCount: number;
  totalPurchasedCents: number;
  totalPaidCents: number;
  balancePayableCents: number;
}

interface PoItem {
  id: string;
  inventory_item_id: string | null;
  item_name: string;
  unit: string;
  quantity_ordered: string;
  quantity_received: string;
  unit_cost_cents: number;
  line_total_cents: number;
}

interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  status: "draft" | "ordered" | "received" | "cancelled";
  order_date: string;
  expected_date: string | null;
  received_at: string | null;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  paid_cents: number;
  payment_status: "unpaid" | "partial" | "paid";
  voucher_number: string | null;
  notes: string | null;
  items: PoItem[];
}

interface SupplierPayment {
  id: string;
  supplier_name: string;
  po_number: string | null;
  amount_cents: number;
  method: string;
  reference: string | null;
  voucher_number: string | null;
  paid_at: string;
}

const CATEGORIES = [
  "Meat & Poultry",
  "Produce & Vegetables",
  "Spices & Dry Goods",
  "Dairy",
  "Beverages",
  "Packaging",
  "Gas & Fuel",
  "General",
];

const TERMS = ["Cash", "Net 7", "Net 15", "Net 30", "On Delivery"];

export default function ProcurementPage() {
  const sym = getActiveCurrencySymbol();
  const [tab, setTab] = useState<"orders" | "suppliers" | "payments">("orders");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [summary, setSummary] = useState({ openCount: 0, receivedCount: 0, receivedThisMonthCents: 0, unpaidCents: 0 });
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data: invData } = useInventoryItems();
  const invItems: Array<{ id: string; name: string; unit: string; cost_per_unit: number }> = Array.isArray(invData)
    ? invData
    : (invData as any)?.items || [];

  // Supplier form
  const [supName, setSupName] = useState("");
  const [supContact, setSupContact] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supCat, setSupCat] = useState("Meat & Poultry");
  const [supTerms, setSupTerms] = useState("Cash");
  const [supOpening, setSupOpening] = useState("0");
  const [savingSup, setSavingSup] = useState(false);

  // PO Builder
  const [showPoForm, setShowPoForm] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poExpected, setPoExpected] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [poLines, setPoLines] = useState<
    Array<{ inventoryItemId: string; itemName: string; unit: string; quantity: string; unitCost: string }>
  >([{ inventoryItemId: "", itemName: "", unit: "kg", quantity: "1", unitCost: "" }]);
  const [savingPo, setSavingPo] = useState(false);

  // Payment modal
  const [payTarget, setPayTarget] = useState<{ supplierId: string; supplierName: string; poId?: string; defaultCents: number } | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "bank" | "transfer" | "cheque" | "other">("cash");
  const [payRef, setPayRef] = useState("");
  const [savingPay, setSavingPay] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sups, poRes, pays] = await Promise.all([
        apiFetch<Supplier[]>("/api/procurement/suppliers"),
        apiFetch<{ summary: typeof summary; orders: PurchaseOrder[] }>(`/api/procurement/orders?status=${statusFilter}`),
        apiFetch<SupplierPayment[]>("/api/procurement/payments"),
      ]);
      setSuppliers(Array.isArray(sups) ? sups : []);
      setOrders(poRes?.orders || []);
      if (poRes?.summary) setSummary(poRes.summary);
      setPayments(Array.isArray(pays) ? pays : []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load procurement data");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    setSavingSup(true);
    try {
      await apiFetch("/api/procurement/suppliers", {
        method: "POST",
        body: JSON.stringify({
          name: supName.trim(),
          contactName: supContact.trim() || null,
          phone: supPhone.trim() || null,
          category: supCat,
          paymentTerms: supTerms,
          openingBalanceCents: Math.round((parseFloat(supOpening) || 0) * 100),
        }),
      });
      toast.success(`Added supplier "${supName.trim()}"`);
      setSupName("");
      setSupContact("");
      setSupPhone("");
      setSupOpening("0");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not add supplier");
    } finally {
      setSavingSup(false);
    }
  };

  const handleDeleteSupplier = async (s: Supplier) => {
    if (!confirm(`Delete supplier "${s.name}"?`)) return;
    try {
      await apiFetch(`/api/procurement/suppliers/${s.id}`, { method: "DELETE" });
      toast.success("Supplier deleted");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not delete supplier");
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    const supplierId = poSupplierId || suppliers[0]?.id;
    if (!supplierId) {
      toast.error("Add a supplier first");
      return;
    }
    const validLines = poLines
      .filter((l) => l.itemName.trim() && parseFloat(l.quantity) > 0)
      .map((l) => ({
        inventoryItemId: l.inventoryItemId || null,
        itemName: l.itemName.trim(),
        unit: l.unit || "kg",
        quantity: parseFloat(l.quantity),
        unitCostCents: Math.max(0, Math.round((parseFloat(l.unitCost) || 0) * 100)),
      }));
    if (validLines.length === 0) {
      toast.error("Add at least one item line");
      return;
    }
    setSavingPo(true);
    try {
      const created = await apiFetch<PurchaseOrder>("/api/procurement/orders", {
        method: "POST",
        body: JSON.stringify({
          supplierId,
          expectedDate: poExpected || null,
          notes: poNotes.trim() || null,
          status: "ordered",
          items: validLines,
        }),
      });
      toast.success(`Created Purchase Order ${created.po_number}`);
      setShowPoForm(false);
      setPoLines([{ inventoryItemId: "", itemName: "", unit: "kg", quantity: "1", unitCost: "" }]);
      setPoNotes("");
      setPoExpected("");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not create PO");
    } finally {
      setSavingPo(false);
    }
  };

  const handleReceivePo = async (po: PurchaseOrder) => {
    if (!confirm(`Receive all items for ${po.po_number} (${formatCurrency(po.total_cents)})? This adds quantities to Inventory stock and generates a pending Finance JV.`)) {
      return;
    }
    setBusyId(po.id);
    try {
      const res = await apiFetch<{ stockUpdatedCount: number; voucherNumber: string | null }>(
        `/api/procurement/orders/${po.id}/receive`,
        { method: "POST" },
      );
      toast.success(
        res.voucherNumber
          ? `Received ${po.po_number}! Updated ${res.stockUpdatedCount} stock items & created Finance JV ${res.voucherNumber} (Pending Approval).`
          : `Received ${po.po_number}! Updated ${res.stockUpdatedCount} stock items.`,
      );
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not receive stock");
    } finally {
      setBusyId(null);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const cents = Math.round((parseFloat(payAmount) || 0) * 100);
    if (cents <= 0) {
      toast.error("Enter a valid payment amount");
      return;
    }
    setSavingPay(true);
    try {
      const res = await apiFetch<SupplierPayment>("/api/procurement/payments", {
        method: "POST",
        body: JSON.stringify({
          supplierId: payTarget.supplierId,
          poId: payTarget.poId || null,
          amountCents: cents,
          method: payMethod,
          reference: payRef.trim() || null,
        }),
      });
      toast.success(
        res.voucher_number
          ? `Paid ${formatCurrency(cents)} to ${payTarget.supplierName}! Created Finance PV ${res.voucher_number} (Pending Approval).`
          : `Paid ${formatCurrency(cents)} to ${payTarget.supplierName}!`,
      );
      setPayTarget(null);
      setPayAmount("");
      setPayRef("");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Payment failed");
    } finally {
      setSavingPay(false);
    }
  };

  const poDraftTotalCents = poLines.reduce(
    (s, l) => s + Math.round((parseFloat(l.quantity) || 0) * (parseFloat(l.unitCost) || 0) * 100),
    0,
  );
  const totalPayableAll = suppliers.reduce((s, sup) => s + Math.max(0, sup.balancePayableCents), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShoppingCart className="h-6 w-6 text-emerald-500" />
            Purchases, Suppliers &amp; Stock-In (GRN)
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage raw-material vendors, issue Purchase Orders, receive stock straight into Inventory, and auto-generate Finance JV/PV vouchers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/finance/vouchers" className="text-xs text-emerald-500 hover:underline mr-1">
            Finance Vouchers →
          </Link>
          <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setTab("orders");
              setShowPoForm(true);
              if (!poSupplierId && suppliers[0]) setPoSupplierId(suppliers[0].id);
            }}
          >
            <Plus className="h-4 w-4 mr-1.5" />
            New Purchase Order
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Open POs</span>
            <ClipboardList className="h-4 w-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold tabular-nums mt-1">{summary.openCount}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Total Suppliers</span>
            <Building2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold tabular-nums mt-1">{suppliers.length}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Purchased This Month</span>
            <Truck className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">
            {formatCurrency(summary.receivedThisMonthCents)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Total Payable (Udhaar)</span>
            <Banknote className="h-4 w-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1">
            {formatCurrency(totalPayableAll)}
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex rounded-lg border bg-muted/40 p-1">
        {(
          [
            { key: "orders", label: `Purchase Orders (${orders.length})` },
            { key: "suppliers", label: `Suppliers & AP (${suppliers.length})` },
            { key: "payments", label: `Payments (${payments.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === t.key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Purchase Orders */}
      {tab === "orders" && (
        <div className="space-y-5">
          {showPoForm && (
            <form onSubmit={handleCreatePo} className="rounded-xl border border-emerald-500/30 bg-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-base">Create Purchase Order</h2>
                <button type="button" onClick={() => setShowPoForm(false)} className="p-1 text-muted-foreground hover:text-foreground">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {suppliers.length === 0 ? (
                <p className="text-xs text-amber-400">
                  No suppliers yet. Switch to the <strong>Suppliers &amp; AP</strong> tab to add your first vendor.
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="text-xs text-muted-foreground">Supplier</label>
                      <select
                        value={poSupplierId || suppliers[0]?.id || ""}
                        onChange={(e) => setPoSupplierId(e.target.value)}
                        className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                      >
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.category})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Expected Delivery (optional)</label>
                      <input
                        type="date"
                        value={poExpected}
                        onChange={(e) => setPoExpected(e.target.value)}
                        className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Notes (optional)</label>
                      <input
                        value={poNotes}
                        onChange={(e) => setPoNotes(e.target.value)}
                        placeholder="Invoice #, delivery instructions..."
                        className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">Items</div>
                    {poLines.map((line, idx) => (
                      <div key={idx} className="grid gap-2 sm:grid-cols-12 items-center">
                        <select
                          value={line.inventoryItemId}
                          onChange={(e) => {
                            const id = e.target.value;
                            const found = invItems.find((x) => x.id === id);
                            setPoLines((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      inventoryItemId: id,
                                      itemName: found ? found.name : row.itemName,
                                      unit: found ? found.unit : row.unit,
                                      unitCost: found && found.cost_per_unit ? (found.cost_per_unit / 100).toFixed(2) : row.unitCost,
                                    }
                                  : row,
                              ),
                            );
                          }}
                          className="sm:col-span-4 rounded-lg border bg-background px-2.5 py-2 text-xs"
                        >
                          <option value="">Custom item (not linked)</option>
                          {invItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} ({it.unit})
                            </option>
                          ))}
                        </select>
                        <input
                          value={line.itemName}
                          onChange={(e) =>
                            setPoLines((prev) => prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)))
                          }
                          placeholder="Item name (e.g. Chicken)"
                          className="sm:col-span-3 rounded-lg border bg-background px-2.5 py-2 text-xs"
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={line.quantity}
                          onChange={(e) =>
                            setPoLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                          }
                          placeholder="Qty"
                          className="sm:col-span-2 rounded-lg border bg-background px-2.5 py-2 text-xs font-mono"
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={line.unitCost}
                          onChange={(e) =>
                            setPoLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unitCost: e.target.value } : r)))
                          }
                          placeholder={`Cost/${line.unit} (${sym})`}
                          className="sm:col-span-2 rounded-lg border bg-background px-2.5 py-2 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setPoLines((prev) => prev.filter((_, i) => i !== idx))}
                          disabled={poLines.length === 1}
                          className="sm:col-span-1 text-muted-foreground hover:text-destructive disabled:opacity-30 justify-self-center"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setPoLines((prev) => [...prev, { inventoryItemId: "", itemName: "", unit: "kg", quantity: "1", unitCost: "" }])
                      }
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Item Row
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t">
                    <div className="text-sm font-semibold">
                      PO Total: <span className="font-mono text-emerald-400">{formatCurrency(poDraftTotalCents)}</span>
                    </div>
                    <Button type="submit" disabled={savingPo}>
                      {savingPo ? "Creating..." : "Create Purchase Order"}
                    </Button>
                  </div>
                </>
              )}
            </form>
          )}

          <div className="rounded-xl border bg-card p-5 space-y-4">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
              {(["all", "ordered", "received", "draft", "cancelled"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-md px-3 py-1 capitalize font-medium ${
                    statusFilter === s ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            {orders.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                No purchase orders found. Click <strong>New Purchase Order</strong> to create one.
              </p>
            ) : (
              <div className="space-y-3">
                {orders.map((po) => {
                  const due = Math.max(0, po.total_cents - po.paid_cents);
                  return (
                    <div key={po.id} className="rounded-xl border bg-background/50 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm font-mono">{po.po_number}</span>
                            <span className="text-sm font-medium">· {po.supplier_name}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase border ${
                                po.status === "received"
                                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                  : po.status === "ordered"
                                    ? "bg-sky-500/15 text-sky-400 border-sky-500/30"
                                    : po.status === "cancelled"
                                      ? "bg-red-500/15 text-red-400 border-red-500/30"
                                      : "bg-muted text-muted-foreground border-border"
                              }`}
                            >
                              {po.status}
                            </span>
                            {po.voucher_number && (
                              <Link href="/finance/vouchers" className="text-[11px] font-mono text-emerald-400 hover:underline">
                                {po.voucher_number}
                              </Link>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {new Date(po.order_date).toLocaleDateString()} · {po.items.length} item{po.items.length === 1 ? "" : "s"}
                            {po.expected_date ? ` · Expected ${new Date(po.expected_date).toLocaleDateString()}` : ""}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="text-base font-bold font-mono tabular-nums">{formatCurrency(po.total_cents)}</div>
                          {po.status === "received" && (
                            <div className={`text-[11px] font-medium ${due === 0 ? "text-emerald-400" : "text-amber-400"}`}>
                              {due === 0 ? "Paid in full" : `Due: ${formatCurrency(due)}`}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {po.items.map((it) => (
                          <span key={it.id} className="rounded-md border bg-muted/40 px-2 py-0.5 text-muted-foreground">
                            {parseFloat(it.quantity_ordered)} {it.unit} {it.item_name} @ {formatCurrency(it.unit_cost_cents)}
                          </span>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
                        {(po.status === "ordered" || po.status === "draft") && (
                          <Button
                            size="sm"
                            disabled={busyId === po.id}
                            onClick={() => handleReceivePo(po)}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
                          >
                            <PackageCheck className="h-3.5 w-3.5 mr-1.5" />
                            Receive Stock (GRN)
                          </Button>
                        )}
                        {po.status === "received" && due > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPayTarget({ supplierId: po.supplier_id, supplierName: po.supplier_name, poId: po.id, defaultCents: due });
                              setPayAmount((due / 100).toFixed(2));
                            }}
                            className="text-xs"
                          >
                            <Banknote className="h-3.5 w-3.5 mr-1.5 text-amber-400" />
                            Pay Supplier
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Suppliers */}
      {tab === "suppliers" && (
        <div className="grid gap-6 lg:grid-cols-3 items-start">
          <form onSubmit={handleAddSupplier} className="rounded-xl border bg-card p-5 space-y-3">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Plus className="h-4 w-4 text-emerald-500" />
              Add Supplier / Vendor
            </h2>
            <div>
              <label className="text-xs text-muted-foreground">Supplier Name</label>
              <input value={supName} onChange={(e) => setSupName(e.target.value)} required placeholder="e.g. Al-Madina Poultry" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Contact Person</label>
                <input value={supContact} onChange={(e) => setSupContact(e.target.value)} placeholder="Haji Tariq" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Phone</label>
                <input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="0300-1234567" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Category</label>
                <select value={supCat} onChange={(e) => setSupCat(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Payment Terms</label>
                <select value={supTerms} onChange={(e) => setSupTerms(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                  {TERMS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Opening Payable Balance ({sym})</label>
              <input type="number" step="0.01" value={supOpening} onChange={(e) => setSupOpening(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
            </div>
            <Button type="submit" className="w-full" disabled={savingSup}>
              {savingSup ? "Saving..." : "Save Supplier"}
            </Button>
          </form>

          <div className="lg:col-span-2 grid gap-3 sm:grid-cols-2">
            {suppliers.length === 0 ? (
              <p className="sm:col-span-2 py-10 text-center text-sm text-muted-foreground border border-dashed rounded-xl">
                No suppliers added yet.
              </p>
            ) : (
              suppliers.map((s) => (
                <div key={s.id} className="rounded-xl border bg-card p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm">{s.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {s.category} · {s.payment_terms}
                      </div>
                      {s.phone && (
                        <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                          <Phone className="h-3 w-3" /> {s.phone} {s.contact_name ? `(${s.contact_name})` : ""}
                        </div>
                      )}
                    </div>
                    <button onClick={() => handleDeleteSupplier(s)} className="text-muted-foreground hover:text-destructive p-1">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/30 p-2.5 text-[11px]">
                    <div>
                      <div className="text-muted-foreground">Purchased</div>
                      <div className="font-mono font-semibold">{formatCurrency(s.totalPurchasedCents)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Paid</div>
                      <div className="font-mono font-semibold text-emerald-400">{formatCurrency(s.totalPaidCents)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Payable</div>
                      <div className={`font-mono font-bold ${s.balancePayableCents > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                        {formatCurrency(s.balancePayableCents)}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 text-xs h-8"
                      onClick={() => {
                        setPayTarget({ supplierId: s.id, supplierName: s.name, defaultCents: Math.max(0, s.balancePayableCents) });
                        setPayAmount((Math.max(0, s.balancePayableCents) / 100).toFixed(2));
                      }}
                    >
                      <Banknote className="h-3 w-3 mr-1" /> Pay
                    </Button>
                    <Button
                      size="sm"
                      className="flex-1 text-xs h-8"
                      onClick={() => {
                        setPoSupplierId(s.id);
                        setShowPoForm(true);
                        setTab("orders");
                      }}
                    >
                      <Plus className="h-3 w-3 mr-1" /> New PO
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Supplier Payments */}
      {tab === "payments" && (
        <div className="rounded-xl border bg-card p-5">
          {payments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No supplier payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="pb-2">Date</th>
                    <th className="pb-2">Supplier</th>
                    <th className="pb-2">PO #</th>
                    <th className="pb-2">Method / Ref</th>
                    <th className="pb-2">Finance Voucher</th>
                    <th className="pb-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2">{new Date(p.paid_at).toLocaleString()}</td>
                      <td className="py-2 font-semibold">{p.supplier_name}</td>
                      <td className="py-2 font-mono">{p.po_number || "—"}</td>
                      <td className="py-2 capitalize">{p.method}{p.reference ? ` · ${p.reference}` : ""}</td>
                      <td className="py-2 font-mono text-emerald-400">{p.voucher_number || "—"}</td>
                      <td className="py-2 text-right font-mono font-bold tabular-nums">{formatCurrency(p.amount_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Record Supplier Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPayTarget(null)}>
          <form
            onSubmit={handleRecordPayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border bg-card p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Pay Supplier — {payTarget.supplierName}</h3>
              <button type="button" onClick={() => setPayTarget(null)} className="p-1 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Amount ({sym})</label>
              <input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="transfer">IBFT / Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Reference (optional)</label>
                <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Cheque / TID" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Automatically creates a balanced <strong>Payment Voucher (PV)</strong> in Finance (Pending Approval) when Accounts Payable &amp; Cash/Bank accounts exist in your COA.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={savingPay} className="bg-emerald-600 hover:bg-emerald-500 text-white">
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                {savingPay ? "Recording..." : "Record Payment & PV"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
