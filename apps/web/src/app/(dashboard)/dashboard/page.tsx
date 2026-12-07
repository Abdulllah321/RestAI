"use client";

import { useCallback, useMemo } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import type { WsMessage } from "@restai/types";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@restai/ui/components/card";
import { Badge } from "@restai/ui/components/badge";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  ChefHat,
  ClipboardList,
  DollarSign,
  ExternalLink,
  Flame,
  Grid3X3,
  PackageX,
  Receipt,
  RefreshCw,
  Smartphone,
  TrendingUp,
  Wallet,
  CalendarHeart,
} from "lucide-react";
import { Button, buttonVariants } from "@restai/ui/components/button";
import { cn, formatCurrency } from "@/lib/utils";
import { hasPermission } from "@/lib/permissions";
import { limaTodayRange } from "@/lib/date";
import { useAuthStore } from "@/stores/auth-store";
import {
  useDashboardStats,
  useRecentOrders,
  useLowStockAlerts,
  type RecentOrder,
  type LowStockItem,
} from "@/hooks/use-dashboard";
import { useTables, type TableRow } from "@/hooks/use-tables";
import { useCurrentCashSession } from "@/hooks/use-cash";
import { useBranchSettings } from "@/hooks/use-settings";
import { useMenuMargins, useTopItems } from "@/hooks/use-reports";
import { useWebSocket } from "@/hooks/use-websocket";
import { PageHeader } from "@/components/page-header";

const statusColors: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  confirmed: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  preparing: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  ready: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  served: "bg-muted text-muted-foreground",
  completed: "bg-muted text-muted-foreground",
  cancelled: "bg-destructive/15 text-destructive",
};

const statusLabels: Record<string, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  completed: "Completed",
  cancelled: "Cancelled",
};

const orderTypeLabels: Record<string, string> = {
  dine_in: "Dine-in (no table)",
  takeout: "Takeout",
  delivery: "Delivery",
};

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

interface StatCardProps {
  title: string;
  value: string;
  hint: string;
  icon: LucideIcon;
}

