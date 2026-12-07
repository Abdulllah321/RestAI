"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@restai/ui/components/card";
import { formatCurrency } from "@/lib/utils";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

interface ReportStatsProps {
  totalOrders: number;
  totalRevenue: number;
  avgOrder: number;
  totalTax: number;
  isLoading: boolean;
}

interface FigureProps {
  title: string;
  value: string;
  /** Qué cuenta exactamente el número: sin esto, los KPI parecen contradecirse. */
  hint: string;
  isLoading: boolean;
  skeletonWidth: string;
}

function Figure({ title, value, hint, isLoading, skeletonWidth }: FigureProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className={`h-8 ${skeletonWidth}`} />
        ) : (
          <>
            <div className="text-2xl font-bold tabular-nums">{value}</div>
            <p className="text-xs text-muted-foreground mt-1 leading-snug">{hint}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ReportStats({
  totalOrders,
  totalRevenue,
  avgOrder,
  totalTax,
  isLoading,
}: ReportStatsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Figure
        title="Completed orders"
        value={String(totalOrders)}
        hint="Orders that were closed. Cancelled and still-open orders are excluded."
        isLoading={isLoading}
        skeletonWidth="w-16"
      />
      <Figure
        title="Revenue"
        value={formatCurrency(totalRevenue)}
        hint="Sum of those completed orders, taxes included."
        isLoading={isLoading}
        skeletonWidth="w-28"
      />
      <Figure
        title="Average ticket"
        value={formatCurrency(avgOrder)}
        hint="Revenue divided by completed orders."
        isLoading={isLoading}
        skeletonWidth="w-24"
      />
      <Figure
        title="IGV / VAT collected"
        value={formatCurrency(totalTax)}
        hint="Tax already included in the revenue above."
        isLoading={isLoading}
        skeletonWidth="w-24"
      />
    </div>
  );
}
