"use client";

import { apiFetch } from "@/lib/fetcher";

export interface OfflineQueuedOrder {
  id: string;
  endpoint: string;
  method: "POST";
  body: Record<string, unknown>;
  label: string;
  createdAt: string;
  attempts: number;
  lastError?: string | null;
}

const DB_NAME = "restai_offline_v1";
const STORE_NAME = "pending_orders";
const FALLBACK_KEY = "restai_offline_queue_fallback";
export const OFFLINE_QUEUE_EVENT = "restai:offline-queue-change";

function emitChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
  });
}

function readFallback(): OfflineQueuedOrder[] {
  try {
    return JSON.parse(localStorage.getItem(FALLBACK_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeFallback(list: OfflineQueuedOrder[]) {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export async function listOfflineOrders(): Promise<OfflineQueuedOrder[]> {
  if (typeof window === "undefined") return [];
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflineQueuedOrder[]) || [];
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readFallback();
  }
}

export async function enqueueOfflineOrder(
  body: Record<string, unknown>,
  label: string,
  endpoint = "/api/orders",
): Promise<OfflineQueuedOrder> {
  const entry: OfflineQueuedOrder = {
    id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    endpoint,
    method: "POST",
    body,
    label,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeFallback([...readFallback(), entry]);
  }
  emitChange();
  return entry;
}

export async function removeOfflineOrder(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeFallback(readFallback().filter((x) => x.id !== id));
  }
  emitChange();
}

async function updateOfflineOrder(entry: OfflineQueuedOrder): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeFallback(readFallback().map((x) => (x.id === entry.id ? entry : x)));
  }
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  const msg = String((err as any)?.message || "");
  return /failed to fetch|networkerror|load failed|network request failed/i.test(msg);
}

let syncingLock = false;

export async function syncOfflineQueue(): Promise<{ synced: number; failed: number; remaining: number }> {
  if (syncingLock || (typeof navigator !== "undefined" && !navigator.onLine)) {
    const cur = await listOfflineOrders();
    return { synced: 0, failed: 0, remaining: cur.length };
  }
  syncingLock = true;
  let synced = 0;
  let failed = 0;
  try {
    const items = await listOfflineOrders();
    for (const item of items) {
      try {
        await apiFetch(item.endpoint, {
          method: item.method,
          body: JSON.stringify(item.body),
        });
        await removeOfflineOrder(item.id);
        synced += 1;
      } catch (err: any) {
        failed += 1;
        await updateOfflineOrder({
          ...item,
          attempts: item.attempts + 1,
          lastError: err?.message || "Sync failed",
        });
        if (isNetworkError(err)) break;
      }
    }
  } finally {
    syncingLock = false;
    emitChange();
  }
  const rest = await listOfflineOrders();
  return { synced, failed, remaining: rest.length };
}
