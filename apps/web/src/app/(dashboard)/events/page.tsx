"use client";

import { useState } from "react";
import {
  Calendar,
  CalendarHeart,
  DollarSign,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@restai/ui/components/card";
import { Badge } from "@restai/ui/components/badge";
import { Button } from "@restai/ui/components/button";
import { Input } from "@restai/ui/components/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@restai/ui/components/tabs";
import { PageHeader } from "@/components/page-header";
import { cn, formatCurrency } from "@/lib/utils";
import { useEvents, type EventContract } from "@/hooks/use-events";
import {
  useCateringPackages,
  useCateringVendors,
  useCateringVenues,
} from "@/hooks/use-catering";
import { hasPermission } from "@/lib/permissions";
import { useAuthStore } from "@/stores/auth-store";
import {
  EVENT_STATUS_META,
  labelForEventType,
  labelForServiceStyle,
} from "./_components/event-constants";
import { EventDialog } from "./_components/event-dialog";
import { EventDetailSheet } from "./_components/event-detail-sheet";
import { CateringPackagesTab } from "./_components/catering-packages-tab";
import { CateringVendorsTab } from "./_components/catering-vendors-tab";
import { CateringVenuesTab } from "./_components/catering-venues-tab";

const STATUS_FILTERS = [
  { key: "all", label: "All" },
  { key: "inquiry", label: "Inquiry" },
  { key: "quoted", label: "Quoted" },
  { key: "confirmed", label: "Confirmed" },
  { key: "in_prep", label: "In Prep" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
] as const;

export default function EventsPage() {
  const role = useAuthStore((s) => s.user?.role);
  const canCreate = hasPermission(role, "events:create");

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EventContract | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data, isLoading, isFetching, refetch } = useEvents({
    status: statusFilter,
    q: search.trim() || undefined,
  });
  const { data: packages = [] } = useCateringPackages();
  const { data: vendors = [] } = useCateringVendors();
  const { data: venues = [] } = useCateringVenues();

  const events = data?.events ?? [];
  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Events & Catering"
        description="Configure catering packages, caterers, and venues first, then book wedding/banquet contracts, deposits, and kitchen prep"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => void refetch()}
              aria-label="Refresh events"
            >
              <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} />
            </Button>
            {canCreate && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(true);
                }}
              >
                <Plus className="h-4 w-4 mr-2" />
                New Event Contract
              </Button>
            )}
          </div>
        }
      />

      <Tabs defaultValue="contracts" className="space-y-5">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="contracts">
            Event Contracts {summary ? `(${summary.total})` : ""}
          </TabsTrigger>
          <TabsTrigger value="packages">
            Catering Packages ({packages.length})
          </TabsTrigger>
          <TabsTrigger value="vendors">
            Caterers &amp; Vendors ({vendors.length})
          </TabsTrigger>
          <TabsTrigger value="venues">
            Venues &amp; Halls ({venues.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="contracts" className="space-y-6 mt-0">

      {/* Pipeline Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Upcoming (14 days)
            </CardTitle>
            <CalendarHeart className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">{summary?.upcoming14d ?? 0}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {summary?.upcomingGuests ?? 0} total upcoming guests
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Contracted Value
            </CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">
              {formatCurrency(summary?.contractedTotalCents ?? 0)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {summary?.confirmedCount ?? 0} confirmed or in prep
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Deposits Collected
            </CardTitle>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrency(summary?.collectedCents ?? 0)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Retainers &amp; milestones paid</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Balance Due
            </CardTitle>
            <Users className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatCurrency(summary?.balanceDueCents ?? 0)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Remaining across active contracts</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key)}
              className={cn(
                "h-9 rounded-lg px-3 text-xs font-semibold transition-colors",
                statusFilter === f.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event, client, phone, venue..."
            className="pl-9 h-9"
          />
        </div>
      </div>

      {/* Contracts Grid */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border bg-muted/40" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <CalendarHeart className="h-10 w-10 mx-auto text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              No events match your current filters. Create an event contract to manage packages, crew, equipment, and deposits.
            </p>
            {canCreate && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(true);
                }}
              >
                <Plus className="h-4 w-4 mr-2" />
                New Event Contract
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((ev) => {
            const pctPaid =
              ev.total_cents > 0
                ? Math.min(100, Math.round((ev.paid_cents / ev.total_cents) * 100))
                : 0;
            return (
              <Card
                key={ev.id}
                onClick={() => setSelectedId(ev.id)}
                className="cursor-pointer transition-colors hover:border-primary/50"
              >
                <CardContent className="p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono">{ev.event_number}</span>
                        <span>·</span>
                        <span>{labelForEventType(ev.event_type)}</span>
                      </div>
                      <h3 className="text-base font-bold truncate mt-0.5">{ev.title}</h3>
                    </div>
                    <Badge className={EVENT_STATUS_META[ev.status]?.badgeClass}>
                      {EVENT_STATUS_META[ev.status]?.label ?? ev.status}
                    </Badge>
                  </div>

                  <div className="grid gap-1.5 text-xs text-muted-foreground sm:grid-cols-2">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      {new Date(ev.event_date).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      <strong className="text-foreground">{ev.guest_count} guests</strong> ·{" "}
                      {ev.host_name}
                    </span>
                    {ev.venue_name && (
                      <span className="flex items-center gap-1.5 sm:col-span-2 truncate">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        {ev.venue_name}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground truncate">
                        {labelForServiceStyle(ev.service_style)}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(ev.paid_cents)} / {formatCurrency(ev.total_cents)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${pctPaid}%` }}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
        </TabsContent>

        <TabsContent value="packages" className="mt-0">
          <CateringPackagesTab canManage={canCreate} />
        </TabsContent>

        <TabsContent value="vendors" className="mt-0">
          <CateringVendorsTab canManage={canCreate} />
        </TabsContent>

        <TabsContent value="venues" className="mt-0">
          <CateringVenuesTab canManage={canCreate} />
        </TabsContent>
      </Tabs>

      <EventDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initial={editing}
      />

      <EventDetailSheet
        eventId={selectedId}
        onClose={() => setSelectedId(null)}
        onEdit={(ev) => {
          setSelectedId(null);
          setEditing(ev);
          setDialogOpen(true);
        }}
      />
    </div>
  );
}
