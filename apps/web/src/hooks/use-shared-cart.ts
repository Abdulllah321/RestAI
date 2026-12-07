"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CartItem, WsMessage } from "@restai/types";
import { useCartStore } from "@/stores/cart-store";
import { useCustomerStore } from "@/stores/customer-store";
import { useWebSocket } from "@/hooks/use-websocket";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";

function serializeCart(items: CartItem[]): string {
  return JSON.stringify(items);
}

/**
 * Keeps the local QR table cart synchronized with all diners on the same
 * active table session (`table_sessions.shared_cart` + `session:<id>` WS room).
 */
export function useSharedCart(enabled: boolean) {
  const token = useCustomerStore((s) => s.token);
  const sessionId = useCustomerStore((s) => s.sessionId);
  const items = useCartStore((s) => s.items);
  const replaceItems = useCartStore((s) => s.replaceItems);

  const [synced, setSynced] = useState(false);
  const clientIdRef = useRef<string>(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `tab-${Math.random().toString(36).slice(2)}`,
  );
  const hydratedSessionRef = useRef<string | null>(null);
  const suppressNextPushRef = useRef(false);
  const lastSyncedJsonRef = useRef<string>("[]");

  // Hydrate once per active session
  useEffect(() => {
    if (!enabled || !token || !sessionId) return;
    if (hydratedSessionRef.current === sessionId) return;
    hydratedSessionRef.current = sessionId;

    let cancelled = false;
    void fetch(`${API_URL}/api/customer/cart`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json?.success) return;
        const remoteItems = (json.data?.items ?? []) as CartItem[];
        const localItems = useCartStore.getState().items;

        if (remoteItems.length > 0) {
          const remoteJson = serializeCart(remoteItems);
          lastSyncedJsonRef.current = remoteJson;
          if (serializeCart(localItems) !== remoteJson) {
            suppressNextPushRef.current = true;
            replaceItems(remoteItems);
          }
        } else if (localItems.length > 0) {
          lastSyncedJsonRef.current = "";
        }
        setSynced(true);
      })
      .catch(() => {
        // Offline / network error: keep local sessionStorage cart functional
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, token, sessionId, replaceItems]);

  // Listen to tablemates' updates over WebSocket
  const handleWsMessage = useCallback(
    (msg: WsMessage) => {
      if (msg.type !== "cart:updated") return;
      const payload = (msg.payload ?? {}) as {
        items?: CartItem[];
        clientId?: string | null;
      };
      if (payload.clientId && payload.clientId === clientIdRef.current) return;
      if (!Array.isArray(payload.items)) return;

      const remoteJson = serializeCart(payload.items);
      lastSyncedJsonRef.current = remoteJson;
      if (serializeCart(useCartStore.getState().items) !== remoteJson) {
        suppressNextPushRef.current = true;
        replaceItems(payload.items);
      }
      setSynced(true);
    },
    [replaceItems],
  );

  useWebSocket(
    enabled && sessionId && token ? [`session:${sessionId}`] : [],
    handleWsMessage,
    token ?? undefined,
  );

  // Debounced push when local cart changes
  useEffect(() => {
    if (!enabled || !token || !sessionId || !synced) return;

    if (suppressNextPushRef.current) {
      suppressNextPushRef.current = false;
      return;
    }

    const currentJson = serializeCart(items);
    if (currentJson === lastSyncedJsonRef.current) return;

    const timer = setTimeout(() => {
      lastSyncedJsonRef.current = currentJson;
      void fetch(`${API_URL}/api/customer/cart`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items,
          clientId: clientIdRef.current,
        }),
      }).catch(() => {
        // Allow retry on next edit
        lastSyncedJsonRef.current = "";
      });
    }, 250);

    return () => clearTimeout(timer);
  }, [enabled, token, sessionId, synced, items]);

  return { synced: enabled && Boolean(token && sessionId) && synced };
}