function StatCard({ title, value, hint, icon: Icon }: StatCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold tabular-nums">{value}</div>
        <p className="text-xs text-muted-foreground mt-1 leading-snug">{hint}</p>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const role = useAuthStore((s) => s.user?.role);
  const accessToken = useAuthStore((s) => s.accessToken);
  const selectedBranchId = useAuthStore((s) => s.selectedBranchId);
  const queryClient = useQueryClient();

  const canReadInventory = hasPermission(role, "inventory:read");
  const canReadCash = hasPermission(role, "cash:read");
  const canCreateOrders = hasPermission(role, "orders:create");

  const todayRange = useMemo(() => limaTodayRange(), []);

  const {
    data: stats,
    isLoading: statsLoading,
    isFetching: statsFetching,
    error: statsError,
    refetch: refetchStats,
  } = useDashboardStats();

  const {
    data: recentOrders,
    isLoading: ordersLoading,
    error: ordersError,
    refetch: refetchOrders,
  } = useRecentOrders(8);

  const {
    data: tablesData,
    isLoading: tablesLoading,
    error: tablesError,
    refetch: refetchTables,
  } = useTables();

  const {
    data: lowStock,
    error: lowStockError,
    refetch: refetchLowStock,
  } = useLowStockAlerts(canReadInventory);

  const { data: cashSession } = useCurrentCashSession(canReadCash);
  const { data: branchSettings } = useBranchSettings();
  const { data: topItems = [], isLoading: topLoading } = useTopItems(
    todayRange.start,
    todayRange.end,
    5,
  );
  const { data: margins = [] } = useMenuMargins(todayRange.start, todayRange.end);

  const handleWsMessage = useCallback(
    (msg: WsMessage) => {
      if (
        msg.type === "order:new" ||
        msg.type === "order:updated" ||
        msg.type === "order:item_status" ||
        msg.type === "order:cancelled" ||
        msg.type === "payment:voided" ||
        msg.type === "table:status" ||
        msg.type === "menu:availability"
      ) {
        void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        void queryClient.invalidateQueries({ queryKey: ["orders", "recent"] });
        void queryClient.invalidateQueries({ queryKey: ["tables"] });
        void queryClient.invalidateQueries({ queryKey: ["cash", "current"] });
        void queryClient.invalidateQueries({ queryKey: ["reports"] });
      }
    },
    [queryClient],
  );

  useWebSocket(
    selectedBranchId && accessToken ? [`branch:${selectedBranchId}`] : [],
    handleWsMessage,
    accessToken ?? undefined,
  );

  const orders: RecentOrder[] = recentOrders ?? [];
  const tableList: TableRow[] = tablesData?.tables ?? [];
  const lowStockItems: LowStockItem[] = lowStock ?? [];
  const marginByItem = useMemo(
    () => new Map(margins.map((m) => [m.menuItemId, m])),
    [margins],
  );

  const notCompleted = stats ? Math.max(stats.totalOrders - stats.completedOrders, 0) : 0;

  const statCards: StatCardProps[] = stats
    ? [
        {
          title: "Orders today",
          value: String(stats.totalOrders),
          hint:
            stats.totalOrders === 0
              ? "No orders have come in today yet."
              : notCompleted > 0
                ? `${stats.completedOrders} completed, ${notCompleted} still open.`
                : `All ${stats.completedOrders} orders today are completed.`,
          icon: ClipboardList,
        },
        {
          title: "Revenue today",
          value: formatCurrency(stats.revenueToday),
          hint:
            stats.completedOrders === 0
              ? "Counted once orders are completed and closed."
              : `From ${stats.completedOrders} completed orders today.`,
          icon: DollarSign,
        },
        {
          title: "Average ticket",
          value: formatCurrency(stats.averageOrderValue),
          hint:
            stats.completedOrders === 0
              ? "Calculated after the first closed order."
              : "Today's revenue divided by completed orders.",
          icon: Receipt,
        },
        {
          title: "Active orders",
          value: String(stats.activeOrders),
          hint: "Queued, confirmed, preparing, or ready to serve.",
          icon: TrendingUp,
        },
        {
          title: "Occupied tables",
          value: `${stats.occupiedTables}/${stats.totalTables}`,
          hint: "Tables with an active dine-in visit.",
          icon: Grid3X3,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={
          branchSettings?.name
            ? `Live operations & daily performance · ${branchSettings.name}`
            : "Live daily command center for your restaurant"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canCreateOrders && (
              <Link href="/pos" className={cn(buttonVariants(), "h-10")}>
                <Smartphone className="h-4 w-4 mr-2" aria-hidden="true" />
                New POS Order
              </Link>
            )}
            <Button
              variant="outline"
              className="h-10"
              aria-label="Refresh dashboard data"
              disabled={statsFetching}
              onClick={() => {
                void refetchStats();
                void refetchOrders();
                void refetchTables();
              }}
            >
              <RefreshCw
                className={`h-4 w-4 mr-2 ${statsFetching ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      {/* Quick Launch & Cash Register Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/kitchen"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
          >
            <ChefHat className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Kitchen Display
          </Link>
          <Link
            href="/tables"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
          >
            <Grid3X3 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Floor Plan
          </Link>
          <Link
            href="/orders"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
          >
            <ClipboardList className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Orders
          </Link>
          <Link
            href="/events"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
          >
            <CalendarHeart className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Events &amp; Catering
          </Link>
          <Link
            href="/reports"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
          >
            <BarChart3 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Reports &amp; Margins
          </Link>
          {branchSettings?.slug && branchSettings?.public_code && (
            <a
              href={`/${branchSettings.slug}/pickup/${branchSettings.public_code}`}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
            >
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
              Pickup Board
            </a>
          )}
        </div>

        {canReadCash && (
          <Link
            href="/caja"
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted/60",
              cashSession?.status === "open"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
            )}
          >
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            {cashSession?.status === "open" ? (
              <span>
                Register open · Expected drawer{" "}
                <strong className="tabular-nums">
                  {formatCurrency(cashSession.totals?.expected_cash ?? cashSession.opening_float)}
                </strong>
              </span>
            ) : (
              <span>Register closed · Open shift in Cash Drawer</span>
            )}
          </Link>
        )}
      </div>

      {/* Stock check error */}
      {canReadInventory && lowStockError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm text-destructive">
            Could not check ingredient stock: {(lowStockError as Error).message}
          </p>
          <Button
            variant="outline"
            className="h-10 shrink-0"
            onClick={() => refetchLowStock()}
          >
            <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {/* Low-stock alert */}
      {canReadInventory && !lowStockError && lowStockItems.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex gap-3">
              <PackageX
                className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  {lowStockItems.length === 1
                    ? "1 ingredient below minimum stock"
                    : `${lowStockItems.length} ingredients below minimum stock`}
                </p>
                <ul className="mt-1 space-y-0.5 text-sm text-amber-900/90 dark:text-amber-200/90">
                  {lowStockItems.slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <span className="font-medium">{item.name}</span>:{" "}
                      {Number(item.current_stock)} {item.unit} left (min{" "}
                      {Number(item.min_stock)} {item.unit})
                    </li>
                  ))}
                </ul>
                {lowStockItems.length > 5 && (
                  <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">
                    and {lowStockItems.length - 5} more.
                  </p>
                )}
              </div>
            </div>
            <Link
              href="/inventory"
              className={cn(buttonVariants({ variant: "outline" }), "h-10 shrink-0")}
            >
              View inventory
              <ArrowRight className="h-4 w-4 ml-2" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      {/* KPI cards */}
      {statsError ? (
        <div
          role="alert"
          className="p-4 rounded-lg border border-destructive/50 bg-destructive/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm text-destructive">
            Could not load statistics: {statsError.message}
          </p>
          <Button variant="outline" className="h-10" onClick={() => refetchStats()}>
            <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {statsLoading
            ? Array.from({ length: 5 }).map((_, i) => (
                <Card key={i}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-4" />
                  </CardHeader>
                  <CardContent>
                    <Skeleton className="h-8 w-20 mb-2" />
                    <Skeleton className="h-3 w-32" />
                  </CardContent>
                </Card>
              ))
            : statCards.map((stat) => <StatCard key={stat.title} {...stat} />)}
        </div>
      )}

      {/* Operational grid: Recent Orders + Top Dishes + Table Floor */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent Orders */}
        <Card className="lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent orders</CardTitle>
            <Link
              href="/orders"
              className="inline-flex items-center h-9 px-2 -mr-2 text-sm text-primary hover:underline rounded"
            >
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {ordersError ? (
              <div role="alert" className="text-center py-4">
                <p className="text-sm text-destructive mb-3">
                  Could not load orders: {(ordersError as Error).message}
                </p>
                <Button variant="outline" className="h-10" onClick={() => refetchOrders()}>
                  <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
                  Retry
                </Button>
              </div>
            ) : ordersLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-lg border">
                    <div>
                      <Skeleton className="h-4 w-20 mb-1" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                ))}
              </div>
            ) : orders.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-sm text-muted-foreground">
                  No orders today yet. New POS or QR orders will appear here live.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {orders.map((order) => {
                  const place =
                    order.table_number != null
                      ? `Table ${order.table_number}`
                      : orderTypeLabels[order.type] ?? "No table";
                  return (
                    <li
                      key={order.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-lg border"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-medium text-sm truncate">{order.order_number}</p>
                          {order.scheduled_for && (
                            <span
                              title={`Scheduled for ${new Date(order.scheduled_for).toLocaleString("en-US")}`}
                              className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                            >
                              <CalendarClock className="h-2.5 w-2.5" />
                              Scheduled
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {place}
                          {order.customer_name ? ` · ${order.customer_name}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${statusColors[order.status] || "bg-muted text-muted-foreground"}`}
                        >
                          {statusLabels[order.status] || order.status}
                        </span>
                        <span className="text-sm font-semibold tabular-nums">
                          {formatCurrency(order.total ?? 0)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Top Dishes & Margins Today */}
        <Card className="lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-primary" aria-hidden="true" />
              Today&apos;s top dishes
            </CardTitle>
            <Link
              href="/reports"
              className="inline-flex items-center h-9 px-2 -mr-2 text-sm text-primary hover:underline rounded"
            >
              Analytics
            </Link>
          </CardHeader>
          <CardContent>
            {topLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full rounded-lg" />
                ))}
              </div>
            ) : topItems.length === 0 ? (
              <div className="text-center py-6 space-y-2">
                <p className="text-sm text-muted-foreground">
                  No dish sales recorded yet today.
                </p>
                <Link
                  href="/menu"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  Browse menu
                </Link>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {topItems.map((item, idx) => {
                  const margin = marginByItem.get(item.menuItemId);
                  return (
                    <li
                      key={item.menuItemId}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-lg border"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">
                          <span className="text-muted-foreground mr-1.5 tabular-nums">
                            #{idx + 1}
                          </span>
                          {item.name}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {item.totalQuantity} sold
                          {margin?.hasRecipe && margin.marginPct != null
                            ? ` · ${margin.marginPct}% margin`
                            : ""}
                        </p>
                      </div>
                      <span className="text-sm font-semibold tabular-nums shrink-0">
                        {formatCurrency(item.totalRevenue)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Table Activity */}
        <Card className="lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Table activity</CardTitle>
            <Link
              href="/tables"
              className="inline-flex items-center h-9 px-2 -mr-2 text-sm text-primary hover:underline rounded"
            >
              View floor
            </Link>
          </CardHeader>
          <CardContent>
            {tablesError ? (
              <div role="alert" className="text-center py-4">
                <p className="text-sm text-destructive mb-3">
                  Could not load tables: {(tablesError as Error).message}
                </p>
                <Button variant="outline" className="h-10" onClick={() => refetchTables()}>
                  <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
                  Retry
                </Button>
              </div>
            ) : tablesLoading ? (
              <div className="grid grid-cols-4 gap-2.5">
                {Array.from({ length: 12 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-square rounded-lg" />
                ))}
              </div>
            ) : tableList.length === 0 ? (
              <div className="text-center py-6 space-y-3">
                <p className="text-sm text-muted-foreground">
                  No tables configured in this branch yet.
                </p>
                <Link
                  href="/tables"
                  className={cn(buttonVariants({ variant: "outline" }), "h-10")}
                >
                  Configure tables
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
                {tableList.map((table) => {
                  const occupied = table.status === "occupied";
                  const reserved = table.status === "reserved";
                  const maintenance = table.status === "maintenance";
                  return (
                    <Link
                      key={table.id}
                      href="/tables"
                      title={`Table ${table.number} · ${table.capacity} seats · ${table.status}`}
                      className={cn(
                        "aspect-square rounded-lg flex flex-col items-center justify-center text-sm font-medium border transition-colors hover:opacity-90",
                        occupied
                          ? "border-blue-500/60 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                          : reserved
                            ? "border-amber-500/60 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                            : maintenance
                              ? "border-dashed border-border bg-muted/20 text-muted-foreground/50"
                              : "border-border bg-muted/40 text-muted-foreground",
                      )}
                    >
                      <span className="text-base font-bold tabular-nums">{table.number}</span>
                      <span className="text-[10px]">
                        {occupied
                          ? "Occupied"
                          : reserved
                            ? "Reserved"
                            : maintenance
                              ? "Out"
                              : `${table.capacity}p`}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Subtle footer badge summarizing active margin coverage */}
      {margins.some((m) => m.hasRecipe) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            Recipe COGS active on{" "}
            <Badge variant="secondary" className="mx-1">
              {margins.filter((m) => m.hasRecipe).length} dishes
            </Badge>
            with real-time stock alerts and branch-timezone reporting.
          </span>
          <Link href="/inventory" className="text-primary hover:underline font-medium">
            Manage recipes &amp; stock →
          </Link>
        </div>
      )}
    </div>
  );
}
