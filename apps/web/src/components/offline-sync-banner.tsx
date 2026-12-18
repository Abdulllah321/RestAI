"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, RefreshCw, Trash2, Wifi } from "lucide-react";
import {
  listOfflineOrders,
  OFFLINE_QUEUE_EVENT,
  removeOfflineOrder,
  syncOfflineQueue,
  type OfflineQueuedOrder,
} from "@/lib/offline-queue";

export function OfflineSyncBanner() {
  const qc = useQueryClient();
  const [online, setOnline] = useState(true);
  const [items, setItems] = useState<OfflineQueuedOrder[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const refresh = useCallback(async () => {
    const list = await listOfflineOrders();
    setItems(list);
  }, []);

  const runSync = useCallback(
    async (silent = false) => {
      setSyncing(true);
      try {
        const res = await syncOfflineQueue();
        if (res.synced > 0) {
          toast.success(`Synced ${res.synced} offline order${res.synced === 1 ? "" : "s"} to kitchen & server!`);
          void qc.invalidateQueries({ queryKey: ["orders"] });
          void qc.invalidateQueries({ queryKey: ["tables"] });
        } else if (!silent && res.failed > 0) {
          toast.error(`${res.failed} offline order(s) failed to sync — check details.`);
        }
      } finally {
        setSyncing(false);
        await refresh();
      }
    },
    [qc, refresh],
  );

  useEffect(() => {
    setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    void refresh();

    const onOnline = () => {
      setOnline(true);
      void runSync(true);
    };
    const onOffline = () => setOnline(false);
    const onQueue = () => void refresh();

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    };
  }, [refresh, runSync]);

  if (online && items.length === 0) return null;

  return (
    <div
      className={`border-b px-4 py-2 text-xs ${
        !online
          ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
          : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium">
          {!online ? <CloudOff className="h-4 w-4 shrink-0" /> : <Wifi className="h-4 w-4 shrink-0" />}
          {!online ? (
            <span>
              Offline POS Mode — new orders are saved locally in IndexedDB and will auto-sync when internet returns
              {items.length > 0 ? ` (${items.length} queued)` : ""}.
            </span>
          ) : (
            <span>
              Back online! {items.length} queued offline order{items.length === 1 ? "" : "s"} waiting to sync.
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="underline hover:opacity-80"
            >
              {expanded ? "Hide queue" : "View queue"}
            </button>
          )}
          {online && items.length > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void runSync(false)}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Now"}
            </button>
          )}
        </div>
      </div>

      {expanded && items.length > 0 && (
        <div className="mt-2 pt-2 border-t border-current/15 space-y-1.5">
          {items.map((it) => (
            <div key={it.id} className="flex items-center justify-between gap-2 rounded bg-background/40 px-2.5 py-1.5 text-foreground">
              <div className="min-w-0">
                <span className="font-semibold">{it.label}</span>
                <span className="text-muted-foreground ml-2">{new Date(it.createdAt).toLocaleTimeString()}</span>
                {it.lastError && <span className="text-destructive ml-2">({it.lastError})</span>}
              </div>
              <button
                type="button"
                onClick={() => void removeOfflineOrder(it.id)}
                className="text-muted-foreground hover:text-destructive p-0.5"
                title="Discard queued order"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
