"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/fetcher";
import {
  FinanceSectionHeader,
  fmtMoney,
  type AccountRow,
  type DetailedLedger,
} from "../_components/finance-shared";

export default function CashAndBankBookPage() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [ledger, setLedger] = useState<DetailedLedger | null>(null);

  useEffect(() => {
    apiFetch<AccountRow[]>("/api/finance/accounts").then((list) => {
      const cb = (list || []).filter(
        (a) => !a.is_group && ["cash", "bank", "card_merchant"].includes(a.sub_type || ""),
      );
      setAccounts(cb);
      if (cb[0]) setSelectedId(cb[0].id);
    });
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const qs = new URLSearchParams({ accountId: selectedId });
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    apiFetch<DetailedLedger>(`/api/finance/ledger/detailed?${qs.toString()}`).then(setLedger).catch(() => {});
  }, [selectedId, fromDate, toDate]);

  const totalAll = useMemo(() => accounts.reduce((s, a) => s + a.balance_cents, 0), [accounts]);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="Cash Book & Bank Book"
        subtitle="Track daily Cash in Hand, Bank Accounts, and Card Merchant settlements with running balances."
        actions={
          <Link
            href="/finance/vouchers"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-3.5 text-xs font-semibold text-background"
          >
            <Plus className="h-3.5 w-3.5" /> Record PV / RV
          </Link>
        }
      />

      {/* Account Selector Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {accounts.map((acc) => {
          const active = acc.id === selectedId;
          return (
            <button
              key={acc.id}
              onClick={() => setSelectedId(acc.id)}
              className={`text-left rounded-2xl border p-4 transition ${
                active ? "border-emerald-500 bg-emerald-500/10" : "bg-card hover:bg-muted/30"
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="font-mono">{acc.code}</span>
                <Wallet className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <div className="font-semibold text-sm mt-1 truncate">{acc.name}</div>
              <div className="font-mono font-bold text-lg mt-1.5 tabular-nums">{fmtMoney(acc.balance_cents)}</div>
            </button>
          );
        })}
      </div>

      {/* Date Filter + Cash Book Table */}
      {ledger && (
        <div className="rounded-2xl border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div>
              <h2 className="font-bold text-base">
                {ledger.account.code} — {ledger.account.name}
              </h2>
              <p className="text-xs text-muted-foreground">
                Total Combined Liquidity across all Cash &amp; Banks: <strong>{fmtMoney(totalAll)}</strong>
              </p>
            </div>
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
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="pb-2">Date</th>
                  <th className="pb-2">Voucher</th>
                  <th className="pb-2">Particulars / Party</th>
                  <th className="pb-2 text-right">Receipts (In)</th>
                  <th className="pb-2 text-right">Payments (Out)</th>
                  <th className="pb-2 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                <tr className="bg-muted/20 font-medium">
                  <td colSpan={5} className="py-2">Opening Balance</td>
                  <td className="py-2 text-right font-mono tabular-nums">{fmtMoney(ledger.openingBalanceCents)}</td>
                </tr>
                {ledger.entries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      No approved cash or bank entries in this period.
                    </td>
                  </tr>
                ) : (
                  ledger.entries.map((e) => (
                    <tr key={e.lineId} className="hover:bg-muted/20">
                      <td className="py-2.5">{new Date(e.voucherDate).toLocaleDateString()}</td>
                      <td className="py-2.5 font-mono font-semibold">{e.voucherNumber}</td>
                      <td className="py-2.5">
                        {e.description || e.narration}
                        {e.partyName ? ` · ${e.partyName}` : ""}
                      </td>
                      <td className="py-2.5 text-right font-mono text-emerald-500 tabular-nums">
                        {e.debitCents ? fmtMoney(e.debitCents) : "—"}
                      </td>
                      <td className="py-2.5 text-right font-mono text-red-400 tabular-nums">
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
    </div>
  );
}
