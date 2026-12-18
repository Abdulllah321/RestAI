"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Banknote,
  Bike,
  CheckCircle2,
  Clock,
  RefreshCw,
  Settings2,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import { formatCurrency, getActiveCurrencySymbol } from "@/lib/utils";

interface SheetRow {
  personType: "staff" | "rider";
  id: string;
  name: string;
  subtitle: string;
  clockedIn: boolean;
  hoursWorked: number;
  deliveriesCount: number;
  baseSalaryCents: number;
  perDeliveryCommissionCents: number;
  commissionCents: number;
  allowanceCents: number;
  openAdvanceCents: number;
  netPayableCents: number;
  paidRun: {
    id: string;
    net_paid_cents: number;
    voucher_number: string | null;
    paid_at: string;
  } | null;
}

interface HrOverview {
  month: string;
  summary: {
    totalPayrollDueCents: number;
    totalRiderCommissionCents: number;
    openAdvancesCents: number;
    paidThisMonthCents: number;
  };
  sheet: SheetRow[];
  advances: Array<{
    id: string;
    person_name: string;
    amount_cents: number;
    method: string;
    notes: string | null;
    is_deducted: boolean;
    voucher_number: string | null;
    given_at: string;
  }>;
  runs: Array<{
    id: string;
    period_ym: string;
    person_name: string;
    person_type: string;
    deliveries_count: number;
    net_paid_cents: number;
    method: string;
    voucher_number: string | null;
    paid_at: string;
  }>;
}

