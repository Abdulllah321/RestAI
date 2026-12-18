"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency } from "@/lib/utils";

interface SlipRow {
  id: string;
  order_id: string;
  order_number: string;
  order_total_cents: number;
  customer_name: string;
  provider: string;
  sender_phone: string | null;
  transaction_ref: string | null;
  amount_cents: number;
  image_data_url: string;
  status: "pending" | "verified" | "rejected";
  review_note: string | null;
  created_at: string;
}

interface PaymentAccount {
  id: string;
  provider: "jazzcash" | "easypaisa" | "sadapay" | "nayapay" | "ibft" | "bank_transfer" | "other";
  title: string;
  accountNumber: string;
  bankName: string;
  iban: string;
  isActive: boolean;
}

const PROVIDERS = [
  { value: "jazzcash", label: "JazzCash" },
  { value: "easypaisa", label: "EasyPaisa" },
  { value: "sadapay", label: "SadaPay" },
  { value: "nayapay", label: "NayaPay" },
  { value: "ibft", label: "Bank IBFT" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "other", label: "Other" },
] as const;

export function PaymentSlipsTab({
  canVerify,
  canManageAccounts,
  onVerified,
  onPendingCountChange,
}: {
  canVerify: boolean;
  canManageAccounts: boolean;
  onVerified?: () => void;
  onPendingCountChange?: (count: number) => void;
}) {
  const [status, setStatus] = useState<"pending" | "verified" | "rejected" | "all">("pending");
  const [slips, setSlips] = useState<SlipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<SlipRow | null>(null);

  // Receiving accounts
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [showAddAcc, setShowAddAcc] = useState(false);
  const [accProvider, setAccProvider] = useState<PaymentAccount["provider"]>("jazzcash");
  const [accTitle, setAccTitle] = useState("");
  const [accNumber, setAccNumber] = useState("");
  const [accBank, setAccBank] = useState("");
  const [accIban, setAccIban] = useState("");
  const [savingAcc, setSavingAcc] = useState(false);

  const loadSlips = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ pendingCount: number; slips: SlipRow[] }>(
        `/api/payment-slips?status=${status}`,
      );
      setSlips(data?.slips || []);
      onPendingCountChange?.(data?.pendingCount || 0);
    } catch (err: any) {
      toast.error(err?.message || "Could not load payment slips");
    } finally {
      setLoading(false);
    }
  }, [status, onPendingCountChange]);

  const loadAccounts = useCallback(async () => {
    try {
      const data = await apiFetch<PaymentAccount[]>("/api/payment-slips/accounts");
      setAccounts(Array.isArray(data) ? data : []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadSlips();
  }, [loadSlips]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleVerify = async (slip: SlipRow) => {
    if (!confirm(`Verify ${slip.provider.toUpperCase()} payment of ${formatCurrency(slip.amount_cents)} for Order #${slip.order_number}?`)) {
      return;
    }
    setBusyId(slip.id);
    try {
      await apiFetch(`/api/payment-slips/${slip.id}/verify`, {
        method: "POST",
        body: JSON.stringify({ note: "Verified by cashier" }),
      });
      toast.success(`Verified ${formatCurrency(slip.amount_cents)} for #${slip.order_number}! Customer notified on WhatsApp.`);
      setLightbox(null);
      await loadSlips();
      onVerified?.();
    } catch (err: any) {
      toast.error(err?.message || "Verification failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (slip: SlipRow) => {
    const reason = prompt(`Reason for rejecting slip on Order #${slip.order_number}:`, "Screenshot unclear / amount mismatch");
    if (!reason || reason.trim().length < 2) return;
    setBusyId(slip.id);
    try {
      await apiFetch(`/api/payment-slips/${slip.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      toast.success(`Rejected slip for #${slip.order_number}. Customer notified to re-upload.`);
      setLightbox(null);
      await loadSlips();
    } catch (err: any) {
      toast.error(err?.message || "Rejection failed");
    } finally {
      setBusyId(null);
    }
  };

  const saveAccounts = async (next: PaymentAccount[]) => {
    setSavingAcc(true);
    try {
      const saved = await apiFetch<PaymentAccount[]>("/api/payment-slips/accounts", {
        method: "PUT",
        body: JSON.stringify({ accounts: next }),
      });
      setAccounts(Array.isArray(saved) ? saved : next);
      toast.success("Receiving accounts updated");
    } catch (err: any) {
      toast.error(err?.message || "Could not save accounts");
    } finally {
      setSavingAcc(false);
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accTitle.trim() || !accNumber.trim()) {
      toast.error("Account title and number are required");
      return;
    }
    const next: PaymentAccount[] = [
      ...accounts,
      {
        id: crypto.randomUUID(),
        provider: accProvider,
        title: accTitle.trim(),
        accountNumber: accNumber.trim(),
        bankName: accBank.trim(),
        iban: accIban.trim(),
        isActive: true,
      },
    ];
    await saveAccounts(next);
    setAccTitle("");
    setAccNumber("");
    setAccBank("");
    setAccIban("");
    setShowAddAcc(false);
  };

  const handleRemoveAccount = async (id: string) => {
    if (!confirm("Remove this receiving account?")) return;
    await saveAccounts(accounts.filter((a) => a.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* Receiving Accounts Manager */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-emerald-500" />
              Receiving Accounts (Shown to Customers)
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Add your JazzCash, EasyPaisa, SadaPay, NayaPay, or Bank IBFT details so customers can copy them and upload their payment screenshot.
            </p>
          </div>
          {canManageAccounts && (
            <Button size="sm" variant="outline" onClick={() => setShowAddAcc((v) => !v)}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              {showAddAcc ? "Close" : "Add Account"}
            </Button>
          )}
        </div>

        {showAddAcc && (
          <form onSubmit={handleAddAccount} className="rounded-lg border bg-muted/20 p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="text-[11px] text-muted-foreground">Provider</label>
              <select
                value={accProvider}
                onChange={(e) => setAccProvider(e.target.value as PaymentAccount["provider"])}
                className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-xs"
              >
                {PROVIDERS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">Account Title</label>
              <input
                value={accTitle}
                onChange={(e) => setAccTitle(e.target.value)}
                placeholder="e.g. RestAI Kitchen Pvt"
                className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">Account / Wallet #</label>
              <input
                value={accNumber}
                onChange={(e) => setAccNumber(e.target.value)}
                placeholder="0300-1234567"
                className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">Bank / IBAN (optional)</label>
              <input
                value={accBank}
                onChange={(e) => setAccBank(e.target.value)}
                placeholder="Meezan Bank"
                className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-xs"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" size="sm" className="w-full" disabled={savingAcc}>
                {savingAcc ? "Saving..." : "Save Account"}
              </Button>
            </div>
          </form>
        )}

        {accounts.length === 0 ? (
          <p className="text-xs text-muted-foreground border border-dashed rounded-lg py-4 text-center">
            No receiving accounts configured yet. Customers can still upload slips, or click <strong>Add Account</strong> above to show your JazzCash / EasyPaisa / Bank details.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.map((acc) => (
              <div key={acc.id} className="rounded-lg border bg-background/50 p-3 flex items-start justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold capitalize text-emerald-400">
                    {acc.provider.replace("_", " ")} {acc.bankName ? `· ${acc.bankName}` : ""}
                  </div>
                  <div className="text-muted-foreground">{acc.title}</div>
                  <div className="font-mono font-medium mt-0.5">{acc.accountNumber}</div>
                  {acc.iban && <div className="font-mono text-[10px] text-muted-foreground truncate">{acc.iban}</div>}
                </div>
                {canManageAccounts && (
                  <button
                    type="button"
                    onClick={() => handleRemoveAccount(acc.id)}
                    className="text-muted-foreground hover:text-destructive p-1"
                    title="Remove account"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Slips Queue */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border bg-muted/40 p-1 text-xs">
            {(["pending", "verified", "rejected", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`rounded-md px-3 py-1.5 capitalize font-semibold transition ${
                  status === s ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={loadSlips} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">Loading payment slips...</div>
        ) : slips.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
            No {status === "all" ? "" : status} payment slips right now.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {slips.map((slip) => (
              <div key={slip.id} className="rounded-xl border bg-background/50 overflow-hidden flex flex-col">
                <button
                  type="button"
                  onClick={() => setLightbox(slip)}
                  className="relative h-44 w-full bg-muted/40 group overflow-hidden"
                >
                  <img
                    src={slip.image_data_url}
                    alt={`Slip for #${slip.order_number}`}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <span className="absolute bottom-2 right-2 rounded-full bg-black/70 text-white px-2.5 py-1 text-[10px] font-medium inline-flex items-center gap-1">
                    <Eye className="h-3 w-3" /> Zoom
                  </span>
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">#{slip.order_number}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide inline-flex items-center gap-1 border ${
                          slip.status === "verified"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : slip.status === "rejected"
                              ? "bg-red-500/15 text-red-400 border-red-500/30"
                              : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                        }`}
                      >
                        {slip.status === "verified" && <CheckCircle2 className="h-3 w-3" />}
                        {slip.status === "pending" && <Clock className="h-3 w-3" />}
                        {slip.status === "rejected" && <XCircle className="h-3 w-3" />}
                        {slip.status}
                      </span>
                    </div>
                    <div className="text-lg font-bold font-mono tabular-nums text-emerald-400">
                      {formatCurrency(slip.amount_cents)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {slip.customer_name} · <span className="uppercase">{slip.provider}</span>
                      {slip.transaction_ref ? ` · Ref: ${slip.transaction_ref}` : ""}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {new Date(slip.created_at).toLocaleString()}
                    </div>
                    {slip.review_note && (
                      <div className="text-[11px] text-muted-foreground italic pt-1">
                        Note: {slip.review_note}
                      </div>
                    )}
                  </div>

                  {slip.status === "pending" && canVerify && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t">
                      <Button
                        size="sm"
                        disabled={busyId === slip.id}
                        onClick={() => handleVerify(slip)}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Verify
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === slip.id}
                        onClick={() => handleReject(slip)}
                        className="text-destructive border-destructive/30 hover:bg-destructive/10 text-xs"
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1" />
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Full-size Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="max-w-2xl w-full rounded-2xl border bg-card overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <div className="text-sm font-semibold">
                Order #{lightbox.order_number} · {formatCurrency(lightbox.amount_cents)} ({lightbox.provider.toUpperCase()})
              </div>
              <button type="button" onClick={() => setLightbox(null)} className="p-1 rounded hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 bg-black flex items-center justify-center max-h-[70vh] overflow-auto">
              <img src={lightbox.image_data_url} alt="Full payment slip" className="max-h-[65vh] object-contain rounded" />
            </div>
            {lightbox.status === "pending" && canVerify && (
              <div className="flex items-center justify-end gap-2 px-4 py-3 border-t">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === lightbox.id}
                  onClick={() => handleReject(lightbox)}
                  className="text-destructive"
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  disabled={busyId === lightbox.id}
                  onClick={() => handleVerify(lightbox)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  Verify &amp; Mark Paid
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
