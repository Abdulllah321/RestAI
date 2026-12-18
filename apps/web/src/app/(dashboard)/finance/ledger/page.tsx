"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import {
  FinanceSectionHeader,
  fmtMoney,
  type AccountRow,
  type DetailedLedger,
  type SummaryAndTB,
} from "../_components/finance-shared";

export default function GeneralLedgerPage() {
  const [mode, setMode] = useState<"detailed" | "summary">("detailed");
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [accountId, setAccountId] = useState("");
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [detailed, setDetailed] = useState<DetailedLedger | null>(null);
  const [summary, setSummary] = useState<SummaryAndTB | null>(null);

  useEffect(() => {
    apiFetch<AccountRow[]>("/api/finance/accounts").then((list) => {
      setAccounts(list || []);
      const firstLeaf = (list || []).find((a) => !a.is_group);
      if (firstLeaf) setAccountId(firstLeaf.id);
    });
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    apiFetch<SummaryAndTB>(`/api/finance/ledger/summary?${qs.toString()}`).then(setSummary).catch(() => {});

    if (accountId) {
      qs.set("accountId", accountId);
      apiFetch<DetailedLedger>(`/api/finance/ledger/detailed?${qs.toString()}`).then(setDetailed).catch(() => {});
    }
  }, [accountId, fromDate, toDate]);

  const leafAccounts = useMemo(() => accounts.filter((a) => !a.is_group), [accounts]);

  const exportCsv = () => {
    if (mode === "detailed" && detailed) {
      const header = "Date,Voucher,Type,Description,Party,Debit,Credit,Running Balance\n";
      const rows = detailed.entries
        .map(
          (e) =>
            `"${new Date(e.voucherDate).toLocaleDateString()}","${e.voucherNumber}","${e.voucherType}","${(e.description || e.narration).replace(/"/g, '""')}","${e.partyName || ""}",${(e.debitCents / 100).toFixed(2)},${(e.creditCents / 100).toFixed(2)},${(e.runningBalanceCents / 100).toFixed(2)}`,
        )
        .join("\n");
      const blob = new Blob([header + rows], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `gl-${detailed.account.code}-${fromDate}.csv`;
      a.click();
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="General Ledger (GL)"
        subtitle="Audit-proof General Ledger displaying strictly Approved Vouchers — switch between Detailed account view and Summary view."
        actions={
          mode === "detailed" && detailed ? (
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5 mr-1.5" /> Export Ledger CSV
            </Button>
          ) : undefined
        }
      />

      {/* Controls Bar */}
      <div className="rounded-2xl border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border bg-muted/40 p-1">
          <button
            onClick={() => setMode("detailed")}
            className={`px-3.5 py-1.5 rounded text-xs font-semibold ${
              mode === "detailed" ? "bg-background shadow-sm" : "text-muted-foreground"
            }`}
          >
            Detailed GL
          </button>
          <button
            onClick={() => setMode("summary")}
            className={`px-3.5 py-1.5 rounded text-xs font-semibold ${
              mode === "summary" ? "bg-background shadow-sm" : "text-muted-foreground"
            }`}
          >
            Summary GL
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === "detailed" && (
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="rounded-lg border bg-background px-3 py-1.5 text-xs min-w-[240px]"
            >
              {leafAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border bg-background px-2.5 py-1.5 text-xs"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border bg-background px-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      {mode === "detailed" && detailed && (
        <div className="rounded-2xl border bg-card p-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-4 border-b pb-4">
            <div>
              <div className="text-[11px] text-muted-foreground">Account</div>
              <div className="font-bold text-sm">{detailed.account.code} — {detailed.account.name}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Opening Balance</div>
              <div className="font-mono font-semibold text-sm tabular-nums">{fmtMoney(detailed.openingBalanceCents)}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Period Dr / Cr</div>
              <div className="font-mono text-sm tabular-nums">
                {fmtMoney(detailed.periodDebitCents)} / {fmtMoney(detailed.periodCreditCents)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Closing Balance</div>
              <div className="font-mono font-bold text-sm text-emerald-500 tabular-nums">
                {fmtMoney(detailed.closingBalanceCents)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="pb-2">Date</th>
                  <th className="pb-2">Voucher #</th>
                  <th className="pb-2">Description / Party</th>
                  <th className="pb-2 text-right">Debit</th>
                  <th className="pb-2 text-right">Credit</th>
                  <th className="pb-2 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {detailed.entries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">
                      No approved entries for this account in the selected date range.
                    </td>
                  </tr>
                ) : (
                  detailed.entries.map((e) => (
                    <tr key={e.lineId} className="hover:bg-muted/20">
                      <td className="py-2.5">{new Date(e.voucherDate).toLocaleDateString()}</td>
                      <td className="py-2.5 font-mono font-semibold">{e.voucherNumber}</td>
                      <td className="py-2.5">
                        {e.description || e.narration}
                        {e.partyName ? <span className="text-muted-foreground"> · {e.partyName}</span> : null}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {e.debitCents ? fmtMoney(e.debitCents) : "—"}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {e.creditCents ? fmtMoney(e.creditCents) : "—"}
                      </td>
                      <td className="py-2.5 text-right font-mono font-bold tabular-nums">
                        {fmtMoney(e.runningBalanceCents)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode === "summary" && summary && (
        <div className="rounded-2xl border bg-card p-5 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="pb-2">Code</th>
                <th className="pb-2">Account</th>
                <th className="pb-2">Type</th>
                <th className="pb-2 text-right">Opening</th>
                <th className="pb-2 text-right">Period Debit</th>
                <th className="pb-2 text-right">Period Credit</th>
                <th className="pb-2 text-right">Closing</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {summary.rows.map((r) => (
                <tr
                  key={r.accountId}
                  onClick={() => {
                    setAccountId(r.accountId);
                    setMode("detailed");
                  }}
                  className="hover:bg-muted/30 cursor-pointer"
                >
                  <td className="py-2.5 font-mono text-muted-foreground">{r.code}</td>
                  <td className="py-2.5 font-semibold">{r.name}</td>
                  <td className="py-2.5 capitalize text-muted-foreground">{r.type}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(r.openingCents)}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(r.periodDebitCents)}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(r.periodCreditCents)}</td>
                  <td className="py-2.5 text-right font-mono font-bold tabular-nums">{fmtMoney(r.closingCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
