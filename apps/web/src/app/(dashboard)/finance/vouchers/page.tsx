"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Plus, Printer, Trash2, XCircle } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { getActiveCurrencySymbol } from "@/lib/utils";
import {
  FinanceSectionHeader,
  fmtMoney,
  printVoucher,
  type AccountRow,
  type VoucherRow,
} from "../_components/finance-shared";

export default function FinanceVouchersPage() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showBuilder, setShowBuilder] = useState(false);

  const [vType, setVType] = useState<"JV" | "PV" | "RV">("PV");
  const [vDate, setVDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [vRef, setVRef] = useState("");
  const [vNarration, setVNarration] = useState("");
  const [lines, setLines] = useState([
    { accountId: "", description: "", partyName: "", debit: "", credit: "" },
    { accountId: "", description: "", partyName: "", debit: "", credit: "" },
  ]);

  const loadData = useCallback(async () => {
    try {
      const [accs, vchs] = await Promise.all([
        apiFetch<AccountRow[]>("/api/finance/accounts"),
        apiFetch<VoucherRow[]>(`/api/finance/vouchers?type=${typeFilter}&status=${statusFilter}`),
      ]);
      setAccounts(accs || []);
      setVouchers(vchs || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load vouchers");
    }
  }, [typeFilter, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const leafAccounts = useMemo(() => accounts.filter((a) => !a.is_group), [accounts]);

  const totals = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const l of lines) {
      dr += Math.round((parseFloat(l.debit) || 0) * 100);
      cr += Math.round((parseFloat(l.credit) || 0) * 100);
    }
    return { dr, cr, balanced: dr > 0 && dr === cr };
  }, [lines]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totals.balanced) {
      toast.error("Total Debits must equal Total Credits");
      return;
    }
    try {
      await apiFetch("/api/finance/vouchers", {
        method: "POST",
        body: JSON.stringify({
          voucherType: vType,
          voucherDate: vDate,
          status: "pending_approval",
          reference: vRef.trim() || null,
          narration: vNarration.trim(),
          lines: lines
            .filter((l) => l.accountId && ((parseFloat(l.debit) || 0) > 0 || (parseFloat(l.credit) || 0) > 0))
            .map((l) => ({
              accountId: l.accountId,
              description: l.description.trim() || null,
              partyName: l.partyName.trim() || null,
              debitCents: Math.round((parseFloat(l.debit) || 0) * 100),
              creditCents: Math.round((parseFloat(l.credit) || 0) * 100),
            })),
        }),
      });
      toast.success(`${vType} Voucher saved as Pending Approval — approve it to post to GL!`);
      setVRef("");
      setVNarration("");
      setLines([
        { accountId: "", description: "", partyName: "", debit: "", credit: "" },
        { accountId: "", description: "", partyName: "", debit: "", credit: "" },
      ]);
      setShowBuilder(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not create voucher");
    }
  };

  const handleApprove = async (v: VoucherRow) => {
    try {
      await apiFetch(`/api/finance/vouchers/${v.id}/approve`, { method: "POST" });
      toast.success(`Voucher ${v.voucher_number} approved & posted to GL!`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Approval failed");
    }
  };

  const handleVoid = async (v: VoucherRow) => {
    if (!confirm(`Void ${v.voucher_number}? Posted vouchers generate an automatic reversing JV.`)) return;
    try {
      await apiFetch(`/api/finance/vouchers/${v.id}/void`, { method: "POST" });
      toast.success(`Voucher ${v.voucher_number} voided`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Void failed");
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="Vouchers (JV / PV / RV)"
        subtitle="Create balanced Journal, Payment & Receipt Vouchers. Every entry posts to the General Ledger strictly after approval."
        actions={
          <Button onClick={() => setShowBuilder((s) => !s)}>
            <Plus className="h-4 w-4 mr-1.5" /> {showBuilder ? "Close Form" : "Create New Voucher"}
          </Button>
        }
      />

      {showBuilder && (
        <form onSubmit={handleCreate} className="rounded-2xl border bg-card p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-base">New Balanced Voucher</h2>
            <span
              className={`text-xs font-semibold px-3 py-1 rounded-full tabular-nums ${
                totals.balanced ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"
              }`}
            >
              Debits {fmtMoney(totals.dr)} · Credits {fmtMoney(totals.cr)}{" "}
              {totals.balanced ? "✓ Balanced" : "— Unbalanced"}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <select
              value={vType}
              onChange={(e) => setVType(e.target.value as any)}
              className="rounded-lg border bg-background px-3 py-2 text-sm"
            >
              <option value="PV">PV — Payment Voucher</option>
              <option value="RV">RV — Receipt Voucher</option>
              <option value="JV">JV — Journal Voucher</option>
            </select>
            <input
              type="date"
              value={vDate}
              onChange={(e) => setVDate(e.target.value)}
              className="rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <input
              value={vRef}
              onChange={(e) => setVRef(e.target.value)}
              placeholder="Reference / Bill / Cheque #"
              className="rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <input
              value={vNarration}
              onChange={(e) => setVNarration(e.target.value)}
              placeholder="Narration (required)"
              required
              className="rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-2">
            {lines.map((l, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12 items-center">
                <select
                  value={l.accountId}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], accountId: e.target.value };
                    setLines(next);
                  }}
                  className="sm:col-span-4 rounded-lg border bg-background px-2.5 py-2 text-xs"
                >
                  <option value="">Select leaf account...</option>
                  {leafAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
                <input
                  value={l.description}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setLines(next);
                  }}
                  placeholder="Line narration"
                  className="sm:col-span-3 rounded-lg border bg-background px-2.5 py-2 text-xs"
                />
                <input
                  value={l.partyName}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], partyName: e.target.value };
                    setLines(next);
                  }}
                  placeholder="Vendor / Client"
                  className="sm:col-span-2 rounded-lg border bg-background px-2.5 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={l.debit}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], debit: e.target.value, credit: "" };
                    setLines(next);
                  }}
                  placeholder={`Debit ${getActiveCurrencySymbol()}`}
                  className="sm:col-span-1 rounded-lg border bg-background px-2 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={l.credit}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], credit: e.target.value, debit: "" };
                    setLines(next);
                  }}
                  placeholder={`Credit ${getActiveCurrencySymbol()}`}
                  className="sm:col-span-1 rounded-lg border bg-background px-2 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setLines((p) => (p.length > 2 ? p.filter((_, i) => i !== idx) : p))}
                  className="sm:col-span-1 text-muted-foreground hover:text-destructive flex justify-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setLines((p) => [...p, { accountId: "", description: "", partyName: "", debit: "", credit: "" }])
              }
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Add Line
            </Button>
            <Button type="submit" disabled={!totals.balanced}>
              Save Voucher (Pending Approval)
            </Button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {["all", "RV", "PV", "JV"].map((t) => (
            <button
              key={t}
              onClick={() => setTypeFilter(t)}
              className={`rounded-full px-3.5 py-1 text-xs font-semibold ${
                typeFilter === t ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
              }`}
            >
              {t === "all" ? "All Types" : t}
            </button>
          ))}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border bg-background px-3 py-1.5 text-xs"
        >
          <option value="all">All Statuses</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="approved">Approved (Posted in GL)</option>
          <option value="draft">Draft</option>
          <option value="voided">Voided</option>
        </select>
      </div>

      {/* Voucher Register */}
      <div className="space-y-3">
        {vouchers.length === 0 ? (
          <div className="rounded-2xl border border-dashed p-12 text-center text-sm text-muted-foreground">
            No vouchers found in this filter.
          </div>
        ) : (
          vouchers.map((v) => (
            <div key={v.id} className="rounded-2xl border bg-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-bold">{v.voucher_type}</span>
                  <span className="font-bold text-sm">{v.voucher_number}</span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(v.voucher_date).toLocaleDateString()}
                  </span>
                  <span
                    className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold capitalize ${
                      v.status === "approved"
                        ? "bg-emerald-500/15 text-emerald-500"
                        : v.status === "voided"
                          ? "bg-red-500/15 text-red-500"
                          : "bg-amber-500/15 text-amber-500"
                    }`}
                  >
                    {v.status.replace("_", " ")}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => printVoucher(v)}>
                    <Printer className="h-3 w-3 mr-1" /> Print
                  </Button>
                  {v.status !== "approved" && v.status !== "voided" && (
                    <Button
                      size="sm"
                      className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
                      onClick={() => handleApprove(v)}
                    >
                      <CheckCircle2 className="h-3 w-3 mr-1" /> Approve &amp; Post
                    </Button>
                  )}
                  {v.status !== "voided" && (
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleVoid(v)}>
                      <XCircle className="h-3 w-3 mr-1" /> Void
                    </Button>
                  )}
                </div>
              </div>

              <p className="text-xs text-muted-foreground">{v.narration}</p>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="pb-1.5">Account</th>
                      <th className="pb-1.5">Description / Party</th>
                      <th className="pb-1.5 text-right">Debit</th>
                      <th className="pb-1.5 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {v.lines.map((l) => (
                      <tr key={l.id}>
                        <td className="py-1.5 font-medium">
                          <span className="font-mono text-muted-foreground mr-1.5">{l.account_code}</span>
                          {l.account_name}
                        </td>
                        <td className="py-1.5 text-muted-foreground">
                          {l.description || "—"}
                          {l.party_name ? ` (${l.party_name})` : ""}
                        </td>
                        <td className="py-1.5 text-right font-mono tabular-nums">
                          {l.debit_cents ? fmtMoney(l.debit_cents) : "—"}
                        </td>
                        <td className="py-1.5 text-right font-mono tabular-nums">
                          {l.credit_cents ? fmtMoney(l.credit_cents) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
