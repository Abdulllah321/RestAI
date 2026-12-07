"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@restai/ui/components/card";
import { Button } from "@restai/ui/components/button";
import { Download, RefreshCw } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { roleLabel } from "@/lib/permissions";
import { downloadCsv, csvMoney } from "@/lib/csv";
import { formatCivilDate } from "@/lib/date";
import {
  useStaffSales,
  type StaffCashierRow,
  type StaffVoidRow,
  type StaffWaiterRow,
} from "@/hooks/use-reports";
import { SortableTable, type SortColumn } from "./sortable-table";
import { methodLabel } from "./method-labels";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

interface StaffSalesSectionProps {
  startDate: string;
  endDate: string;
}

/**
 * Rol de una fila de personal.
 *
 * `roleLabel` solo conoce los roles del staff y devuelve "Personal" para
 * cualquier otra cosa. Las filas sin usuario (el autoservicio por QR llega con
 * role "customer", y los cobros antiguos sin autoría con role null) acababan
 * etiquetadas como "Personal", que es justo lo contrario de lo que son.
 */
function waiterRoleLabel(row: StaffWaiterRow): string {
  if (!row.userId) return "Diner";
  return row.role ? roleLabel(row.role) : "—";
}

function staffRoleLabel(userId: string | null, role: string | null): string {
  if (!userId || !role) return "—";
  return roleLabel(role);
}

/** Resumen de una cifra del periodo. */
function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-bold tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

/**
 * Ventas por empleado.
 *
 * Es la primera pregunta de cualquier dueño ("¿quién vende más?, ¿quién cobró
 * el turno?, ¿quién anula cobros?") y hasta ahora no había forma de
 * responderla sin abrir la base de datos.
 */
