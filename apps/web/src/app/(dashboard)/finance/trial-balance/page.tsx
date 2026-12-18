"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import {
  FinanceSectionHeader,
  fmtMoney,
  type SummaryAndTB,
} from "../_components/finance-shared";

export default function TrialBalanceAndStatementsPage() {
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<SummaryAndTB | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    apiFetch<SummaryAndTB>(`/api/finance/ledger/summary?${qs.toString()}`).then(setData).catch(() => {});
  }, [fromDate, toDate]);

  const exportCsv = () => {
    if (!data) return;
    const header = "Code,Account,Type,Debit,Credit\n";
    const rows = data.rows
      .filter((r) => r.tbDebitCents > 0 || r.tbCreditCents > 0)
      .map(
        (r) =>
          `"${r.code}","${r.name}","${r.type}",${(r.tbDebitCents / 100).toFixed(2)},${(r.tbCreditCents / 100).toFixed(2)}`,
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `trial-balance-${fromDate}-to-${toDate}.csv`;
    a.click();
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="Trial Balance, P&L & Balance Sheet"
        subtitle="Real-time financial statements compiled strictly from Approved Vouchers."
        actions={
          <div className="flex items-center gap-2">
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
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
            </Button>
          </div>
        }
      />

      {data && (
        <>
          {/* Trial Balance Table */}
          <div className="rounded-2xl border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">Trial Balance</h2>
              <span
                className={`text-xs px-3 py-1 rounded-full font-semibold ${
                  data.trialBalance.isBalanced
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-red-500/15 text-red-500"
                }`}
              >
                {data.trialBalance.isBalanced ? "✓ Balanced (Debits = Credits)" : "Unbalanced"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="pb-2">Code</th>
                    <th className="pb-2">Account</th>
                    <th className="pb-2">Class</th>
                    <th className="pb-2 text-right">Debit</th>
                    <th className="pb-2 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.rows
                    .filter((r) => r.tbDebitCents > 0 || r.tbCreditCents > 0)
                    .map((r) => (
                      <tr key={r.accountId}>
                        <td className="py-2.5 font-mono text-muted-foreground">{r.code}</td>
                        <td className="py-2.5 font-semibold">{r.name}</td>
                        <td className="py-2.5 capitalize text-muted-foreground">{r.type}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {r.tbDebitCents ? fmtMoney(r.tbDebitCents) : "—"}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {r.tbCreditCents ? fmtMoney(r.tbCreditCents) : "—"}
                        </td>
                      </tr>
                    ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-bold text-sm">
                    <td colSpan={3} className="pt-3">Total</td>
                    <td className="pt-3 text-right font-mono tabular-nums">
                      {fmtMoney(data.trialBalance.totalDebitCents)}
                    </td>
                    <td className="pt-3 text-right font-mono tabular-nums">
                      {fmtMoney(data.trialBalance.totalCreditCents)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Profit & Loss + Balance Sheet */}
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border bg-card p-5 space-y-3 text-sm">
              <h2 className="font-bold text-base pb-2 border-b">Profit &amp; Loss (Income Statement)</h2>
              <div className="flex justify-between">
                <span>Total Revenue</span>
                <span className="font-mono font-semibold tabular-nums">{fmtMoney(data.statements.totalRevenueCents)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Less: Cost of Goods Sold (COGS)</span>
                <span className="font-mono tabular-nums">({fmtMoney(data.statements.totalCogsCents)})</span>
              </div>
              <div className="flex justify-between font-semibold border-t pt-2">
                <span>Gross Profit</span>
                <span className="font-mono tabular-nums">{fmtMoney(data.statements.grossProfitCents)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Less: Operating Expenses</span>
                <span className="font-mono tabular-nums">({fmtMoney(data.statements.totalOperatingExpenseCents)})</span>
              </div>
              <div className="flex justify-between font-bold text-base border-t pt-2.5 text-emerald-500">
                <span>Net Profit</span>
                <span className="font-mono tabular-nums">{fmtMoney(data.statements.netProfitCents)}</span>
              </div>
            </div>

            <div className="rounded-2xl border bg-card p-5 space-y-3 text-sm">
              <h2 className="font-bold text-base pb-2 border-b">Balance Sheet</h2>
              <div className="flex justify-between font-bold">
                <span>Total Assets</span>
                <span className="font-mono tabular-nums">{fmtMoney(data.statements.totalAssetsCents)}</span>
              </div>
              <div className="border-t pt-2 space-y-2">
                <div className="flex justify-between">
                  <span>Total Liabilities</span>
                  <span className="font-mono tabular-nums">{fmtMoney(data.statements.totalLiabilitiesCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Owner&apos;s Equity</span>
                  <span className="font-mono tabular-nums">{fmtMoney(data.statements.totalEquityCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Current Period Net Profit</span>
                  <span className="font-mono tabular-nums">{fmtMoney(data.statements.netProfitCents)}</span>
                </div>
              </div>
              <div className="flex justify-between font-bold text-base border-t pt-2.5">
                <span>Total Liabilities &amp; Equity</span>
                <span className="font-mono tabular-nums">
                  {fmtMoney(
                    data.statements.totalLiabilitiesCents +
                      data.statements.totalEquityCents +
                      data.statements.netProfitCents,
                  )}
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
