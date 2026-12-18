"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Landmark,
  Printer,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import {
  FinanceSectionHeader,
  fmtMoney,
  printVoucher,
  type AccountRow,
  type SummaryAndTB,
  type VoucherRow,
} from "./_components/finance-shared";

export default function FinanceOverviewPage() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [summary, setSummary] = useState<SummaryAndTB | null>(null);
  const [loading, setLoading] = useState(true);
  const [dayEndDate, setDayEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [runningDayEnd, setRunningDayEnd] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [accs, vchs, sum] = await Promise.all([
        apiFetch<AccountRow[]>("/api/finance/accounts"),
        apiFetch<VoucherRow[]>("/api/finance/vouchers?status=pending_approval"),
        apiFetch<SummaryAndTB>("/api/finance/ledger/summary"),
      ]);
      setAccounts(accs || []);
      setVouchers(vchs || []);
      setSummary(sum || null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load finance overview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const cashAndBanks = useMemo(
    () => accounts.filter((a) => !a.is_group && ["cash", "bank", "card_merchant"].includes(a.sub_type || "")),
    [accounts],
  );
  const totalLiquidity = cashAndBanks.reduce((s, a) => s + a.balance_cents, 0);

  const handleSeed = async () => {
    try {
      await apiFetch("/api/finance/accounts/seed-starter", { method: "POST" });
      toast.success("Starter hierarchical Chart of Accounts created in database!");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not seed COA");
    }
  };

  const handleDayEnd = async () => {
    setRunningDayEnd(true);
    try {
      const res: any = await apiFetch("/api/finance/day-end/generate", {
        method: "POST",
        body: JSON.stringify({ date: dayEndDate }),
      });
      if (res?.created?.length) {
        toast.success(`Generated ${res.created.length} Day-End Voucher(s) for ${dayEndDate} — ready for approval!`);
      } else {
        toast.info(res?.skipped?.join(" · ") || `No new unvouchered payments on ${dayEndDate}`);
      }
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Day-End generation failed");
    } finally {
      setRunningDayEnd(false);
    }
  };

  const handleApprove = async (v: VoucherRow) => {
    try {
      await apiFetch(`/api/finance/vouchers/${v.id}/approve`, { method: "POST" });
      toast.success(`Voucher ${v.voucher_number} approved & posted to General Ledger!`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Approval failed");
    }
  };

  const st = summary?.statements;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="Finance & ERP Command"
        subtitle="Executive cash position, Day-End voucher close, and strict approval-gated General Ledger."
        actions={
          <>
            {accounts.length === 0 && (
              <Button onClick={handleSeed} className="bg-emerald-600 hover:bg-emerald-500 text-white">
                <Sparkles className="h-4 w-4 mr-1.5" /> Seed Starter COA
              </Button>
            )}
            <Link
              href="/finance/vouchers"
              className="inline-flex h-9 items-center rounded-md bg-foreground px-3.5 text-xs font-semibold text-background hover:opacity-90"
            >
              + New Voucher (JV/PV/RV)
            </Link>
            <Button variant="outline" size="sm" onClick={loadData}>
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </>
        }
      />

      {/* Executive KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border bg-card p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Cash, Banks &amp; Merchants</span>
            <Wallet className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold tabular-nums">{fmtMoney(totalLiquidity)}</div>
          <div className="text-[11px] text-muted-foreground">{cashAndBanks.length} active liquidity accounts</div>
        </div>

        <div className="rounded-2xl border bg-card p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Approved Revenue (GL)</span>
            <TrendingUp className="h-4 w-4 text-sky-500" />
          </div>
          <div className="text-2xl font-bold text-emerald-500 tabular-nums">
            {fmtMoney(st?.totalRevenueCents || 0)}
          </div>
          <div className="text-[11px] text-muted-foreground">Gross Profit: {fmtMoney(st?.grossProfitCents || 0)}</div>
        </div>

        <div className="rounded-2xl border bg-card p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Net Profit (GL)</span>
            <Landmark className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold tabular-nums">{fmtMoney(st?.netProfitCents || 0)}</div>
          <div className="text-[11px] text-muted-foreground">
            Expenses: {fmtMoney((st?.totalCogsCents || 0) + (st?.totalOperatingExpenseCents || 0))}
          </div>
        </div>

        <div className="rounded-2xl border bg-card p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Pending GL Approval</span>
            <CalendarCheck className="h-4 w-4 text-orange-500" />
          </div>
          <div className="text-2xl font-bold text-orange-500 tabular-nums">{vouchers.length}</div>
          <div className="text-[11px] text-muted-foreground">No entry enters GL until approved</div>
        </div>
      </div>

      {/* Day-End Close Panel */}
      <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-500/10 via-card to-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <CalendarCheck className="h-4 w-4 text-emerald-500" />
            Day-End Batch Voucher Close
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Compiles all completed POS payments (routed to your mapped Cash, Bank &amp; Card Merchant accounts) and Event deposits for the chosen date into balanced <strong>Pending Approval</strong> Receipt Vouchers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dayEndDate}
            onChange={(e) => setDayEndDate(e.target.value)}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <Button onClick={handleDayEnd} disabled={runningDayEnd} className="bg-emerald-600 hover:bg-emerald-500 text-white">
            {runningDayEnd ? "Generating..." : "Generate Day-End Vouchers"}
          </Button>
        </div>
      </div>

      {/* Two-Column: Bank & Merchant Balances + Approval Queue */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-2xl border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">Banks, Registers &amp; Card Merchants</h2>
            <Link href="/finance/cash-book" className="text-xs text-emerald-500 hover:underline inline-flex items-center gap-1">
              Cash Book <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {cashAndBanks.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              Seed the starter COA or create Cash/Bank accounts under Chart of Accounts.
            </p>
          ) : (
            <div className="space-y-2.5">
              {cashAndBanks.map((acc) => (
                <div
                  key={acc.id}
                  className="rounded-xl border bg-background/50 px-3.5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-muted-foreground">{acc.code}</div>
                    <div className="text-sm font-semibold truncate">{acc.name}</div>
                  </div>
                  <div className="text-right font-mono font-bold text-sm tabular-nums">
                    {fmtMoney(acc.balance_cents)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-2xl border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">Awaiting Accountant Approval ({vouchers.length})</h2>
            <Link href="/finance/vouchers" className="text-xs text-emerald-500 hover:underline inline-flex items-center gap-1">
              All Vouchers <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {vouchers.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
              Zero pending vouchers — your General Ledger is completely up to date.
            </div>
          ) : (
            <div className="space-y-3">
              {vouchers.slice(0, 6).map((v) => (
                <div key={v.id} className="rounded-xl border bg-background/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-sky-500/15 text-sky-400 px-2 py-0.5 font-mono text-xs font-bold">
                        {v.voucher_type}
                      </span>
                      <span className="font-semibold text-sm">{v.voucher_number}</span>
                      <span className="text-xs font-mono font-bold text-emerald-500 tabular-nums">
                        {fmtMoney(v.total_debit_cents)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => printVoucher(v)}>
                        <Printer className="h-3 w-3" />
                      </Button>
                      <Button
                        size="sm"
                        className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
                        onClick={() => handleApprove(v)}
                      >
                        <CheckCircle2 className="h-3 w-3 mr-1" /> Approve &amp; Post
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{v.narration}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