export function StaffSalesSection({ startDate, endDate }: StaffSalesSectionProps) {
  const { data, isLoading, isFetching, error, refetch } = useStaffSales(startDate, endDate);

  const waiters = data?.waiters ?? [];
  const cashiers = data?.cashiers ?? [];
  const voids = data?.voids ?? [];
  const totals = data?.totals;

  const periodLabel = `${formatCivilDate(startDate)} – ${formatCivilDate(endDate)}`;
  const fileSuffix = `${startDate}_${endDate}`;

  const exportWaiters = () => {
    downloadCsv(
      `sales_by_waiter_${fileSuffix}`,
      [
        { header: "Waiter", value: (r: StaffWaiterRow) => r.name },
        { header: "Role", value: (r: StaffWaiterRow) => waiterRoleLabel(r) },
        { header: "Orders", value: (r: StaffWaiterRow) => r.totalOrders },
        { header: "Revenue (S/)", value: (r: StaffWaiterRow) => csvMoney(r.totalRevenue) },
        {
          header: "Avg. ticket (S/)",
          value: (r: StaffWaiterRow) => csvMoney(r.averageOrderValue),
        },
      ],
      waiters,
    );
  };

  const exportCashiers = () => {
    downloadCsv(
      `collections_by_cashier_${fileSuffix}`,
      [
        { header: "Cashier", value: (r: StaffCashierRow) => r.name },
        { header: "Role", value: (r: StaffCashierRow) => staffRoleLabel(r.userId, r.role) },
        { header: "Payments", value: (r: StaffCashierRow) => r.paymentsCount },
        { header: "Total collected (S/)", value: (r: StaffCashierRow) => csvMoney(r.totalCollected) },
        { header: "Tips (S/)", value: (r: StaffCashierRow) => csvMoney(r.totalTips) },
        {
          header: "Breakdown by method",
          value: (r: StaffCashierRow) =>
            r.byMethod
              .map((m) => `${methodLabel(m.method)}: ${csvMoney(m.amount)} (${m.count})`)
              .join(" | "),
        },
      ],
      cashiers,
    );
  };

  const exportVoids = () => {
    downloadCsv(
      `voids_${fileSuffix}`,
      [
        { header: "User", value: (r: StaffVoidRow) => r.name },
        { header: "Role", value: (r: StaffVoidRow) => staffRoleLabel(r.userId, r.role) },
        { header: "Voids", value: (r: StaffVoidRow) => r.count },
        { header: "Voided amount (S/)", value: (r: StaffVoidRow) => csvMoney(r.amount) },
      ],
      voids,
    );
  };

  const waiterColumns: SortColumn<StaffWaiterRow>[] = [
    {
      key: "name",
      header: "Waiter",
      value: (r) => r.name,
      defaultDirection: "asc",
      cell: (r) => (
        <div>
          <p className="font-medium">{r.name}</p>
          {r.userId === null && (
            <p className="text-xs text-muted-foreground">Self-service orders placed by diner</p>
          )}
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      value: (r) => waiterRoleLabel(r),
      defaultDirection: "asc",
      cell: (r) => waiterRoleLabel(r),
    },
    { key: "orders", header: "Orders", value: (r) => r.totalOrders, align: "right" },
    {
      key: "revenue",
      header: "Revenue",
      value: (r) => r.totalRevenue,
      align: "right",
      cell: (r) => <span className="font-medium">{formatCurrency(r.totalRevenue)}</span>,
    },
    {
      key: "avg",
      header: "Avg. ticket",
      value: (r) => r.averageOrderValue,
      align: "right",
      cell: (r) => formatCurrency(r.averageOrderValue),
    },
  ];

  const cashierColumns: SortColumn<StaffCashierRow>[] = [
    {
      key: "name",
      header: "Cashier",
      value: (r) => r.name,
      defaultDirection: "asc",
      cell: (r) => <span className="font-medium">{r.name}</span>,
    },
    {
      key: "role",
      header: "Role",
      value: (r) => staffRoleLabel(r.userId, r.role),
      defaultDirection: "asc",
      cell: (r) => staffRoleLabel(r.userId, r.role),
    },
    { key: "count", header: "Payments", value: (r) => r.paymentsCount, align: "right" },
    {
      key: "collected",
      header: "Total collected",
      value: (r) => r.totalCollected,
      align: "right",
      cell: (r) => <span className="font-medium">{formatCurrency(r.totalCollected)}</span>,
    },
    {
      key: "tips",
      header: "Tips",
      value: (r) => r.totalTips,
      align: "right",
      cell: (r) => formatCurrency(r.totalTips),
    },
    {
      key: "methods",
      header: "By method",
      value: (r) => r.byMethod.length,
      sortable: false,
      cell: (r) => (
        <ul className="space-y-0.5">
          {r.byMethod.map((m) => (
            <li key={m.method} className="text-xs text-muted-foreground whitespace-nowrap">
              {methodLabel(m.method)}: {formatCurrency(m.amount)} ({m.count})
            </li>
          ))}
        </ul>
      ),
    },
  ];

  const voidColumns: SortColumn<StaffVoidRow>[] = [
    {
      key: "name",
      header: "User",
      value: (r) => r.name,
      defaultDirection: "asc",
      cell: (r) => <span className="font-medium">{r.name}</span>,
    },
    {
      key: "role",
      header: "Role",
      value: (r) => staffRoleLabel(r.userId, r.role),
      defaultDirection: "asc",
      cell: (r) => staffRoleLabel(r.userId, r.role),
    },
    { key: "count", header: "Voids", value: (r) => r.count, align: "right" },
    {
      key: "amount",
      header: "Voided amount",
      value: (r) => r.amount,
      align: "right",
      cell: (r) => <span className="font-medium">{formatCurrency(r.amount)}</span>,
    },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <CardTitle>Sales by staff</CardTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Who took each order and who recorded each payment, from {periodLabel}.
          </p>
        </div>
        {isFetching && !isLoading && (
          <span className="text-xs text-muted-foreground inline-flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Updating…
          </span>
        )}
      </CardHeader>
      <CardContent className="space-y-8">
        {error ? (
          <div
            role="alert"
            className="p-4 rounded-lg border border-destructive/50 bg-destructive/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <p className="text-sm text-destructive">
              Could not load staff sales: {(error as Error).message}
            </p>
            <Button variant="outline" className="h-10" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-[68px]" />
              ))}
            </div>
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <>
            {totals && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Figure
                  label="Completed orders"
                  value={String(totals.totalOrders)}
                  hint="Distributed among those who took them"
                />
                <Figure label="Revenue" value={formatCurrency(totals.totalRevenue)} />
                <Figure
                  label="Collected at register"
                  value={formatCurrency(totals.totalCollected)}
                  hint="Excluding voided payments"
                />
                <Figure label="Tips" value={formatCurrency(totals.totalTips)} />
                <Figure
                  label="Voided"
                  value={formatCurrency(totals.voidedAmount)}
                  hint="Payments reversed in the period"
                />
              </div>
            )}

            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Sales by waiter</h3>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={waiters.length === 0}
                  onClick={exportWaiters}
                >
                  <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                  Export (CSV)
                </Button>
              </div>
              <SortableTable
                columns={waiterColumns}
                rows={waiters}
                rowKey={(r) => r.userId ?? "autoservicio"}
                initialSort={{ key: "revenue", direction: "desc" }}
                caption="Sales by waiter in the selected period"
                emptyMessage="No completed orders in this period, so there are no sales to attribute."
              />
            </section>

            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Collections by cashier</h3>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={cashiers.length === 0}
                  onClick={exportCashiers}
                >
                  <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                  Export (CSV)
                </Button>
              </div>
              <SortableTable
                columns={cashierColumns}
                rows={cashiers}
                rowKey={(r) => r.userId ?? "sin-registrar"}
                initialSort={{ key: "collected", direction: "desc" }}
                caption="Collections by cashier in the selected period"
                emptyMessage="No payments recorded in this period."
              />
            </section>

            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Payment voids</h3>
                  <p className="text-xs text-muted-foreground">
                    A cashier with many voids is a classic red flag worth reviewing.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={voids.length === 0}
                  onClick={exportVoids}
                >
                  <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                  Export (CSV)
                </Button>
              </div>
              <SortableTable
                columns={voidColumns}
                rows={voids}
                rowKey={(r) => r.userId ?? "sin-registrar"}
                initialSort={{ key: "amount", direction: "desc" }}
                caption="Payment voids in the selected period"
                emptyMessage="No payments were voided in this period."
              />
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
