"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CheckCircle2,
  CheckSquare,
  RefreshCw,
  Save,
  Square,
  Scale,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { getActiveCurrencySymbol } from "@/lib/utils";
import { FinanceSectionHeader, fmtMoney } from "../_components/finance-shared";

interface RecAccount {
  id: string;
  code: string;
  name: string;
  sub_type: string | null;
  opening_balance_cents: number;
}

interface RecEntry {
  id: string;
  voucherId: string;
  voucherNumber: string;
  voucherType: string;
  voucherDate: string;
  reference: string | null;
  narration: string;
  description: string | null;
  partyName: string | null;
  debitCents: number;
  creditCents: number;
  isReconciled: boolean;
  reconciledAt: string | null;
}

interface RecHistory {
  id: string;
  statement_date: string;
  statement_balance_cents: number;
  cleared_balance_cents: number;
  difference_cents: number;
  cleared_count: number;
  notes: string | null;
  created_at: string;
}

interface RecPayload {
  accounts: RecAccount[];
  account: RecAccount | null;
  openingBalanceCents: number;
  bookBalanceCents: number;
  clearedBalanceCents: number;
  unreconciledCount: number;
  reconciledCount: number;
  entries: RecEntry[];
  history: RecHistory[];
}

export default function BankReconciliationPage() {
  const sym = getActiveCurrencySymbol();
  const [accountId, setAccountId] = useState("");
  const [data, setData] = useState<RecPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "unreconciled" | "reconciled">("all");
  const [toggling, setToggling] = useState(false);

  const [statementDate, setStatementDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statementBalance, setStatementBalance] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (targetAccId = accountId) => {
    setLoading(true);
    try {
      const qs = targetAccId ? `?accountId=${encodeURIComponent(targetAccId)}` : "";
      const res = await apiFetch<RecPayload>(`/api/finance/reconciliation${qs}`);
      setData(res);
      if (!targetAccId && res?.account?.id) {
        setAccountId(res.account.id);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load reconciliation data");
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleLines = async (lineIds: string[], reconciled: boolean) => {
    if (lineIds.length === 0) return;
    setToggling(true);
    try {
      await apiFetch("/api/finance/reconciliation/toggle", {
        method: "POST",
        body: JSON.stringify({ lineIds, reconciled }),
      });
      await loadData(accountId);
    } catch (err: any) {
      toast.error(err?.message || "Could not update entry");
    } finally {
      setToggling(false);
    }
  };

  const handleFinalize = async () => {
    if (!data?.account) return;
    if (statementBalance.trim() === "") {
      toast.error("Enter the ending balance from your bank or POS statement first");
      return;
    }
    const stmtCents = Math.round((parseFloat(statementBalance) || 0) * 100);
    setSaving(true);
    try {
      const saved = await apiFetch<RecHistory>("/api/finance/reconciliation/finalize", {
        method: "POST",
        body: JSON.stringify({
          accountId: data.account.id,
          statementDate,
          statementBalanceCents: stmtCents,
          notes: notes.trim() || null,
        }),
      });
      if (saved.difference_cents === 0) {
        toast.success(`Reconciliation saved — ${data.account.name} is 100% balanced!`);
      } else {
        toast.info(`Reconciliation snapshot saved with difference of ${fmtMoney(saved.difference_cents)}.`);
      }
      setNotes("");
      await loadData(data.account.id);
    } catch (err: any) {
      toast.error(err?.message || "Could not save reconciliation");
    } finally {
      setSaving(false);
    }
  };

  const visibleEntries = useMemo(() => {
    const list = data?.entries || [];
    if (filter === "reconciled") return list.filter((e) => e.isReconciled);
    if (filter === "unreconciled") return list.filter((e) => !e.isReconciled);
    return list;
  }, [data, filter]);

  const stmtCents = statementBalance.trim() === "" ? null : Math.round((parseFloat(statementBalance) || 0) * 100);
  const diffCents = stmtCents !== null && data ? stmtCents - data.clearedBalanceCents : null;

  return (
    <div className="space-y-6">
      <FinanceSectionHeader
        title="Bank & Cash Reconciliation"
        subtitle="Match approved General Ledger voucher lines against your bank statement or card-machine settlement sheet."
        actions={
          <Button variant="outline" size="sm" onClick={() => loadData(accountId)} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {!loading && (!data || data.accounts.length === 0) ? (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center space-y-2">
          <Scale className="h-8 w-8 text-muted-foreground mx-auto" />
          <p className="text-sm font-medium">No cash or bank accounts found</p>
          <p className="text-xs text-muted-foreground">
            Create or seed your Chart of Accounts first in{" "}
            <Link href="/finance/coa" className="text-emerald-500 hover:underline">
              Chart of Accounts
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          {/* Statement Controls */}
          <div className="rounded-xl border bg-card p-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <div>
              <label className="text-xs text-muted-foreground">Bank / Cash / Merchant Account</label>
              <select
                value={accountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  void loadData(e.target.value);
                }}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                {(data?.accounts || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Statement Date</label>
              <input
                type="date"
                value={statementDate}
                onChange={(e) => setStatementDate(e.target.value)}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Statement Ending Balance ({sym})</label>
              <input
                type="number"
                step="0.01"
                value={statementBalance}
                onChange={(e) => setStatementBalance(e.target.value)}
                placeholder="Enter bank balance"
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <Button onClick={handleFinalize} disabled={saving || !data?.account} className="w-full">
              <Save className="h-4 w-4 mr-1.5" />
              {saving ? "Saving..." : "Save Reconciliation"}
            </Button>
          </div>

          {/* 4-Card Live Balance Strip */}
          {data && (
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border bg-card p-4">
                <div className="text-xs text-muted-foreground">Statement Balance</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">
                  {stmtCents !== null ? fmtMoney(stmtCents) : "—"}
                </div>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <div className="text-xs text-muted-foreground">Cleared Balance ({data.reconciledCount})</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
                  {fmtMoney(data.clearedBalanceCents)}
                </div>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <div className="text-xs text-muted-foreground">Difference</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    diffCents === null
                      ? ""
                      : diffCents === 0
                        ? "text-emerald-400"
                        : "text-amber-400"
                  }`}
                >
                  {diffCents === null ? "—" : diffCents === 0 ? "✓ Balanced" : fmtMoney(diffCents)}
                </div>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <div className="text-xs text-muted-foreground">Unreconciled / Book</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">
                  {data.unreconciledCount}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({fmtMoney(data.bookBalanceCents)})
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Ledger Entries to Check Off */}
          <div className="rounded-xl border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
                {(["all", "unreconciled", "reconciled"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    className={`rounded-md px-3 py-1 capitalize font-medium ${
                      filter === f ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={toggling || visibleEntries.filter((e) => !e.isReconciled).length === 0}
                  onClick={() =>
                    toggleLines(
                      visibleEntries.filter((e) => !e.isReconciled).map((e) => e.id),
                      true,
                    )
                  }
                  className="text-xs"
                >
                  <CheckSquare className="h-3.5 w-3.5 mr-1 text-emerald-500" />
                  Clear All Visible
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={toggling || visibleEntries.filter((e) => e.isReconciled).length === 0}
                  onClick={() =>
                    toggleLines(
                      visibleEntries.filter((e) => e.isReconciled).map((e) => e.id),
                      false,
                    )
                  }
                  className="text-xs"
                >
                  <Square className="h-3.5 w-3.5 mr-1" />
                  Unclear All Visible
                </Button>
              </div>
            </div>

            {visibleEntries.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
                No {filter === "all" ? "approved" : filter} entries for this account.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="pb-2 w-10">Cleared</th>
                      <th className="pb-2">Date</th>
                      <th className="pb-2">Voucher</th>
                      <th className="pb-2">Narration / Party</th>
                      <th className="pb-2 text-right">Debit (In)</th>
                      <th className="pb-2 text-right">Credit (Out)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleEntries.map((e) => (
                      <tr
                        key={e.id}
                        onClick={() => !toggling && void toggleLines([e.id], !e.isReconciled)}
                        className={`cursor-pointer transition hover:bg-muted/40 ${
                          e.isReconciled ? "bg-emerald-500/5" : ""
                        }`}
                      >
                        <td className="py-2.5">
                          <input
                            type="checkbox"
                            checked={e.isReconciled}
                            readOnly
                            className="h-4 w-4 accent-emerald-500 pointer-events-none"
                          />
                        </td>
                        <td className="py-2.5 whitespace-nowrap">
                          {new Date(e.voucherDate).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 font-mono font-semibold whitespace-nowrap">
                          {e.voucherNumber}
                          <span className="ml-1.5 text-[10px] text-muted-foreground">{e.voucherType}</span>
                        </td>
                        <td className="py-2.5">
                          <div>{e.description || e.narration}</div>
                          {(e.partyName || e.reference) && (
                            <div className="text-[10px] text-muted-foreground">
                              {e.partyName || ""}
                              {e.partyName && e.reference ? " · " : ""}
                              {e.reference ? `Ref: ${e.reference}` : ""}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-emerald-400">
                          {e.debitCents ? fmtMoney(e.debitCents) : "—"}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-amber-400">
                          {e.creditCents ? fmtMoney(e.creditCents) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Saved Reconciliation History */}
          {data && data.history.length > 0 && (
            <div className="rounded-xl border bg-card p-5 space-y-3">
              <h2 className="font-semibold text-sm">Saved Reconciliation Snapshots</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="pb-2">Statement Date</th>
                      <th className="pb-2">Cleared Lines</th>
                      <th className="pb-2 text-right">Statement</th>
                      <th className="pb-2 text-right">Cleared</th>
                      <th className="pb-2 text-right">Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2">{new Date(h.statement_date).toLocaleDateString()}</td>
                        <td className="py-2">{h.cleared_count}</td>
                        <td className="py-2 text-right font-mono">{fmtMoney(h.statement_balance_cents)}</td>
                        <td className="py-2 text-right font-mono">{fmtMoney(h.cleared_balance_cents)}</td>
                        <td className={`py-2 text-right font-mono font-semibold ${h.difference_cents === 0 ? "text-emerald-400" : "text-amber-400"}`}>
                          {h.difference_cents === 0 ? (
                            <span className="inline-flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Balanced
                            </span>
                          ) : (
                            fmtMoney(h.difference_cents)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
