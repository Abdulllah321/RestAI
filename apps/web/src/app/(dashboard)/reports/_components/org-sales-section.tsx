"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@restai/ui/components/card";
import { Button } from "@restai/ui/components/button";
import { Download, RefreshCw } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { downloadCsv, csvMoney } from "@/lib/csv";
import { formatCivilDate } from "@/lib/date";
import { useOrgSales, type OrgBranchSalesRow } from "@/hooks/use-reports";
import { SortableTable, type SortColumn } from "./sortable-table";
import { methodLabel } from "./method-labels";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

interface OrgSalesSectionProps {
  startDate: string;
  endDate: string;
  /** Solo se pide el consolidado cuando la pestaña está visible. */
  enabled: boolean;
}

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
 * Consolidado multi-sede.
 *
 * Sin esto, el dueño de una cadena entraba una vez por sede y sumaba en Excel.
 * Las sedes que vendieron cero salen igualmente en la tabla: si desaparecieran,
 * la lectura sería "faltan datos" en vez de "esa sede no vendió nada".
 */
export function OrgSalesSection({ startDate, endDate, enabled }: OrgSalesSectionProps) {
  const { data, isLoading, isFetching, error, refetch } = useOrgSales(
    startDate,
    endDate,
    enabled,
  );

  const branches = data?.branches ?? [];
  const totals = data?.totals;
  const paymentMethods = data?.paymentMethods ?? [];
  const periodLabel = `${formatCivilDate(startDate)} – ${formatCivilDate(endDate)}`;

  const exportBranches = () => {
    const rows: (OrgBranchSalesRow & { isTotal?: boolean })[] = [...branches];
    if (totals) {
      rows.push({
        branchId: "__total__",
        branchName: "TOTAL",
        branchSlug: "",
        isActive: true,
        totalOrders: totals.totalOrders,
        totalRevenue: totals.totalRevenue,
        totalTax: totals.totalTax,
        totalDiscount: totals.totalDiscount,
        averageOrderValue: totals.averageOrderValue,
        isTotal: true,
      });
    }
    downloadCsv(
      `branch_summary_${startDate}_${endDate}`,
      [
        { header: "Branch", value: (r: OrgBranchSalesRow & { isTotal?: boolean }) => r.branchName },
        {
          header: "Status",
          value: (r: OrgBranchSalesRow & { isTotal?: boolean }) =>
            r.isTotal ? "" : r.isActive ? "Active" : "Inactive",
        },
        { header: "Orders", value: (r: OrgBranchSalesRow) => r.totalOrders },
        { header: "Revenue (S/)", value: (r: OrgBranchSalesRow) => csvMoney(r.totalRevenue) },
        { header: "IGV / VAT (S/)", value: (r: OrgBranchSalesRow) => csvMoney(r.totalTax) },
        { header: "Discounts (S/)", value: (r: OrgBranchSalesRow) => csvMoney(r.totalDiscount) },
        {
          header: "Avg. ticket (S/)",
          value: (r: OrgBranchSalesRow) => csvMoney(r.averageOrderValue),
        },
      ],
      rows,
    );
  };

  const columns: SortColumn<OrgBranchSalesRow>[] = [
    {
      key: "name",
      header: "Branch",
      value: (r) => r.branchName,
      defaultDirection: "asc",
      cell: (r) => (
        <div>
          <p className="font-medium">{r.branchName}</p>
          {!r.isActive && (
            <p className="text-xs text-muted-foreground">Branch deactivated</p>
          )}
        </div>
      ),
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
      key: "tax",
      header: "IGV / VAT",
      value: (r) => r.totalTax,
      align: "right",
      cell: (r) => formatCurrency(r.totalTax),
    },
    {
      key: "discount",
      header: "Discounts",
      value: (r) => r.totalDiscount,
      align: "right",
      cell: (r) => formatCurrency(r.totalDiscount),
    },
    {
      key: "avg",
      header: "Avg. ticket",
      value: (r) => r.averageOrderValue,
      align: "right",
      cell: (r) => formatCurrency(r.averageOrderValue),
    },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <CardTitle>All branches summary</CardTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Completed sales from {periodLabel}, branch by branch with organization total.
          </p>
        </div>
        {isFetching && !isLoading && (
          <span className="text-xs text-muted-foreground inline-flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Updating…
          </span>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {error ? (
          <div
            role="alert"
            className="p-4 rounded-lg border border-destructive/50 bg-destructive/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <p className="text-sm text-destructive">
              Could not load summary: {(error as Error).message}
            </p>
            <Button variant="outline" className="h-10" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[68px]" />
              ))}
            </div>
            <Skeleton className="h-48 w-full" />
          </div>
        ) : branches.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            You have no assigned branches, so there is nothing to summarize.
          </p>
        ) : (
          <>
            {totals && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Figure
                  label="Branches"
                  value={String(totals.branches)}
                  hint="Includes branches with no sales"
                />
                <Figure label="Completed orders" value={String(totals.totalOrders)} />
                <Figure label="Chain revenue" value={formatCurrency(totals.totalRevenue)} />
                <Figure
                  label="Avg. ticket"
                  value={formatCurrency(totals.averageOrderValue)}
                  hint="Revenue ÷ orders across the chain"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Breakdown by branch</h3>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={exportBranches}
              >
                <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                Export summary (CSV)
              </Button>
            </div>

            <SortableTable
              columns={columns}
              rows={branches}
              rowKey={(r) => r.branchId}
              initialSort={{ key: "revenue", direction: "desc" }}
              caption="Sales by branch in the selected period"
              emptyMessage="No branches to display."
              footer={
                totals && (
                  <tr className="font-semibold">
                    <td className="py-2 px-2">Chain total</td>
                    <td className="py-2 px-2 text-right tabular-nums">{totals.totalOrders}</td>
                    <td className="py-2 px-2 text-right tabular-nums">
                      {formatCurrency(totals.totalRevenue)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">
                      {formatCurrency(totals.totalTax)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">
                      {formatCurrency(totals.totalDiscount)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">
                      {formatCurrency(totals.averageOrderValue)}
                    </td>
                  </tr>
                )
              }
            />

            <section className="space-y-3">
              <h3 className="font-semibold">Chain payment methods</h3>
              {paymentMethods.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No payments recorded in this period.
                </p>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {paymentMethods.map((pm) => (
                    <li
                      key={pm.name}
                      className="flex items-center justify-between rounded-lg border p-3"
                    >
                      <span className="text-sm">{methodLabel(pm.name)}</span>
                      <span className="text-sm font-medium tabular-nums">
                        {formatCurrency(pm.amount)}{" "}
                        <span className="text-muted-foreground font-normal">({pm.value}%)</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
