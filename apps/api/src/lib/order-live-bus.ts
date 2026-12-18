type OrderEventListener = (event: {
  type: "status" | "location" | "assigned";
  orderId: string;
  timestamp: number;
  data?: Record<string, unknown>;
}) => void;

const listenersByOrder = new Map<string, Set<OrderEventListener>>();

export function subscribeOrderUpdates(orderId: string, listener: OrderEventListener): () => void {
  let set = listenersByOrder.get(orderId);
  if (!set) {
    set = new Set();
    listenersByOrder.set(orderId, set);
  }
  set.add(listener);
  return () => {
    const cur = listenersByOrder.get(orderId);
    if (!cur) return;
    cur.delete(listener);
    if (cur.size === 0) listenersByOrder.delete(orderId);
  };
}

export function publishOrderUpdate(
  orderId: string,
  type: "status" | "location" | "assigned",
  data?: Record<string, unknown>,
) {
  const set = listenersByOrder.get(orderId);
  if (!set || set.size === 0) return;
  const payload = { type, orderId, timestamp: Date.now(), data };
  for (const fn of set) {
    try {
      fn(payload);
    } catch {
      // ignore closed client listener
    }
  }
}
