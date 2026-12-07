"use client";

import { useState } from "react";
import { Button } from "@restai/ui/components/button";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Badge } from "@restai/ui/components/badge";
import {
  Wallet,
  LockKeyhole,
  Unlock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { formatCurrency, cn } from "@/lib/utils";
import { downloadCsv, csvMoney } from "@/lib/csv";
import { formatCivilDate } from "@/lib/date";
import {
  useCurrentCashSession,
  useCashSessions,
  useOpenCashSession,
  useCloseCashSession,
  type CashSession,
} from "@/hooks/use-cash";
import { ConfirmDialog } from "@/components/confirm-dialog";

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  yape: "Yape",
  plin: "Plin",
  transfer: "Transfer",
  other: "Other",
};

/** "12,50" o "12.50" -> 1250 céntimos. Devuelve null si no es un importe válido. */
function parseAmountToCents(input: string): number | null {
  const cleaned = input.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(parseFloat(cleaned) * 100);
}

function StatTile({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "neutral" | "good" | "bad" | "warn";
}) {
  const tones = {
    neutral: "border-border bg-card",
    good: "border-green-500/40 bg-green-500/10",
    bad: "border-red-500/40 bg-red-500/10",
    warn: "border-amber-500/40 bg-amber-500/10",
  } as const;
  return (
    <div className={cn("rounded-xl border p-4", tones[tone])}>
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function CajaPage() {
  const { data: current, isLoading, refetch, isFetching } = useCurrentCashSession();
  const { data: history } = useCashSessions({ limit: 30 });
  const openCash = useOpenCashSession();
  const closeCash = useCloseCashSession();

  const [openingFloat, setOpeningFloat] = useState("");
  const [openingNotes, setOpeningNotes] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const totals = current?.totals;

  // La diferencia se calcula EN VIVO mientras el cajero teclea, para que vea el
  // descuadre antes de confirmar el cierre y pueda recontar.
  const countedCents = parseAmountToCents(countedCash);
  const previewDifference =
    countedCents !== null && totals ? countedCents - totals.expected_cash : null;

  /**
   * Propinas cobradas en efectivo.
   *
   * Están FÍSICAMENTE en el cajón, pero NO entran en `expected_cash`: la cifra
   * auditada es fondo + ventas en efectivo, y `difference` se calcula siempre
   * contra ella. Consecuencia práctica: si el local guarda las propinas en el
   * cajón hasta el reparto, todo cierre muestra un "sobrante" exactamente igual
   * a las propinas, y el cajero no entiende por qué. La fórmula no se toca; lo
   * que faltaba era EXPLICARLA, enseñando también `expected_cash_with_tips`.
   */
  const propinasEnEfectivo = totals?.cash_tips ?? 0;
  const diferenciaConPropinas =
    countedCents !== null && totals ? countedCents - totals.expected_cash_with_tips : null;

  const handleOpen = () => {
    const cents = parseAmountToCents(openingFloat || "0");
    if (cents === null) {
      toast.error("Opening float is not a valid amount");
      return;
    }
    openCash.mutate(
      { openingFloat: cents, openingNotes: openingNotes.trim() || undefined },
      {
        onSuccess: () => {
          toast.success("Cash drawer opened");
          setOpeningFloat("");
          setOpeningNotes("");
        },
        onError: (err: any) => {
          const code = err?.code ?? err?.error?.code;
          toast.error(
            code === "CONFLICT"
              ? "A cash drawer is already open at this branch"
              : err?.message || "Could not open cash drawer",
          );
        },
      },
    );
  };

  const handleClose = () => {
    if (countedCents === null) {
      toast.error("Enter the counted cash");
      return;
    }
    closeCash.mutate(
      { countedCash: countedCents, closingNotes: closingNotes.trim() || undefined },
      {
        onSuccess: (session) => {
          const diff = session?.difference ?? 0;
          if (diff === 0) toast.success("Cash drawer closed and balanced");
          else if (diff > 0)
            toast.warning(
              propinasEnEfectivo > 0
                ? `Cash drawer closed with an overage of ${formatCurrency(diff)}. Remember that ${formatCurrency(propinasEnEfectivo)} are cash tips, which do not count as sales.`
                : `Cash drawer closed with an overage of ${formatCurrency(diff)}`,
            );
          else toast.warning(`Cash drawer closed with a shortage of ${formatCurrency(Math.abs(diff))}`);
          setCountedCash("");
          setClosingNotes("");
          setConfirmCloseOpen(false);
        },
        onError: (err: any) => {
          toast.error(err?.message || "Could not close cash drawer");
          setConfirmCloseOpen(false);
        },
      },
    );
  };

  const exportHistory = () => {
    downloadCsv(
      "cash_sessions",
      [
        { header: "Date", value: (s: CashSession) => formatCivilDate(s.business_date) },
        { header: "Status", value: (s: CashSession) => (s.status === "open" ? "Open" : "Closed") },
        { header: "Opened by", value: (s: CashSession) => s.opened_by_name ?? "" },
        { header: "Closed by", value: (s: CashSession) => s.closed_by_name ?? "" },
        { header: "Opening float (S/)", value: (s: CashSession) => csvMoney(s.opening_float) },
        { header: "Expected (S/)", value: (s: CashSession) => csvMoney(s.expected_cash ?? 0) },
        { header: "Counted (S/)", value: (s: CashSession) => csvMoney(s.counted_cash ?? 0) },
        { header: "Difference (S/)", value: (s: CashSession) => csvMoney(s.difference ?? 0) },
      ],
      history?.data ?? [],
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Cash Register</h1>
          <p className="text-muted-foreground">
            Open the shift with a starting float, take payments, and reconcile cash at close.
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
          <RefreshCw className={cn("mr-2 h-4 w-4", isFetching && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-muted" />
      ) : !current ? (
        /* ── Sin caja abierta ─────────────────────────────────────────── */
        <div className="rounded-xl border p-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-xl bg-primary/10 p-3">
              <Unlock className="h-6 w-6 text-primary" />
            </div>
            <div>
              <h2 className="font-semibold">No open cash drawer</h2>
              <p className="text-sm text-muted-foreground">
                Open the drawer at the start of the shift so you can reconcile it later.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="opening-float">Opening float (S/)</Label>
              <Input
                id="opening-float"
                inputMode="decimal"
                placeholder="0.00"
                value={openingFloat}
                onChange={(e) => setOpeningFloat(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Starting change in the drawer. Leave 0 if none.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="opening-notes">Notes (optional)</Label>
              <Input
                id="opening-notes"
                placeholder="e.g., morning shift, register 1"
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
              />
            </div>
          </div>

          <Button className="mt-4 h-11" onClick={handleOpen} disabled={openCash.isPending}>
            <Wallet className="mr-2 h-4 w-4" />
            {openCash.isPending ? "Opening..." : "Open cash drawer"}
          </Button>
        </div>
      ) : (
        /* ── Caja abierta ─────────────────────────────────────────────── */
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-green-500/40 bg-green-500/10 p-4">
            <CheckCircle2 className="h-5 w-5 text-green-600" />
            <div className="flex-1">
              <p className="font-semibold">
                Cash drawer open · {formatCivilDate(current.business_date)}
              </p>
              <p className="text-sm text-muted-foreground">
                Opened by {current.opened_by_name ?? "—"} with a float of{" "}
                {formatCurrency(current.opening_float)}
              </p>
            </div>
          </div>

          {totals && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <StatTile
                  label="Expected cash"
                  value={formatCurrency(totals.expected_cash)}
                  hint="Float + cash sales (excluding tips)"
                  tone="warn"
                />
                <StatTile
                  label="Cash tips"
                  value={formatCurrency(totals.cash_tips)}
                  hint={
                    propinasEnEfectivo > 0
                      ? `If kept in the drawer, you'll count ${formatCurrency(totals.expected_cash_with_tips)}`
                      : `Shift tips: ${formatCurrency(totals.tips_total)}`
                  }
                />
                <StatTile
                  label="Shift sales"
                  value={formatCurrency(totals.total_sales)}
                  hint={`${totals.payment_count} payments · ${totals.order_count} orders`}
                />
                <StatTile
                  label="Other methods"
                  value={formatCurrency(totals.non_cash_sales)}
                  hint="Not counted in the drawer"
                />
                <StatTile
                  label="Voided"
                  value={formatCurrency(totals.voided_total)}
                  hint={`${totals.voided_count} voided payments`}
                  tone={totals.voided_count > 0 ? "bad" : "neutral"}
                />
              </div>

              <div className="rounded-xl border">
                <div className="border-b px-4 py-3">
                  <h3 className="font-semibold">Breakdown by method</h3>
                </div>
                <div className="divide-y">
                  {totals.by_method.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                      No payments recorded yet during this shift.
                    </p>
                  ) : (
                    totals.by_method.map((m) => (
                      <div key={m.method} className="flex items-center justify-between px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">
                            {METHOD_LABELS[m.method] ?? m.method}
                          </span>
                          <Badge variant="secondary" className="text-xs">
                            {m.count}
                          </Badge>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">{formatCurrency(m.total)}</p>
                          {m.tips > 0 && (
                            <p className="text-xs text-muted-foreground">
                              Tips {formatCurrency(m.tips)}
                            </p>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border p-6">
                <div className="mb-4 flex items-center gap-3">
                  <div className="rounded-xl bg-amber-500/10 p-3">
                    <LockKeyhole className="h-6 w-6 text-amber-600" />
                  </div>
                  <div>
                    <h2 className="font-semibold">Close cash drawer</h2>
                    <p className="text-sm text-muted-foreground">
                      Count the cash in the drawer and enter it. We'll compare it against the expected amount.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="counted-cash">Counted cash (S/)</Label>
                    <Input
                      id="counted-cash"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={countedCash}
                      onChange={(e) => setCountedCash(e.target.value)}
                      className="h-12 text-lg tabular-nums"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="closing-notes">Closing notes (optional)</Label>
                    <Input
                      id="closing-notes"
                      placeholder="e.g., short change from table 4"
                      value={closingNotes}
                      onChange={(e) => setClosingNotes(e.target.value)}
                    />
                  </div>
                </div>

                {previewDifference !== null && (
                  <div
                    className={cn(
                      "mt-4 flex items-center gap-3 rounded-xl border p-4",
                      previewDifference === 0
                        ? "border-green-500/40 bg-green-500/10"
                        : "border-amber-500/40 bg-amber-500/10",
                    )}
                  >
                    {previewDifference === 0 ? (
                      <CheckCircle2 className="h-5 w-5 text-green-600" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-amber-600" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {previewDifference === 0
                          ? "Drawer balances"
                          : previewDifference > 0
                            ? `Over by ${formatCurrency(previewDifference)}`
                            : `Short by ${formatCurrency(Math.abs(previewDifference))}`}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Expected {formatCurrency(totals.expected_cash)} · Counted{" "}
                        {formatCurrency(countedCents ?? 0)}
                      </p>
                      {/* La explicación del "sobrante" que desconcierta en todo
                          cierre con propinas en efectivo. */}
                      {propinasEnEfectivo > 0 && diferenciaConPropinas !== null && (
                        <p className="mt-2 text-sm">
                          This difference is calculated against the expected total{" "}
                          <strong>without tips</strong>, which is the recorded figure.
                          Cash tips for this shift are{" "}
                          {formatCurrency(propinasEnEfectivo)}: if they are still in the
                          drawer, you should count {formatCurrency(totals.expected_cash_with_tips)} and,
                          against that reference,{" "}
                          {diferenciaConPropinas === 0
                            ? "the drawer balances exactly"
                            : diferenciaConPropinas > 0
                              ? `it is over by ${formatCurrency(diferenciaConPropinas)}`
                              : `it is short by ${formatCurrency(Math.abs(diferenciaConPropinas))}`}
                          .
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <Button
                  className="mt-4 h-11"
                  variant="destructive"
                  disabled={countedCents === null || closeCash.isPending}
                  onClick={() => setConfirmCloseOpen(true)}
                >
                  <LockKeyhole className="mr-2 h-4 w-4" />
                  Close cash drawer
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Historial */}
      <div className="rounded-xl border">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="font-semibold">Previous sessions</h3>
          <Button
            variant="outline"
            size="sm"
            disabled={!history?.data?.length}
            onClick={exportHistory}
          >
            <Download className="mr-2 h-4 w-4" />
            Export CSV
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="p-3 text-left font-medium text-muted-foreground">Date</th>
                <th className="p-3 text-left font-medium text-muted-foreground">Cashier</th>
                <th className="p-3 text-right font-medium text-muted-foreground">Expected</th>
                <th className="p-3 text-right font-medium text-muted-foreground">Counted</th>
                <th className="p-3 text-right font-medium text-muted-foreground">Difference</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(history?.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    No closed cash sessions yet.
                  </td>
                </tr>
              ) : (
                (history?.data ?? []).map((s) => (
                  <tr key={s.id}>
                    <td className="p-3">
                      {formatCivilDate(s.business_date)}
                      {s.status === "open" && (
                        <Badge variant="secondary" className="ml-2 text-xs">
                          Open
                        </Badge>
                      )}
                    </td>
                    <td className="p-3">{s.closed_by_name ?? s.opened_by_name ?? "—"}</td>
                    <td className="p-3 text-right tabular-nums">
                      {s.expected_cash !== null ? formatCurrency(s.expected_cash) : "—"}
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {s.counted_cash !== null ? formatCurrency(s.counted_cash) : "—"}
                    </td>
                    <td
                      className={cn(
                        "p-3 text-right font-medium tabular-nums",
                        s.difference === null
                          ? ""
                          : s.difference === 0
                            ? "text-green-600"
                            : "text-red-600",
                      )}
                    >
                      {s.difference !== null ? formatCurrency(s.difference) : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCloseOpen}
        onOpenChange={setConfirmCloseOpen}
        title="Close shift cash drawer?"
        description={
          previewDifference === null
            ? "The cash drawer will be closed."
            : previewDifference === 0
              ? "The cash drawer balances exactly. Once closed, it cannot be reopened."
              : `There is a difference of ${formatCurrency(previewDifference)}. It will be recorded under your name and cannot be reopened.${
                  previewDifference > 0 && propinasEnEfectivo > 0
                    ? ` Of that amount, ${formatCurrency(propinasEnEfectivo)} are cash tips: if kept in the drawer, an overage is expected.`
                    : ""
                }`
        }
        confirmLabel="Close cash drawer"
        loading={closeCash.isPending}
        onConfirm={handleClose}
      />
    </div>
  );
}
