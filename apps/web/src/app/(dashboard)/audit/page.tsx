"use client";

import { useState } from "react";
import { Button } from "@restai/ui/components/button";
import { Badge } from "@restai/ui/components/badge";
import { Label } from "@restai/ui/components/label";
import { DatePicker } from "@restai/ui/components/date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@restai/ui/components/select";
import { ScrollText, RefreshCw, Download, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatDate } from "@/lib/utils";
import { downloadCsv } from "@/lib/csv";
import { limaLastDaysRange } from "@/lib/date";
import { useAuditLogs, useAuditFilters, type AuditLog } from "@/hooks/use-audit";
import { ChangeList } from "./_components/change-list";

/** Verbo canónico -> frase en español. Lo que no esté aquí se muestra tal cual. */
const ACTION_LABELS: Record<string, string> = {
  "payment.create": "Recorded a payment",
  "payment.void": "Voided a payment",
  "order.create": "Created an order",
  "order.cancel": "Cancelled an order",
  "order.void": "Voided a sale",
  "order.status_change": "Changed an order status",
  "order_item.cancel": "Cancelled a dish",
  "cash.open": "Opened register",
  "cash.close": "Closed register",
  "settings.update": "Updated settings",
  "branch.update": "Updated a branch",
  "branch.create": "Created a branch",
  "menu.price_change": "Changed a price",
  "menu.availability_change": "Changed dish availability",
  "menu.delete": "Deleted an item",
  "menu.restore": "Restored an item to the menu",
  "staff.create": "Added a staff member",
  "staff.update": "Updated a staff member",
  "staff.password_change": "Changed a password",
  "staff.deactivate": "Deactivated a staff member",
  "staff.shift_force_close": "Force-closed another user's shift",
  "table.delete": "Deleted a table",
  "table.free": "Freed a table",
  "space.delete": "Deleted a space",
  "session.force_end": "Force-ended a table session",
  "inventory.adjust": "Adjusted inventory",
  "loyalty.points_adjust": "Adjusted points",
  "loyalty.reward_redeem": "Redeemed a reward",
  "customer.merge": "Merged customers",
  "customer.anonymize": "Anonymized a customer",
  "invoice.emit": "Issued a document",
  "invoice.void": "Voided a document",
  "sunat.config_update": "Updated SUNAT settings",
};

/** Acciones que un dueño querría ver destacadas al abrir la pantalla. */
const SENSITIVE = new Set([
  "payment.void",
  "order.void",
  "order.cancel",
  "settings.update",
  "staff.password_change",
  "table.free",
  "menu.price_change",
  "customer.anonymize",
  "invoice.void",
  "sunat.config_update",
]);

const SENTINEL_ALL = "all";

export default function AuditPage() {
  const defaults = limaLastDaysRange(30);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<string>(SENTINEL_ALL);
  const [entityType, setEntityType] = useState<string>(SENTINEL_ALL);
  const [userId, setUserId] = useState<string>(SENTINEL_ALL);
  const [startDate, setStartDate] = useState(defaults.start);
  const [endDate, setEndDate] = useState(defaults.end);
  const [expanded, setExpanded] = useState<string | null>(null);

  const query = {
    page,
    limit: 50,
    action: action === SENTINEL_ALL ? undefined : action,
    entityType: entityType === SENTINEL_ALL ? undefined : entityType,
    userId: userId === SENTINEL_ALL ? undefined : userId,
    startDate,
    endDate,
  };

  const { data, isLoading, isFetching, refetch, error } = useAuditLogs(query);
  const { data: filters } = useAuditFilters();

  const logs = data?.data ?? [];
  const pagination = data?.pagination;

  const resetToFirstPage = <T,>(setter: (v: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };

  const exportLogs = () => {
    downloadCsv(
      `audit_${startDate}_${endDate}`,
      [
        { header: "Date", value: (l: AuditLog) => formatDate(l.created_at) },
        { header: "User", value: (l: AuditLog) => l.user_email ?? "—" },
        { header: "Role", value: (l: AuditLog) => l.user_role ?? "—" },
        { header: "Action", value: (l: AuditLog) => ACTION_LABELS[l.action] ?? l.action },
        { header: "Verb", value: (l: AuditLog) => l.action },
        { header: "Entity", value: (l: AuditLog) => l.entity_type },
        { header: "Detail", value: (l: AuditLog) => l.summary ?? "" },
        { header: "Branch", value: (l: AuditLog) => l.branch_name ?? "" },
        { header: "IP", value: (l: AuditLog) => l.ip ?? "" },
      ],
      logs,
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Audit Log</h1>
          <p className="text-muted-foreground">
            Who did what, and when. Every sensitive action is recorded.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!logs.length} onClick={exportLogs}>
            <Download className="mr-2 h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
            <RefreshCw className={cn("mr-2 h-4 w-4", isFetching && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filtros */}
      <div className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">From</Label>
          <DatePicker value={startDate} onChange={(d) => resetToFirstPage(setStartDate)(d ?? "")} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">To</Label>
          <DatePicker value={endDate} onChange={(d) => resetToFirstPage(setEndDate)(d ?? "")} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Action</Label>
          <Select value={action} onValueChange={resetToFirstPage(setAction)}>
            <SelectTrigger>
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SENTINEL_ALL}>All</SelectItem>
              {(filters?.actions ?? []).map((a) => (
                <SelectItem key={a} value={a}>
                  {ACTION_LABELS[a] ?? a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Type</Label>
          <Select value={entityType} onValueChange={resetToFirstPage(setEntityType)}>
            <SelectTrigger>
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SENTINEL_ALL}>All</SelectItem>
              {(filters?.entityTypes ?? []).map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">User</Label>
          <Select value={userId} onValueChange={resetToFirstPage(setUserId)}>
            <SelectTrigger>
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SENTINEL_ALL}>All</SelectItem>
              {(filters?.users ?? []).map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name ?? u.email ?? u.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/50 bg-destructive/5 p-4 text-sm text-destructive">
          Could not load audit log: {(error as Error).message}
        </div>
      )}

      {/* Listado */}
      <div className="rounded-xl border">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <ScrollText className="h-10 w-10 text-muted-foreground/40" />
            <p className="font-medium">No activity recorded</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              There are no audited actions in this range. Try widening the date range.
            </p>
          </div>
        ) : (
          <div className="divide-y">
            {logs.map((log) => {
              const isOpen = expanded === log.id;
              const hasDetail = Boolean(log.before || log.after);
              return (
                <div key={log.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {ACTION_LABELS[log.action] ?? log.action}
                        </span>
                        {SENSITIVE.has(log.action) && (
                          <Badge variant="destructive" className="text-[10px]">
                            Sensitive
                          </Badge>
                        )}
                        <Badge variant="secondary" className="text-[10px]">
                          {log.entity_type}
                        </Badge>
                      </div>
                      {log.summary && (
                        <p className="mt-1 text-sm text-muted-foreground">{log.summary}</p>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {log.user_name ?? log.user_email ?? "Deleted user"}
                        {log.user_role ? ` · ${log.user_role}` : ""}
                        {log.branch_name ? ` · ${log.branch_name}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(log.created_at)}
                      </p>
                      {hasDetail && (
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : log.id)}
                          className="mt-1 text-xs font-medium text-primary hover:underline"
                        >
                          {isOpen ? "Hide details" : "View details"}
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && hasDetail && (
                    <ChangeList before={log.before ?? null} after={log.after ?? null} />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            {pagination.total} events · page {pagination.page} of {pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