export function HrPayrollTab() {
  const sym = getActiveCurrencySymbol();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [data, setData] = useState<HrOverview | null>(null);
  const [loading, setLoading] = useState(true);

  // Set Rate Modal
  const [rateTarget, setRateTarget] = useState<SheetRow | null>(null);
  const [salary, setSalary] = useState("0");
  const [commission, setCommission] = useState("0");
  const [allowance, setAllowance] = useState("0");
  const [savingRate, setSavingRate] = useState(false);

  // Advance Modal
  const [advTarget, setAdvTarget] = useState<SheetRow | null>(null);
  const [advAmount, setAdvAmount] = useState("");
  const [advMethod, setAdvMethod] = useState<"cash" | "bank" | "transfer">("cash");
  const [advNotes, setAdvNotes] = useState("");
  const [savingAdv, setSavingAdv] = useState(false);

  // Pay Modal
  const [payTarget, setPayTarget] = useState<SheetRow | null>(null);
  const [bonus, setBonus] = useState("0");
  const [payMethod, setPayMethod] = useState<"cash" | "bank" | "transfer">("cash");
  const [savingPay, setSavingPay] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<HrOverview>(`/api/hr/overview?month=${month}`);
      setData(res);
    } catch (err: any) {
      toast.error(err?.message || "Could not load payroll sheet");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleClockToggle = async (row: SheetRow) => {
    if (row.personType !== "staff") return;
    try {
      const res = await apiFetch<{ clockedIn: boolean }>("/api/hr/clock-toggle", {
        method: "POST",
        body: JSON.stringify({ userId: row.id }),
      });
      toast.success(res.clockedIn ? `Clocked in ${row.name}` : `Clocked out ${row.name}`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not toggle clock");
    }
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateTarget) return;
    setSavingRate(true);
    try {
      await apiFetch("/api/hr/profile", {
        method: "PUT",
        body: JSON.stringify({
          personType: rateTarget.personType,
          personId: rateTarget.id,
          monthlySalaryCents: Math.max(0, Math.round((parseFloat(salary) || 0) * 100)),
          perDeliveryCommissionCents: Math.max(0, Math.round((parseFloat(commission) || 0) * 100)),
          fuelAllowanceCents: Math.max(0, Math.round((parseFloat(allowance) || 0) * 100)),
        }),
      });
      toast.success(`Updated pay profile for ${rateTarget.name}`);
      setRateTarget(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not save profile");
    } finally {
      setSavingRate(false);
    }
  };

  const handleGiveAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!advTarget) return;
    const cents = Math.round((parseFloat(advAmount) || 0) * 100);
    if (cents <= 0) {
      toast.error("Enter a valid advance amount");
      return;
    }
    setSavingAdv(true);
    try {
      const res: any = await apiFetch("/api/hr/advances", {
        method: "POST",
        body: JSON.stringify({
          personType: advTarget.personType,
          personId: advTarget.id,
          personName: advTarget.name,
          amountCents: cents,
          method: advMethod,
          notes: advNotes.trim() || null,
        }),
      });
      toast.success(
        res?.voucher_number
          ? `Recorded ${formatCurrency(cents)} advance! Created PV ${res.voucher_number} (Pending Approval).`
          : `Recorded ${formatCurrency(cents)} advance for ${advTarget.name}.`,
      );
      setAdvTarget(null);
      setAdvAmount("");
      setAdvNotes("");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not record advance");
    } finally {
      setSavingAdv(false);
    }
  };

  const handlePayNow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const bonusCents = Math.max(0, Math.round((parseFloat(bonus) || 0) * 100));
    setSavingPay(true);
    try {
      const res: any = await apiFetch("/api/hr/payroll", {
        method: "POST",
        body: JSON.stringify({
          periodYm: month,
          personType: payTarget.personType,
          personId: payTarget.id,
          personName: payTarget.name,
          baseSalaryCents: payTarget.baseSalaryCents,
          deliveriesCount: payTarget.deliveriesCount,
          commissionCents: payTarget.commissionCents,
          allowanceCents: payTarget.allowanceCents,
          bonusCents,
          method: payMethod,
        }),
      });
      toast.success(
        res?.voucher_number
          ? `Paid ${payTarget.name} (${formatCurrency(res.net_paid_cents)})! Created PV ${res.voucher_number} (Pending Approval).`
          : `Paid ${payTarget.name} (${formatCurrency(res?.net_paid_cents || 0)})!`,
      );
      setPayTarget(null);
      setBonus("0");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Payroll payout failed");
    } finally {
      setSavingPay(false);
    }
  };

  const payPreviewNet = payTarget
    ? Math.max(
        0,
        payTarget.baseSalaryCents +
          payTarget.commissionCents +
          payTarget.allowanceCents +
          Math.max(0, Math.round((parseFloat(bonus) || 0) * 100)) -
          payTarget.openAdvanceCents,
      )
    : 0;

  return (
    <div className="space-y-6">
      {/* Month selector + KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground font-medium">Payroll Month:</label>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border bg-background px-3 py-1.5 text-sm font-mono"
          />
        </div>
        <div className="flex items-center gap-2">
          <Link href="/finance/vouchers" className="text-xs text-emerald-500 hover:underline mr-1">
            Finance Vouchers →
          </Link>
          <Button size="sm" variant="outline" onClick={loadData} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">Pending Payroll Due</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1">
            {formatCurrency(data?.summary.totalPayrollDueCents || 0)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Rider Commissions</span>
            <Bike className="h-4 w-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">
            {formatCurrency(data?.summary.totalRiderCommissionCents || 0)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Open Salary Advances</span>
            <Wallet className="h-4 w-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">
            {formatCurrency(data?.summary.openAdvancesCents || 0)}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>Paid ({month})</span>
            <Banknote className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {formatCurrency(data?.summary.paidThisMonthCents || 0)}
          </div>
        </div>
      </div>

      {/* Payroll Sheet */}
      <div className="rounded-xl border bg-card p-5 space-y-3">
        <h2 className="font-semibold text-base">Staff &amp; Rider Payroll Sheet ({month})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="pb-2">Person</th>
                <th className="pb-2">Attendance / Deliveries</th>
                <th className="pb-2 text-right">Base Salary</th>
                <th className="pb-2 text-right">Comm. + Fuel</th>
                <th className="pb-2 text-right">Advances</th>
                <th className="pb-2 text-right">Net Payable</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(data?.sheet || []).map((row) => (
                <tr key={`${row.personType}-${row.id}`} className="hover:bg-muted/20">
                  <td className="py-3 pr-2">
                    <div className="font-semibold flex items-center gap-1.5">
                      {row.name}
                      {row.clockedIn && (
                        <span className="h-2 w-2 rounded-full bg-emerald-500" title="Currently on shift / online" />
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground capitalize">{row.subtitle}</div>
                  </td>
                  <td className="py-3 pr-2 font-mono">
                    {row.personType === "rider" ? (
                      <span>{row.deliveriesCount} deliveries</span>
                    ) : (
                      <span>{row.hoursWorked.toFixed(1)} hrs</span>
                    )}
                  </td>
                  <td className="py-3 pr-2 text-right font-mono">{formatCurrency(row.baseSalaryCents)}</td>
                  <td className="py-3 pr-2 text-right font-mono text-sky-400">
                    {formatCurrency(row.commissionCents + row.allowanceCents)}
                  </td>
                  <td className="py-3 pr-2 text-right font-mono text-amber-400">
                    {row.openAdvanceCents > 0 ? `-${formatCurrency(row.openAdvanceCents)}` : "—"}
                  </td>
                  <td className="py-3 pr-2 text-right font-mono font-bold tabular-nums">
                    {formatCurrency(row.netPayableCents)}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {row.personType === "staff" && (
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => handleClockToggle(row)}>
                          <Clock className="h-3 w-3 mr-1" />
                          {row.clockedIn ? "Out" : "In"}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => {
                          setRateTarget(row);
                          setSalary((row.baseSalaryCents / 100).toFixed(2));
                          setCommission((row.perDeliveryCommissionCents / 100).toFixed(2));
                          setAllowance((row.allowanceCents / 100).toFixed(2));
                        }}
                      >
                        <Settings2 className="h-3 w-3 mr-1" />
                        Rate
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => {
                          setAdvTarget(row);
                          setAdvAmount("");
                        }}
                      >
                        Advance
                      </Button>
                      {row.paidRun ? (
                        <Link
                          href="/finance/vouchers"
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-1 text-[10px] font-semibold"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Paid{row.paidRun.voucher_number ? ` · ${row.paidRun.voucher_number}` : ""}
                        </Link>
                      ) : (
                        <Button
                          size="sm"
                          className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white"
                          onClick={() => {
                            setPayTarget(row);
                            setBonus("0");
                          }}
                        >
                          Pay
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Advances & Payouts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <h3 className="font-semibold text-sm">Recent Salary Advances</h3>
          {!data || data.advances.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">No advances recorded yet.</p>
          ) : (
            <div className="divide-y text-xs">
              {data.advances.slice(0, 12).map((a) => (
                <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{a.person_name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {new Date(a.given_at).toLocaleDateString()} · {a.method}
                      {a.is_deducted ? " · Deducted" : " · Open"}
                      {a.voucher_number ? ` · ${a.voucher_number}` : ""}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-amber-400">{formatCurrency(a.amount_cents)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border bg-card p-5 space-y-3">
          <h3 className="font-semibold text-sm">Recent Payroll Payouts</h3>
          {!data || data.runs.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">No payroll payouts recorded yet.</p>
          ) : (
            <div className="divide-y text-xs">
              {data.runs.slice(0, 12).map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{r.person_name} ({r.period_ym})</div>
                    <div className="text-[11px] text-muted-foreground capitalize">
                      {r.person_type}{r.deliveries_count ? ` · ${r.deliveries_count} del.` : ""} · {r.method}
                      {r.voucher_number ? ` · ${r.voucher_number}` : ""}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-emerald-400">{formatCurrency(r.net_paid_cents)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Set Pay Rate Modal */}
      {rateTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setRateTarget(null)}>
          <form onSubmit={handleSaveRate} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Pay Profile — {rateTarget.name}</h3>
              <button type="button" onClick={() => setRateTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Monthly Base Salary ({sym})</label>
              <input type="number" step="0.01" min="0" value={salary} onChange={(e) => setSalary(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
            </div>
            {rateTarget.personType === "rider" && (
              <div>
                <label className="text-xs text-muted-foreground">Per-Delivery Commission ({sym} / order)</label>
                <input type="number" step="0.01" min="0" value={commission} onChange={(e) => setCommission(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
            )}
            <div>
              <label className="text-xs text-muted-foreground">Monthly Fuel / Fixed Allowance ({sym})</label>
              <input type="number" step="0.01" min="0" value={allowance} onChange={(e) => setAllowance(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRateTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={savingRate}>{savingRate ? "Saving..." : "Save Profile"}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Give Advance Modal */}
      {advTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setAdvTarget(null)}>
          <form onSubmit={handleGiveAdvance} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Give Advance — {advTarget.name}</h3>
              <button type="button" onClick={() => setAdvTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Amount ({sym})</label>
                <input type="number" step="0.01" min="0.01" required value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Method</label>
                <select value={advMethod} onChange={(e) => setAdvMethod(e.target.value as any)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="transfer">Transfer</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Notes (optional)</label>
              <input value={advNotes} onChange={(e) => setAdvNotes(e.target.value)} placeholder="Reason / note" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setAdvTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={savingAdv}>{savingAdv ? "Recording..." : "Record Advance & PV"}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Pay Salary / Commission Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPayTarget(null)}>
          <form onSubmit={handlePayNow} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Pay {payTarget.name} ({month})</h3>
              <button type="button" onClick={() => setPayTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="rounded-lg bg-muted/30 p-3 text-xs space-y-1 font-mono">
              <div className="flex justify-between"><span>Base Salary</span><span>{formatCurrency(payTarget.baseSalaryCents)}</span></div>
              {payTarget.personType === "rider" && (
                <div className="flex justify-between"><span>Commission ({payTarget.deliveriesCount} del.)</span><span>{formatCurrency(payTarget.commissionCents)}</span></div>
              )}
              <div className="flex justify-between"><span>Fuel / Allowance</span><span>{formatCurrency(payTarget.allowanceCents)}</span></div>
              <div className="flex justify-between text-amber-400"><span>Less Open Advances</span><span>-{formatCurrency(payTarget.openAdvanceCents)}</span></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Bonus ({sym})</label>
                <input type="number" step="0.01" min="0" value={bonus} onChange={(e) => setBonus(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)} className="mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm">
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="transfer">Transfer</option>
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t text-sm font-bold">
              <span>Net Payout</span>
              <span className="font-mono text-emerald-400">{formatCurrency(payPreviewNet)}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={savingPay} className="bg-emerald-600 hover:bg-emerald-500 text-white">
                {savingPay ? "Paying..." : "Confirm Payout & PV"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
