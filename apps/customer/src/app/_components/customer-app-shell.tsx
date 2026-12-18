"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { calculateZoneQuote, matchDeliveryZone } from "../../lib/delivery-zones";
import { formatMoney } from "../../lib/currency";
import { PaymentSlipCard } from "./payment-slip-card";
import {
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Compass,
  Download,
  Flame,
  MapPin,
  Minus,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShoppingBag,
  Star,
  User,
  X,
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";
const PROFILE_KEY = "restai_customer_profile_v1";
const ORDERS_KEY = "restai_customer_orders_v1";

interface ModifierOption {
  id: string;
  name: string;
  priceCents: number;
  isDefault: boolean;
}

interface ModifierGroup {
  id: string;
  name: string;
  isRequired: boolean;
  minSelections: number;
  maxSelections: number;
  modifiers: ModifierOption[];
}

interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceCents: number;
  imageUrl: string | null;
  preparationTimeMin: number | null;
  modifierGroups: ModifierGroup[];
}

interface MenuPayload {
  branch: {
    id: string;
    name: string;
    slug: string;
    address: string | null;
    phone: string | null;
    currency?: string;
    taxRate?: number;
    cardTaxRate?: number | null;
    organizationName: string;
  };
  categories: Array<{ id: string; name: string; description: string | null }>;
  items: MenuItem[];
}

interface CartLine {
  key: string;
  item: MenuItem;
  quantity: number;
  modifierIds: string[];
  modifierSummary: string[];
  unitTotalCents: number;
  notes: string;
}

interface SavedOrderRef {
  orderId: string;
  orderNumber: string;
  totalCents: number;
  createdAt: string;
  itemsSummary: string;
  status?: string;
  deliveryStatus?: string | null;
  type?: string;
}

interface LiveTrackData {
  order: {
    id: string;
    orderNumber: string;
    status: string;
    type: string;
    totalCents: number;
  };
  eta?: {
    prepMin: number;
    minMinutes: number;
    maxMinutes: number;
    summaryText: string;
  };
  delivery: {
    status: string;
    lastLat: number | null;
    lastLng: number | null;
  } | null;
  rider: {
    name: string;
    phone: string;
    vehicleType: string;
    vehiclePlate: string | null;
    currentLat: number | null;
    currentLng: number | null;
  } | null;
}

const QUICK_NOTES = ["No onions", "Less oil", "Extra raita", "On the side", "Well done"];

/**
 * Picks the dish's uploaded image or a matching Nano Banana studio photograph
 * so every single card renders rich editorial photography with zero empty grounds.
 */
function dishPhotoFor(item: MenuItem): string {
  if (item.imageUrl) return item.imageUrl;
  const n = item.name.toLowerCase();
  if (/kabab|kebab|tikka|bbq|grill|boti|seekh|chapli/.test(n)) return "/customer-app/bbq-grill.jpg";
  if (/karahi|handi|naan|roti|paratha|curry|korma|qorma|nihari|haleem|masala/.test(n)) {
    return "/customer-app/karahi-naan.jpg";
  }
  if (/lassi|chai|tea|drink|juice|soda|water|kheer|gulab|dessert|sweet|mango|halwa/.test(n)) {
    return "/customer-app/drinks-dessert.jpg";
  }
  return "/customer-app/hero-biryani.jpg";
}

export function CustomerAppShell({ branchSlug }: { branchSlug: string }) {
  const [tab, setTab] = useState<"explore" | "bag" | "orders" | "account">("explore");
  const [menu, setMenu] = useState<MenuPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [orderType, setOrderType] = useState<"delivery" | "takeout">("delivery");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Dish customization sheet + 1:1 swipe-to-dismiss state
  const [activeDish, setActiveDish] = useState<MenuItem | null>(null);
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [dishQty, setDishQty] = useState(1);
  const [dishNote, setDishNote] = useState("");
  const [sheetDragY, setSheetDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragVelocityRef = useRef<{ y: number; t: number }>({ y: 0, t: 0 });

  // Bag + Saved Guest Profile
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // In-App Apple Feedback Sheet (stays on the same screen!)
  const [feedbackOrder, setFeedbackOrder] = useState<{ orderId: string; orderNumber: string } | null>(null);
  const [fbRating, setFbRating] = useState(5);
  const [fbTags, setFbTags] = useState<string[]>([]);
  const [fbComment, setFbComment] = useState("");
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbDone, setFbDone] = useState(false);

  // Direct DOM refs for zero-rerender 1:1 swipe-to-dismiss gestures
  const dishSheetRef = useRef<HTMLDivElement | null>(null);
  const dishOverlayRef = useRef<HTMLDivElement | null>(null);
  const fbSheetRef = useRef<HTMLDivElement | null>(null);
  const fbOverlayRef = useRef<HTMLDivElement | null>(null);
  const fbDragStartRef = useRef<number | null>(null);
  const fbDragVelRef = useRef<{ y: number; t: number }>({ y: 0, t: 0 });

  const switchTab = (next: "explore" | "bag" | "orders" | "account") => {
    if (next === tab) return;
    const reduce =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const doc = typeof document !== "undefined" ? (document as any) : null;
    if (doc?.startViewTransition && !reduce) {
      doc.startViewTransition(() => setTab(next));
    } else {
      setTab(next);
    }
  };

  const openFeedbackSheet = (orderId: string, orderNumber: string) => {
    setFbRating(5);
    setFbTags([]);
    setFbComment("");
    setFbDone(false);
    setFeedbackOrder({ orderId, orderNumber });
  };

  const submitInAppFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackOrder) return;
    setFbSubmitting(true);
    try {
      await fetch(`${API_URL}/api/feedback/public/${feedbackOrder.orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: fbRating,
          tags: fbTags,
          comment: fbComment.trim() || null,
          customerName: customerName.trim() || undefined,
          customerPhone: customerPhone.trim() || undefined,
        }),
      });
      setFbDone(true);
      setTimeout(() => setFeedbackOrder(null), 1600);
    } catch {
      setFbDone(true);
    } finally {
      setFbSubmitting(false);
    }
  };
  // Saved Orders + Real-Time SSE Tracking
  const [savedOrders, setSavedOrders] = useState<SavedOrderRef[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [activeTrack, setActiveTrack] = useState<LiveTrackData | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [fullMapOpen, setFullMapOpen] = useState(false);
  const [justConfirmedNumber, setJustConfirmedNumber] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [locatingAddress, setLocatingAddress] = useState(false);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);

  // Delivery Zones & Dynamic Fee Quote
  const [deliveryZones, setDeliveryZones] = useState<
    Array<{ id: string; name: string; keywords: string; fee_cents: number; free_delivery_min_cents: number | null; estimated_extra_min: number }>
  >([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string>("");

  // Hydrate saved profile & order history (plus ?wa= phone from WhatsApp links)
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}");
      if (p.name) setCustomerName(p.name);
      if (p.phone) setCustomerPhone(p.phone);
      if (p.address) setDeliveryAddress(p.address);
      const urlWa = new URLSearchParams(window.location.search).get("wa");
      if (urlWa && urlWa.trim().length >= 7) {
        setCustomerPhone(urlWa.trim());
      }
      const o = JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]");
      if (Array.isArray(o)) setSavedOrders(o);
    } catch {
      // ignore corrupt storage
    }
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    setLoading(true);
    fetch(`${API_URL}/api/whatsapp/public/menu/${branchSlug}`)
      .then((r) => r.json())
      .then((json) => {
        if (!json.success) throw new Error(json.error?.message || "Kitchen menu unavailable");
        setMenu(json.data);
      })
      .catch((err) => setError(err?.message || "Could not load menu"))
      .finally(() => setLoading(false));

    fetch(`${API_URL}/api/delivery/public/zones/${branchSlug}`)
      .then((r) => r.json())
      .then((json) => {
        if (json.success && Array.isArray(json.data)) setDeliveryZones(json.data);
      })
      .catch(() => {});
  }, [branchSlug]);

  // Fetch DB-backed customer order history by phone so statuses & past orders always stay in sync
  const loadCustomerOrders = useCallback(async () => {
    const phone = customerPhone.trim();
    if (phone.length < 7) return;
    try {
      const res = await fetch(`${API_URL}/api/delivery/public/customer-orders?phone=${encodeURIComponent(phone)}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data) && json.data.length > 0) {
        setSavedOrders((prev) => {
          const byId = new Map<string, SavedOrderRef>();
          for (const ord of json.data as SavedOrderRef[]) byId.set(ord.orderId, ord);
          for (const local of prev) {
            if (!byId.has(local.orderId)) byId.set(local.orderId, local);
          }
          const merged = [...byId.values()].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          );
          try {
            localStorage.setItem(ORDERS_KEY, JSON.stringify(merged.slice(0, 20)));
          } catch {
            // ignore
          }
          return merged;
        });
      }
    } catch {
      // ignore transient network error
    }
  }, [customerPhone]);

  useEffect(() => {
    loadCustomerOrders();
  }, [loadCustomerOrders, tab]);

  // Real-time Server-Sent Events (SSE) push connection for active order status & live rider GPS
  const trackedOrderId = selectedOrderId || savedOrders[0]?.orderId || null;
  useEffect(() => {
    if (!trackedOrderId) return;
    setSseConnected(false);

    const es = new EventSource(`${API_URL}/api/delivery/public/track/${trackedOrderId}/stream`);
    es.addEventListener("snapshot", (ev: MessageEvent) => {
      try {
        const snap: LiveTrackData = JSON.parse(ev.data);
        setActiveTrack(snap);
        setSseConnected(true);
        // Keep history row status badge synced immediately
        setSavedOrders((prev) =>
          prev.map((o) =>
            o.orderId === snap.order.id
              ? { ...o, status: snap.order.status, deliveryStatus: snap.delivery?.status || null }
              : o,
          ),
        );
      } catch {
        // ignore malformed event
      }
    });
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [trackedOrderId]);

  const filteredItems = useMemo(() => {
    if (!menu) return [];
    const q = search.trim().toLowerCase();
    return menu.items.filter((it) => {
      if (activeCategory !== "all" && it.categoryId !== activeCategory) return false;
      if (q && !`${it.name} ${it.description || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menu, activeCategory, search]);

  const openDishSheet = (dish: MenuItem) => {
    const initial: Record<string, string[]> = {};
    for (const grp of dish.modifierGroups || []) {
      const defaults = grp.modifiers.filter((m) => m.isDefault).map((m) => m.id);
      if (defaults.length > 0) {
        initial[grp.id] = defaults.slice(0, Math.max(1, grp.maxSelections || 1));
      } else if (grp.isRequired && grp.modifiers.length > 0) {
        initial[grp.id] = [grp.modifiers[0].id];
      } else {
        initial[grp.id] = [];
      }
    }
    setSelectedByGroup(initial);
    setDishQty(1);
    setDishNote("");
    setSheetDragY(0);
    setActiveDish(dish);
  };

  const toggleModifier = (grp: ModifierGroup, modId: string) => {
    setSelectedByGroup((prev) => {
      const current = prev[grp.id] || [];
      const single = grp.maxSelections === 1 || (grp.isRequired && grp.maxSelections <= 1);
      if (single) return { ...prev, [grp.id]: [modId] };
      if (current.includes(modId)) return { ...prev, [grp.id]: current.filter((i) => i !== modId) };
      if (grp.maxSelections > 0 && current.length >= grp.maxSelections) return prev;
      return { ...prev, [grp.id]: [...current, modId] };
    });
  };

  const activeDishPricing = useMemo(() => {
    if (!activeDish) return { unitTotalCents: 0, missingRequired: false, selectedIds: [] as string[], summary: [] as string[] };
    let extra = 0;
    let missingRequired = false;
    const selectedIds: string[] = [];
    const summary: string[] = [];
    for (const grp of activeDish.modifierGroups || []) {
      const picked = selectedByGroup[grp.id] || [];
      const needed = Math.max(grp.minSelections || 0, grp.isRequired ? 1 : 0);
      if (picked.length < needed) missingRequired = true;
      for (const id of picked) {
        const mod = grp.modifiers.find((m) => m.id === id);
        if (mod) {
          extra += mod.priceCents;
          selectedIds.push(mod.id);
          summary.push(mod.name);
        }
      }
    }
    return { unitTotalCents: activeDish.priceCents + extra, missingRequired, selectedIds, summary };
  }, [activeDish, selectedByGroup]);

  const addActiveDishToBag = () => {
    if (!activeDish || activeDishPricing.missingRequired) return;
    const key = `${activeDish.id}:${[...activeDishPricing.selectedIds].sort().join(",")}:${dishNote.trim()}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + dishQty };
        return next;
      }
      return [
        ...prev,
        {
          key,
          item: activeDish,
          quantity: dishQty,
          modifierIds: activeDishPricing.selectedIds,
          modifierSummary: activeDishPricing.summary,
          unitTotalCents: activeDishPricing.unitTotalCents,
          notes: dishNote.trim(),
        },
      ];
    });
    setActiveDish(null);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c)).filter((c) => c.quantity > 0),
    );
  };

  const currency = menu?.branch?.currency || "USD";
  const fmt = useCallback((cents: number) => formatMoney(cents, currency), [currency]);

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const cartTotalCents = cart.reduce((s, c) => s + c.unitTotalCents * c.quantity, 0);

  const matchedZone = useMemo(() => {
    if (orderType !== "delivery" || deliveryZones.length === 0) return null;
    return (
      matchDeliveryZone(deliveryZones, {
        zoneId: selectedZoneId || null,
        address: deliveryAddress,
      })?.zone || null
    );
  }, [orderType, deliveryZones, selectedZoneId, deliveryAddress]);

  const deliveryFeeInfo = useMemo(() => {
    if (orderType !== "delivery" || !matchedZone) {
      return { feeCents: 0, freeApplied: false, remainingForFreeCents: 0, extraMin: 0 };
    }
    const q = calculateZoneQuote(matchedZone, cartTotalCents);
    return {
      feeCents: q.deliveryFeeCents,
      freeApplied: q.freeDeliveryApplied,
      remainingForFreeCents: q.remainingForFreeCents,
      extraMin: q.estimatedExtraMin,
    };
  }, [orderType, matchedZone, cartTotalCents]);

  const grandTotalCents = cartTotalCents + deliveryFeeInfo.feeCents;

  const liveBagEta = useMemo(() => {
    if (!cart.length) return null;
    let maxPrep = 0;
    let slowest = "";
    for (const line of cart) {
      const p = line.item.preparationTimeMin || 10;
      if (p > maxPrep) {
        maxPrep = p;
        slowest = line.item.name;
      }
    }
    const buf = Math.min(10, Math.floor(Math.max(0, cartCount - 2) / 3) * 2);
    const prepMin = Math.max(4, maxPrep + buf);
    const isDel = orderType === "delivery";
    const min = prepMin + (isDel ? 15 : 0);
    const max = min + (isDel ? 10 : 5);
    return {
      min,
      max,
      reason: maxPrep >= 15 ? `${slowest} grilled fresh (~${prepMin}m)` : `Quick kitchen prep (~${prepMin}m)`,
    };
  }, [cart, cartCount, orderType]);

  const saveProfile = (showFeedback = false) => {
    try {
      localStorage.setItem(
        PROFILE_KEY,
        JSON.stringify({ name: customerName.trim(), phone: customerPhone.trim(), address: deliveryAddress.trim() }),
      );
      if (showFeedback) {
        setProfileSaved(true);
        setAccountNotice("Preferences saved — ready for 1-tap checkout.");
        setTimeout(() => setProfileSaved(false), 2500);
      }
    } catch {
      if (showFeedback) setAccountNotice("Could not save to browser storage.");
    }
  };

  const handleUseMyGpsAddress = () => {
    if (!navigator.geolocation) {
      setAccountNotice("Location is unavailable on this browser.");
      return;
    }
    setLocatingAddress(true);
    setAccountNotice(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
          );
          const json = await res.json();
          const addr = json?.display_name || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
          setDeliveryAddress(addr);
          setAccountNotice("Address filled from GPS — tap Save Preferences to keep it.");
        } catch {
          setAccountNotice("Could not look up street address; please type it manually.");
        } finally {
          setLocatingAddress(false);
        }
      },
      () => {
        setLocatingAddress(false);
        setAccountNotice("Location permission denied — type your delivery address instead.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleClearAccount = () => {
    try {
      localStorage.removeItem(PROFILE_KEY);
      localStorage.removeItem(ORDERS_KEY);
    } catch {
      // ignore
    }
    setCustomerName("");
    setCustomerPhone("");
    setDeliveryAddress("");
    setSavedOrders([]);
    setActiveTrack(null);
    setAccountNotice("Saved profile and local order history cleared.");
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cart.length) return;
    if (!customerName.trim() || !customerPhone.trim()) {
      setSubmitError("Enter your name and WhatsApp phone number.");
      return;
    }
    if (orderType === "delivery" && !deliveryAddress.trim()) {
      setSubmitError("Enter your delivery address.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    saveProfile();
    try {
      const res = await fetch(`${API_URL}/api/whatsapp/public/order/${branchSlug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          orderType,
          deliveryAddress: orderType === "delivery" ? deliveryAddress.trim() : null,
          deliveryZoneName: orderType === "delivery" ? matchedZone?.name || null : null,
          deliveryFeeCents: orderType === "delivery" ? deliveryFeeInfo.feeCents : 0,
          notes: orderNotes.trim() || null,
          items: cart.map((l) => ({
            menuItemId: l.item.id,
            quantity: l.quantity,
            modifierIds: l.modifierIds,
            notes: l.notes || undefined,
          })),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error?.message || "Order could not be placed");

      const newRef: SavedOrderRef = {
        orderId: json.data.orderId,
        orderNumber: json.data.orderNumber,
        totalCents: json.data.totalCents,
        createdAt: new Date().toISOString(),
        itemsSummary: cart.map((c) => `${c.quantity}× ${c.item.name}`).join(", "),
        status: json.data.status || "pending",
        deliveryStatus: null,
        type: orderType,
      };
      const nextSaved = [newRef, ...savedOrders.filter((o) => o.orderId !== newRef.orderId).slice(0, 19)];
      setSavedOrders(nextSaved);
      setSelectedOrderId(newRef.orderId);
      setJustConfirmedNumber(newRef.orderNumber);
      setTimeout(() => setJustConfirmedNumber(null), 8000);
      localStorage.setItem(ORDERS_KEY, JSON.stringify(nextSaved));

      setCart([]);
      setTab("orders");
    } catch (err: any) {
      setSubmitError(err?.message || "Could not place order");
    } finally {
      setSubmitting(false);
    }
  };

  // Zero-rerender 1:1 Swipe-to-Dismiss for Dish Sheet (direct transform + linked backdrop opacity)
  const onSheetPointerDown = (e: React.PointerEvent) => {
    dragStartYRef.current = e.clientY;
    dragVelocityRef.current = { y: e.clientY, t: performance.now() };
    if (dishSheetRef.current) dishSheetRef.current.style.transition = "none";
  };
  const onSheetPointerMove = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null || !dishSheetRef.current) return;
    const dy = e.clientY - dragStartYRef.current;
    const y = dy > 0 ? dy : dy * 0.15;
    dishSheetRef.current.style.transform = `translateY(${y}px)`;
    if (dishOverlayRef.current && dy > 0) {
      dishOverlayRef.current.style.opacity = String(Math.max(0.15, 1 - dy / 420));
    }
    dragVelocityRef.current = { y: e.clientY, t: performance.now() };
  };
  const onSheetPointerUp = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    const dt = Math.max(16, performance.now() - dragVelocityRef.current.t);
    const vel = (e.clientY - dragVelocityRef.current.y) / dt;
    dragStartYRef.current = null;
    if (dy > 110 || vel > 0.65) {
      setActiveDish(null);
    } else if (dishSheetRef.current) {
      dishSheetRef.current.style.transition = "transform var(--duration-medium) var(--ease-drawer)";
      dishSheetRef.current.style.transform = "translateY(0px)";
      if (dishOverlayRef.current) dishOverlayRef.current.style.opacity = "1";
    }
  };

  // Zero-rerender 1:1 Swipe-to-Dismiss for Feedback Sheet
  const onFbPointerDown = (e: React.PointerEvent) => {
    fbDragStartRef.current = e.clientY;
    fbDragVelRef.current = { y: e.clientY, t: performance.now() };
    if (fbSheetRef.current) fbSheetRef.current.style.transition = "none";
  };
  const onFbPointerMove = (e: React.PointerEvent) => {
    if (fbDragStartRef.current === null || !fbSheetRef.current) return;
    const dy = e.clientY - fbDragStartRef.current;
    const y = dy > 0 ? dy : dy * 0.15;
    fbSheetRef.current.style.transform = `translateY(${y}px)`;
    if (fbOverlayRef.current && dy > 0) {
      fbOverlayRef.current.style.opacity = String(Math.max(0.15, 1 - dy / 360));
    }
    fbDragVelRef.current = { y: e.clientY, t: performance.now() };
  };
  const onFbPointerUp = (e: React.PointerEvent) => {
    if (fbDragStartRef.current === null) return;
    const dy = e.clientY - fbDragStartRef.current;
    const dt = Math.max(16, performance.now() - fbDragVelRef.current.t);
    const vel = (e.clientY - fbDragVelRef.current.y) / dt;
    fbDragStartRef.current = null;
    if (dy > 100 || vel > 0.6) {
      setFeedbackOrder(null);
    } else if (fbSheetRef.current) {
      fbSheetRef.current.style.transition = "transform var(--duration-medium) var(--ease-drawer)";
      fbSheetRef.current.style.transform = "translateY(0px)";
      if (fbOverlayRef.current) fbOverlayRef.current.style.opacity = "1";
    }
  };

  const trackStage = (() => {
    if (!activeTrack) return 0;
    const ds = activeTrack.delivery?.status;
    if (ds === "delivered" || activeTrack.order.status === "completed") return 3;
    if (ds === "on_the_way") return 2;
    if (ds === "assigned" || ds === "picked_up") return 1;
    return 0;
  })();

  const trackLat = activeTrack?.delivery?.lastLat ?? activeTrack?.rider?.currentLat ?? null;
  const trackLng = activeTrack?.delivery?.lastLng ?? activeTrack?.rider?.currentLng ?? null;
  const osmUrl =
    trackLat !== null && trackLng !== null
      ? `https://www.openstreetmap.org/export/embed.html?bbox=${trackLng - 0.008},${trackLat - 0.006},${trackLng + 0.008},${trackLat + 0.006}&layer=mapnik&marker=${trackLat},${trackLng}`
      : null;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="h-8 w-8 rounded-full border-2 border-[#1d1d1f]/15 border-t-[#1d1d1f] animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#6e6e73]">Preparing today&apos;s menu…</p>
        </div>
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] flex items-center justify-center p-6 text-center">
        <div className="max-w-xs space-y-2">
          <h1 className="text-lg font-semibold tracking-tight">Menu Unavailable</h1>
          <p className="text-sm text-[#6e6e73]">{error}</p>
        </div>
      </div>
    );
  }

  const featuredDish = menu.items[0];

  return (
    <div
      className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] pb-28 antialiased selection:bg-[#ff6b35]/20"
      style={{
        fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif",
      }}
    >
      {/* Translucent Apple Glass Header */}
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/75 backdrop-blur-2xl backdrop-saturate-[180%]">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold tracking-[-0.02em] truncate">{menu.branch.name}</h1>
            <p className="text-[11px] text-[#6e6e73] truncate">
              {menu.branch.address || "Fresh Kitchen · Live Tracking"}
            </p>
          </div>

          {/* iOS Segmented Control: Delivery vs Pickup */}
          <div className="inline-flex rounded-full bg-black/[0.05] p-0.5 shrink-0">
            {(["delivery", "takeout"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setOrderType(mode)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-transform duration-150 active:scale-[0.96] ${
                  orderType === mode
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                    : "text-[#6e6e73]"
                }`}
              >
                {mode === "delivery" ? "Delivery" : "Pickup"}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-4 space-y-6">
        {/* ═══════════════════════════ TAB 1: EXPLORE ═══════════════════════════ */}
        {tab === "explore" && (
          <>
            {/* Optional PWA Install Pill */}
            {installPrompt && (
              <button
                type="button"
                onClick={async () => {
                  installPrompt.prompt();
                  await installPrompt.userChoice;
                  setInstallPrompt(null);
                }}
                className="w-full rounded-2xl bg-white border border-black/[0.06] shadow-[0_2px_12px_rgba(0,0,0,0.04)] px-4 py-3 flex items-center justify-between active:scale-[0.98] transition-transform duration-150"
              >
                <div className="flex items-center gap-3 text-left">
                  <div className="h-9 w-9 rounded-xl bg-[#1d1d1f] text-white flex items-center justify-center shrink-0">
                    <Download className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold">Install {menu.branch.name} App</div>
                    <div className="text-[11px] text-[#6e6e73]">1-tap ordering &amp; live rider map on your Home Screen</div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#ff6b35]">Get</span>
              </button>
            )}

            {/* Editorial Hero Card (Nano Banana Studio Photography) */}
            <section className="relative overflow-hidden rounded-[28px] bg-[#1d1d1f] aspect-[16/10] shadow-[0_12px_32px_rgba(0,0,0,0.10)] group">
              <img
                src="/customer-app/hero-biryani.jpg"
                alt={menu.branch.name}
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="relative h-full p-5 flex flex-col justify-between">
                <div className="inline-flex items-center gap-1.5 self-start rounded-full bg-white/85 backdrop-blur-md px-3 py-1 text-[11px] font-semibold text-[#1d1d1f]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Kitchen Open · From 5 min prep
                </div>
                <div className="flex items-end justify-between gap-3">
                  <div className="text-white">
                    <h2 className="text-[22px] font-bold tracking-[-0.025em] leading-tight">
                      Fresh from the Deg &amp; Grill
                    </h2>
                    <p className="text-xs text-white/85 mt-0.5">
                      Customize spice, add-ons &amp; track your rider live
                    </p>
                  </div>
                  {featuredDish && (
                    <button
                      type="button"
                      onClick={() => openDishSheet(featuredDish)}
                      className="shrink-0 rounded-full bg-white text-[#1d1d1f] px-4 py-2 text-xs font-semibold shadow-md active:scale-[0.96] transition-transform duration-150"
                    >
                      Order Now
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Editorial Spotlight Trio (Nano Banana Photography — Zero Captions Underneath) */}
            <section className="grid grid-cols-3 gap-2.5">
              {[
                { label: "Charcoal BBQ", img: "/customer-app/bbq-grill.jpg", q: "kabab" },
                { label: "Karahi & Naan", img: "/customer-app/karahi-naan.jpg", q: "karahi" },
                { label: "Lassi & Sweets", img: "/customer-app/drinks-dessert.jpg", q: "lassi" },
              ].map((card) => (
                <button
                  key={card.label}
                  type="button"
                  onClick={() => {
                    setActiveCategory("all");
                    setSearch(card.q);
                  }}
                  className="relative overflow-hidden rounded-2xl aspect-[4/3] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06)] group active:scale-[0.97] transition-transform duration-150"
                >
                  <img
                    src={card.img}
                    alt={card.label}
                    className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                  <span className="absolute bottom-2 left-2.5 right-2 text-left text-[11px] font-semibold text-white leading-tight">
                    {card.label}
                  </span>
                </button>
              ))}
            </section>

            {/* Search & Category Pills */}
            <section className="space-y-3">
              <div className="relative">
                <Search className="h-4 w-4 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search dishes, biryani, kababs..."
                  className="w-full rounded-2xl bg-white border border-black/[0.06] pl-10 pr-9 py-2.5 text-sm placeholder:text-[#86868b] shadow-[0_1px_3px_rgba(0,0,0,0.03)] focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 rounded-full bg-black/10 flex items-center justify-center text-[#1d1d1f]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveCategory("all")}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-transform duration-150 active:scale-[0.96] ${
                    activeCategory === "all"
                      ? "bg-[#1d1d1f] text-white"
                      : "bg-white text-[#6e6e73] border border-black/[0.06]"
                  }`}
                >
                  All
                </button>
                {menu.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-transform duration-150 active:scale-[0.96] ${
                      activeCategory === cat.id
                        ? "bg-[#1d1d1f] text-white"
                        : "bg-white text-[#6e6e73] border border-black/[0.06]"
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </section>

            {/* Dish Feed */}
            <section className="space-y-3">
              {filteredItems.length === 0 ? (
                <div className="rounded-3xl bg-white border border-black/[0.06] p-10 text-center text-sm text-[#6e6e73]">
                  No dishes match &ldquo;{search}&rdquo;.
                </div>
              ) : (
                filteredItems.map((dish) => {
                  const inBag = cart.filter((c) => c.item.id === dish.id).reduce((s, c) => s + c.quantity, 0);
                  return (
                    <button
                      key={dish.id}
                      type="button"
                      onClick={() => openDishSheet(dish)}
                      className="w-full text-left rounded-[22px] bg-white border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] p-3.5 flex items-center gap-3.5 group active:scale-[0.985] transition-transform duration-150"
                    >
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold text-[15px] tracking-[-0.015em] text-[#1d1d1f] truncate">
                            {dish.name}
                          </h3>
                          {inBag > 0 && (
                            <span className="shrink-0 rounded-full bg-[#ff6b35] text-white text-[10px] font-bold px-2 py-0.5 tabular-nums">
                              {inBag}
                            </span>
                          )}
                        </div>
                        {dish.description && (
                          <p className="text-xs text-[#6e6e73] line-clamp-2 leading-relaxed">
                            {dish.description}
                          </p>
                        )}
                        <div className="flex items-center gap-2.5 pt-0.5">
                          <span className="text-sm font-bold text-[#1d1d1f] tabular-nums">
                            {fmt(dish.priceCents)}
                          </span>
                          {dish.preparationTimeMin && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[10px] font-medium text-[#6e6e73] tabular-nums">
                              <Clock className="h-2.5 w-2.5" /> ~{dish.preparationTimeMin}m
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="relative h-24 w-24 rounded-2xl overflow-hidden shrink-0 bg-[#f5f5f7]">
                        <img
                          src={dishPhotoFor(dish)}
                          alt={dish.name}
                          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                        />
                        <span className="absolute bottom-1.5 right-1.5 h-7 w-7 rounded-full bg-white/95 shadow-md flex items-center justify-center text-[#1d1d1f]">
                          <Plus className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </section>
          </>
        )}

        {/* ═══════════════════════════ TAB 2: BAG & CHECKOUT ═══════════════════════════ */}
        {tab === "bag" && (
          <section className="space-y-4">
            <h2 className="text-2xl font-bold tracking-[-0.025em]">Your Bag</h2>

            {cart.length === 0 ? (
              <div className="rounded-3xl bg-white border border-black/[0.06] p-10 text-center space-y-3">
                <ShoppingBag className="h-9 w-9 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium">Your bag is empty</p>
                <button
                  type="button"
                  onClick={() => setTab("explore")}
                  className="rounded-full bg-[#1d1d1f] text-white px-5 py-2.5 text-xs font-semibold active:scale-[0.97] transition-transform duration-150"
                >
                  Browse Menu
                </button>
              </div>
            ) : (
              <form onSubmit={handlePlaceOrder} className="space-y-4">
                {/* Live Dish-Aware ETA Pill */}
                {liveBagEta && (
                  <div className="rounded-2xl bg-white border border-black/[0.06] p-4 flex items-center gap-3 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
                    <div className="h-10 w-10 rounded-full bg-[#ff6b35]/12 text-[#ff6b35] flex items-center justify-center shrink-0">
                      <Clock className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold tabular-nums">
                        Est. {orderType === "delivery" ? "Delivery" : "Ready"}: ~{liveBagEta.min}–{liveBagEta.max} min
                      </div>
                      <div className="text-xs text-[#6e6e73]">{liveBagEta.reason}</div>
                    </div>
                  </div>
                )}

                {/* Bag Items */}
                <div className="rounded-3xl bg-white border border-black/[0.06] divide-y divide-black/[0.05] overflow-hidden">
                  {cart.map((line) => (
                    <div key={line.key} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{line.item.name}</div>
                        {line.modifierSummary.length > 0 && (
                          <div className="text-xs text-[#6e6e73] truncate">{line.modifierSummary.join(" · ")}</div>
                        )}
                        {line.notes && <div className="text-[11px] text-[#ff6b35] mt-0.5">{line.notes}</div>}
                        <div className="text-xs font-semibold mt-1 tabular-nums">
                          {fmt(line.unitTotalCents * line.quantity)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(line.key, -1)}
                          className="h-8 w-8 rounded-full bg-[#f5f5f7] flex items-center justify-center active:scale-[0.94] transition-transform duration-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="text-sm font-semibold w-5 text-center tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(line.key, 1)}
                          className="h-8 w-8 rounded-full bg-[#f5f5f7] flex items-center justify-center active:scale-[0.94] transition-transform duration-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Guest Details */}
                <div className="rounded-3xl bg-white border border-black/[0.06] p-4 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73]">
                    Contact &amp; {orderType === "delivery" ? "Delivery" : "Pickup"}
                  </div>
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Full Name"
                    required
                    className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                  />
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="WhatsApp Number (+92300...)"
                    required
                    className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                  />
                  {orderType === "delivery" && deliveryZones.length > 0 && (
                    <div className="space-y-1.5">
                      <select
                        value={selectedZoneId || matchedZone?.id || ""}
                        onChange={(e) => setSelectedZoneId(e.target.value)}
                        className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                      >
                        <option value="">Select Delivery Area / Zone</option>
                        {deliveryZones.map((z) => (
                          <option key={z.id} value={z.id}>
                            {z.name} — {fmt(z.fee_cents)}
                            {z.free_delivery_min_cents
                              ? ` (Free over ${fmt(z.free_delivery_min_cents)})`
                              : ""}
                          </option>
                        ))}
                      </select>
                      {deliveryFeeInfo.remainingForFreeCents > 0 && (
                        <p className="text-[11px] font-medium text-[#ff6b35] pl-1 tabular-nums">
                          Add {fmt(deliveryFeeInfo.remainingForFreeCents)} more for Free Delivery!
                        </p>
                      )}
                      {deliveryFeeInfo.freeApplied && (
                        <p className="text-[11px] font-semibold text-emerald-600 pl-1">
                          ✓ Free Delivery unlocked for {matchedZone?.name}!
                        </p>
                      )}
                    </div>
                  )}
                  {orderType === "delivery" && (
                    <input
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Delivery Address (House, Street, Area)"
                      required
                      className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                    />
                  )}
                  <input
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Gate code or drop-off note (optional)"
                    className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                  />
                </div>

                {submitError && <p className="text-xs text-red-600 px-1">{submitError}</p>}

                {orderType === "delivery" && matchedZone && (
                  <div className="rounded-2xl bg-white border border-black/[0.06] px-4 py-3 text-xs space-y-1 tabular-nums">
                    <div className="flex justify-between text-[#6e6e73]">
                      <span>Subtotal</span>
                      <span>{fmt(cartTotalCents)}</span>
                    </div>
                    <div className="flex justify-between text-[#6e6e73]">
                      <span>Delivery ({matchedZone.name})</span>
                      <span className={deliveryFeeInfo.freeApplied ? "text-emerald-600 font-semibold" : ""}>
                        {deliveryFeeInfo.freeApplied ? "FREE" : fmt(deliveryFeeInfo.feeCents)}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-2xl bg-[#1d1d1f] text-white font-semibold py-4 text-[15px] shadow-[0_8px_24px_rgba(0,0,0,0.16)] active:scale-[0.98] transition-transform duration-150 tabular-nums"
                >
                  {submitting ? "Sending to Kitchen…" : `Place Order · ${fmt(grandTotalCents)}`}
                </button>
              </form>
            )}
          </section>
        )}

        {/* ═══════════════════════════ TAB 3: LIVE ORDERS & TRACKER ═══════════════════════════ */}
        {tab === "orders" && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold tracking-[-0.025em]">Your Orders</h2>
              {trackedOrderId && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-black/[0.06] px-2.5 py-1 text-[11px] font-semibold text-[#1d1d1f]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      sseConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-400"
                    }`}
                  />
                  {sseConnected ? "Live Stream" : "Connecting…"}
                </span>
              )}
            </div>

            {justConfirmedNumber && (
              <div className="rounded-2xl bg-emerald-600 text-white px-4 py-3 flex items-center gap-2.5 shadow-lg shadow-emerald-600/20">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <div className="text-xs">
                  <div className="font-bold">Order #{justConfirmedNumber} Sent to Kitchen!</div>
                  <div className="text-white/85">WhatsApp confirmation queued · Live updates streaming below.</div>
                </div>
              </div>
            )}

            {savedOrders.length === 0 ? (
              <div className="rounded-3xl bg-white border border-black/[0.06] p-10 text-center space-y-3">
                <Receipt className="h-9 w-9 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium">No orders yet</p>
                <p className="text-xs text-[#6e6e73]">Your live order tracker and rider map will appear here.</p>
              </div>
            ) : (
              <>
                {activeTrack && (
                  <div className="rounded-3xl bg-white border border-black/[0.06] p-5 space-y-4 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#ff6b35]">
                          {activeTrack.delivery?.status
                            ? activeTrack.delivery.status.replace("_", " ")
                            : activeTrack.order.status === "preparing"
                              ? "Preparing in Kitchen"
                              : activeTrack.order.status === "ready"
                                ? "Ready for Pickup / Rider"
                                : activeTrack.order.status === "completed"
                                  ? "Completed"
                                  : "Order Confirmed"}
                        </span>
                        <h3 className="text-lg font-bold tracking-tight">Order #{activeTrack.order.orderNumber}</h3>
                      </div>
                      <span className="text-sm font-bold tabular-nums">
                        {fmt(activeTrack.order.totalCents)}
                      </span>
                    </div>

                    {activeTrack.eta && trackStage < 3 && (
                      <div className="rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5 text-xs font-medium flex items-center gap-2">
                        <Clock className="h-4 w-4 text-[#ff6b35] shrink-0" />
                        <span>{trackStage === 2 ? "Rider is on the way (~10–15 min)" : activeTrack.eta.summaryText}</span>
                      </div>
                    )}

                    {/* 4-Step iOS Progress */}
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      {[
                        { label: "Kitchen", icon: ChefHat },
                        { label: "Rider", icon: Bike },
                        { label: "En Route", icon: MapPin },
                        { label: "Delivered", icon: CheckCircle2 },
                      ].map((s, idx) => {
                        const Icon = s.icon;
                        const active = idx <= trackStage;
                        return (
                          <div key={s.label} className="flex flex-col items-center gap-1.5">
                            <div
                              className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors ${
                                active ? "bg-[#1d1d1f] text-white" : "bg-[#f5f5f7] text-[#86868b]"
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </div>
                            <span className={`text-[10px] font-semibold ${active ? "text-[#1d1d1f]" : "text-[#86868b]"}`}>
                              {s.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {osmUrl ? (
                      <div className="relative rounded-2xl overflow-hidden border border-black/[0.06]">
                        <iframe title="Live Rider Map" src={osmUrl} className="w-full h-56 border-0" />
                        <button
                          type="button"
                          onClick={() => setFullMapOpen(true)}
                          className="absolute bottom-3 right-3 rounded-full bg-[#1d1d1f]/90 backdrop-blur text-white px-3.5 py-1.5 text-[11px] font-semibold shadow-lg active:scale-[0.96] transition-transform duration-150"
                        >
                          Full-Screen Live Map ↗
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-[#f5f5f7] p-4 text-center space-y-1">
                        <MapPin className="h-5 w-5 text-[#86868b] mx-auto" />
                        <p className="text-xs font-semibold text-[#1d1d1f]">
                          {trackStage === 0
                            ? "Being freshly prepared in the kitchen"
                            : "Waiting for rider live GPS signal…"}
                        </p>
                        <p className="text-[11px] text-[#6e6e73]">
                          The live map appears automatically as soon as your rider picks up the order.
                        </p>
                      </div>
                    )}

                    {activeTrack.rider && (
                      <div className="rounded-2xl bg-[#f5f5f7] p-3 flex items-center justify-between">
                        <div>
                          <div className="text-xs font-semibold">{activeTrack.rider.name}</div>
                          <div className="text-[11px] text-[#6e6e73] capitalize">
                            {activeTrack.rider.vehicleType}
                            {activeTrack.rider.vehiclePlate ? ` · ${activeTrack.rider.vehiclePlate}` : ""}
                          </div>
                        </div>
                        <a
                          href={`tel:${activeTrack.rider.phone}`}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#1d1d1f] text-white px-3.5 py-1.5 text-xs font-semibold"
                        >
                          <Phone className="h-3 w-3" /> Call
                        </a>
                      </div>
                    )}

                    <PaymentSlipCard
                      orderId={activeTrack.order.id}
                      orderTotalCents={activeTrack.order.totalCents}
                      currency={currency}
                      customerName={customerName || null}
                      customerPhone={customerPhone}
                      variant="light"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFullMapOpen(true)}
                        className="rounded-xl bg-[#f5f5f7] py-2.5 text-center text-xs font-semibold text-[#1d1d1f] active:scale-[0.97] transition-transform duration-150"
                      >
                        Full Live Map ↗
                      </button>
                      <button
                        type="button"
                        onClick={() => openFeedbackSheet(activeTrack.order.id, activeTrack.order.orderNumber)}
                        className="rounded-xl bg-[#ff6b35]/12 py-2.5 text-center text-xs font-semibold text-[#ff6b35] inline-flex items-center justify-center gap-1 active:scale-[0.97] transition-transform duration-150"
                      >
                        <Star className="h-3.5 w-3.5" /> Rate Meal
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73] px-1">
                    Order History ({savedOrders.length})
                  </div>
                  {savedOrders.map((ord) => {
                    const isSelected = ord.orderId === trackedOrderId;
                    const badgeLabel = ord.deliveryStatus
                      ? ord.deliveryStatus.replace("_", " ")
                      : ord.status || "confirmed";
                    return (
                      <button
                        key={ord.orderId}
                        type="button"
                        onClick={() => setSelectedOrderId(ord.orderId)}
                        className={`w-full text-left rounded-2xl bg-white border p-4 flex items-center justify-between gap-3 transition active:scale-[0.99] ${
                          isSelected ? "border-[#1d1d1f] shadow-sm" : "border-black/[0.06]"
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold">#{ord.orderNumber}</span>
                            <span className="rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#1d1d1f]">
                              {badgeLabel}
                            </span>
                          </div>
                          <div className="text-xs text-[#6e6e73] truncate">{ord.itemsSummary || "Order items"}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold tabular-nums">{fmt(ord.totalCents)}</div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ff6b35] mt-0.5">
                            Track Live →
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}

        {/* ═══════════════════════════ TAB 4: ACCOUNT ═══════════════════════════ */}
        {tab === "account" && (
          <section className="space-y-4">
            <h2 className="text-2xl font-bold tracking-[-0.025em]">Account</h2>

            {/* Profile Summary Card */}
            <div className="rounded-[24px] bg-white border border-black/[0.06] p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
              <div className="h-12 w-12 rounded-full bg-[#1d1d1f] text-white font-bold text-sm flex items-center justify-center shrink-0">
                {(customerName.trim() || "Guest")
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || "")
                  .join("") || "G"}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[15px] truncate">{customerName.trim() || "Guest Diner"}</div>
                <div className="text-xs text-[#6e6e73] truncate">
                  {customerPhone.trim() || "Add WhatsApp number for live order updates"}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#f5f5f7] px-3 py-1 text-[11px] font-semibold text-[#1d1d1f] tabular-nums">
                {savedOrders.length} {savedOrders.length === 1 ? "Order" : "Orders"}
              </span>
            </div>

            {/* Saved Details Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveProfile(true);
              }}
              className="rounded-[24px] bg-white border border-black/[0.06] p-5 space-y-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.03)]"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">
                Saved Details (1-Tap Checkout)
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#6e6e73] pl-1">Full Name</label>
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your Full Name"
                  className="w-full rounded-xl bg-[#f5f5f7] border border-black/[0.05] px-3.5 py-2.5 text-sm text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#6e6e73] pl-1">WhatsApp Number</label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+92 300 1234567"
                  className="w-full rounded-xl bg-[#f5f5f7] border border-black/[0.05] px-3.5 py-2.5 text-sm text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between pl-1">
                  <label className="text-xs font-medium text-[#6e6e73]">Default Delivery Address</label>
                  <button
                    type="button"
                    disabled={locatingAddress}
                    onClick={handleUseMyGpsAddress}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ff6b35] active:scale-[0.96] transition-transform duration-100"
                  >
                    <MapPin className="h-3 w-3" />
                    {locatingAddress ? "Locating…" : "Use My GPS"}
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="House / Flat, Street, Block, Area"
                  className="w-full rounded-xl bg-[#f5f5f7] border border-black/[0.05] px-3.5 py-2.5 text-sm text-[#1d1d1f] resize-none focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                />
              </div>

              {accountNotice && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{accountNotice}</span>
                </div>
              )}

              <button
                type="submit"
                className={`w-full rounded-2xl font-semibold py-3.5 text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform duration-150 ${
                  profileSaved ? "bg-emerald-600 text-white" : "bg-[#1d1d1f] text-white"
                }`}
              >
                {profileSaved ? (
                  <>
                    <Check className="h-4 w-4" /> Saved to Device
                  </>
                ) : (
                  "Save Preferences"
                )}
              </button>
            </form>

            {/* Quick Actions (iOS Grouped Settings List) */}
            <div className="rounded-[24px] bg-white border border-black/[0.06] divide-y divide-black/[0.05] overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
              {menu.branch.phone && (
                <a
                  href={`https://wa.me/${menu.branch.phone.replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-3.5 flex items-center justify-between text-sm hover:bg-black/[0.02]"
                >
                  <span className="flex items-center gap-2.5 font-medium">
                    <Phone className="h-4 w-4 text-emerald-600" />
                    Message {menu.branch.name} on WhatsApp
                  </span>
                  <span className="text-xs text-[#86868b]">↗</span>
                </a>
              )}

              {installPrompt && (
                <button
                  type="button"
                  onClick={async () => {
                    installPrompt.prompt();
                    await installPrompt.userChoice;
                    setInstallPrompt(null);
                  }}
                  className="w-full px-4 py-3.5 flex items-center justify-between text-sm hover:bg-black/[0.02]"
                >
                  <span className="flex items-center gap-2.5 font-medium">
                    <Download className="h-4 w-4 text-[#ff6b35]" />
                    Install App on Home Screen
                  </span>
                  <span className="text-xs font-semibold text-[#ff6b35]">Install</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleClearAccount}
                className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-red-600 hover:bg-red-50/50"
              >
                <span className="font-medium">Clear Saved Details &amp; History</span>
              </button>
            </div>
          </section>
        )}
      </main>

      {/* ═══════════════════════════ SWIPE-TO-DISMISS DISH SHEET ═══════════════════════════ */}
      {activeDish && (
        <div
          ref={dishOverlayRef}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center transition-opacity duration-200"
          onClick={() => setActiveDish(null)}
        >
          <div
            ref={dishSheetRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-[32px] sm:rounded-[32px] bg-white text-[#1d1d1f] shadow-2xl"
          >
            {/* Full-bleed Food Photo Header + iOS Drag Handle */}
            <div
              onPointerDown={onSheetPointerDown}
              onPointerMove={onSheetPointerMove}
              onPointerUp={onSheetPointerUp}
              style={{ touchAction: "pan-x" }}
              className="relative h-56 w-full bg-[#f5f5f7] cursor-grab active:cursor-grabbing"
            >
              <img
                src={dishPhotoFor(activeDish)}
                alt={activeDish.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute top-2.5 inset-x-0 flex justify-center">
                <span className="h-1.5 w-10 rounded-full bg-white/80 shadow" />
              </div>
              <button
                type="button"
                onClick={() => setActiveDish(null)}
                className="absolute top-4 right-4 h-8 w-8 rounded-full bg-white/85 backdrop-blur-md flex items-center justify-center text-[#1d1d1f] shadow active:scale-[0.94] transition-transform duration-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-xl font-bold tracking-[-0.02em]">{activeDish.name}</h2>
                  <span className="text-lg font-bold tabular-nums">{fmt(activeDish.priceCents)}</span>
                </div>
                {activeDish.description && (
                  <p className="text-xs text-[#6e6e73] mt-1 leading-relaxed">{activeDish.description}</p>
                )}
              </div>

              {(activeDish.modifierGroups || []).map((grp) => {
                const picked = selectedByGroup[grp.id] || [];
                const single = grp.maxSelections === 1 || (grp.isRequired && grp.maxSelections <= 1);
                return (
                  <div key={grp.id} className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold flex items-center gap-1.5">
                        {grp.name.toLowerCase().includes("spice") && <Flame className="h-3.5 w-3.5 text-[#ff6b35]" />}
                        {grp.name}
                        {grp.isRequired && <span className="text-[11px] text-[#ff6b35] font-semibold">Required</span>}
                      </span>
                      {!single && grp.maxSelections > 1 && (
                        <span className="text-[11px] text-[#86868b]">Up to {grp.maxSelections}</span>
                      )}
                    </div>

                    {single ? (
                      <div className="flex flex-wrap gap-2">
                        {grp.modifiers.map((mod) => {
                          const active = picked.includes(mod.id);
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() => toggleModifier(grp, mod.id)}
                              className={`rounded-full px-4 py-2 text-xs font-semibold transition-transform duration-150 active:scale-[0.96] ${
                                active
                                  ? "bg-[#1d1d1f] text-white"
                                  : "bg-[#f5f5f7] text-[#1d1d1f]"
                              }`}
                            >
                              {mod.name}
                              {mod.priceCents > 0 ? ` +${fmt(mod.priceCents)}` : ""}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {grp.modifiers.map((mod) => {
                          const active = picked.includes(mod.id);
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() => toggleModifier(grp, mod.id)}
                              className={`w-full rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs border transition-colors ${
                                active
                                  ? "border-[#1d1d1f] bg-[#1d1d1f]/[0.03]"
                                  : "border-black/[0.06] bg-white"
                              }`}
                            >
                              <span className="flex items-center gap-2.5 font-medium">
                                <span
                                  className={`h-4 w-4 rounded-full flex items-center justify-center border ${
                                    active ? "bg-[#1d1d1f] border-[#1d1d1f] text-white" : "border-black/20"
                                  }`}
                                >
                                  {active && <Check className="h-2.5 w-2.5" />}
                                </span>
                                {mod.name}
                              </span>
                              {mod.priceCents > 0 && (
                                <span className="text-[#6e6e73] tabular-nums">+{fmt(mod.priceCents)}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Kitchen Note */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#6e6e73]">Kitchen note (optional)</label>
                <input
                  value={dishNote}
                  onChange={(e) => setDishNote(e.target.value)}
                  placeholder="No onions, extra spicy..."
                  className="w-full rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_NOTES.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setDishNote((p) => (p ? `${p}, ${chip}` : chip))}
                      className="rounded-full bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-medium text-[#6e6e73]"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quantity & Add CTA */}
              <div className="flex items-center gap-3 pt-2 border-t border-black/[0.06]">
                <div className="inline-flex items-center gap-2 rounded-full bg-[#f5f5f7] p-1">
                  <button
                    type="button"
                    onClick={() => setDishQty((q) => Math.max(1, q - 1))}
                    className="h-8 w-8 rounded-full bg-white shadow-sm flex items-center justify-center active:scale-[0.94] transition-transform duration-100"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-sm font-bold w-5 text-center tabular-nums">{dishQty}</span>
                  <button
                    type="button"
                    onClick={() => setDishQty((q) => q + 1)}
                    className="h-8 w-8 rounded-full bg-white shadow-sm flex items-center justify-center active:scale-[0.94] transition-transform duration-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={activeDishPricing.missingRequired}
                  onClick={addActiveDishToBag}
                  className="flex-1 rounded-full bg-[#1d1d1f] disabled:bg-black/20 text-white font-semibold py-3.5 text-sm active:scale-[0.97] transition-transform duration-150 tabular-nums"
                >
                  Add · {fmt(activeDishPricing.unitTotalCents * dishQty)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════ FULL-SCREEN LIVE RIDER MAP MODAL ═══════════════════════════ */}
      {fullMapOpen && activeTrack && (
        <div className="fixed inset-0 z-50 bg-[#f5f5f7] flex flex-col">
          {/* Floating Glass Top Bar */}
          <div className="absolute top-4 inset-x-4 z-10 max-w-lg mx-auto flex items-center justify-between rounded-2xl bg-white/85 backdrop-blur-2xl border border-white/70 shadow-lg px-4 py-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Live Rider GPS Stream
              </div>
              <div className="text-sm font-bold text-[#1d1d1f]">Order #{activeTrack.order.orderNumber}</div>
            </div>
            <button
              type="button"
              onClick={() => setFullMapOpen(false)}
              className="h-9 w-9 rounded-full bg-[#f5f5f7] flex items-center justify-center text-[#1d1d1f] active:scale-[0.94] transition-transform duration-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Full-Screen Live Map */}
          <div className="flex-1 w-full bg-[#e5e5ea] flex items-center justify-center">
            {osmUrl ? (
              <iframe title="Full-Screen Rider Live Map" src={osmUrl} className="w-full h-full border-0" />
            ) : (
              <div className="text-center p-8 space-y-2 max-w-xs">
                <Bike className="h-10 w-10 text-[#6e6e73] mx-auto" />
                <p className="text-sm font-semibold text-[#1d1d1f]">Waiting for Rider GPS</p>
                <p className="text-xs text-[#6e6e73]">
                  Live map pin will appear automatically as soon as your rider picks up the order and starts moving.
                </p>
              </div>
            )}
          </div>

          {/* Floating Bottom Rider & Status Card */}
          <div className="absolute bottom-5 inset-x-4 z-10 max-w-lg mx-auto rounded-[28px] bg-white/90 backdrop-blur-2xl border border-white/80 shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#ff6b35] capitalize">
                  {activeTrack.delivery?.status?.replace("_", " ") || activeTrack.order.status}
                </div>
                {activeTrack.eta && (
                  <div className="text-sm font-bold text-[#1d1d1f]">
                    {trackStage === 2 ? "Arriving in ~10–15 min" : activeTrack.eta.summaryText}
                  </div>
                )}
              </div>
              {activeTrack.rider && (
                <a
                  href={`tel:${activeTrack.rider.phone}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#1d1d1f] text-white px-4 py-2 text-xs font-semibold"
                >
                  <Phone className="h-3.5 w-3.5" /> Call {activeTrack.rider.name.split(" ")[0]}
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════ IN-APP APPLE FEEDBACK SHEET ═══════════════════════════ */}
      {feedbackOrder && (
        <div
          ref={fbOverlayRef}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center transition-opacity duration-200"
          onClick={() => setFeedbackOrder(null)}
        >
          <div
            ref={fbSheetRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-[32px] sm:rounded-[32px] bg-white text-[#1d1d1f] p-5 pb-7 shadow-2xl space-y-5"
          >
            <div
              onPointerDown={onFbPointerDown}
              onPointerMove={onFbPointerMove}
              onPointerUp={onFbPointerUp}
              style={{ touchAction: "pan-x" }}
              className="pt-1 pb-2 flex flex-col items-center cursor-grab active:cursor-grabbing"
            >
              <span className="h-1.5 w-10 rounded-full bg-black/15" />
            </div>

            {fbDone ? (
              <div className="py-8 text-center space-y-2.5">
                <div className="h-14 w-14 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h3 className="text-lg font-bold tracking-tight">Thank You!</h3>
                <p className="text-xs text-[#6e6e73]">Your review helps our kitchen serve you even better.</p>
              </div>
            ) : (
              <form onSubmit={submitInAppFeedback} className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#ff6b35]">
                      Rate Order #{feedbackOrder.orderNumber}
                    </div>
                    <h3 className="text-xl font-bold tracking-tight mt-0.5">How was your meal?</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFeedbackOrder(null)}
                    className="h-8 w-8 rounded-full bg-[#f5f5f7] flex items-center justify-center text-[#1d1d1f]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Interactive 5-Star Picker */}
                <div className="flex items-center justify-center gap-2 py-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setFbRating(star)}
                      className="h-12 w-12 rounded-2xl bg-[#f5f5f7] flex items-center justify-center active:scale-[0.9] transition-transform"
                      style={{ transitionTimingFunction: "var(--ease-bounce)", transitionDuration: "200ms" }}
                    >
                      <Star
                        className={`h-6 w-6 ${
                          star <= fbRating ? "fill-[#ff6b35] text-[#ff6b35]" : "text-black/20"
                        }`}
                      />
                    </button>
                  ))}
                </div>

                {/* Quick Highlight Chips */}
                <div className="flex flex-wrap justify-center gap-2">
                  {["Hot & Fresh", "Amazing Flavor", "Perfect Spice", "Fast Delivery", "Great Portions"].map(
                    (tag) => {
                      const on = fbTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setFbTags((prev) => (on ? prev.filter((t) => t !== tag) : [...prev, tag]))
                          }
                          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-transform duration-150 active:scale-[0.95] ${
                            on ? "bg-[#1d1d1f] text-white" : "bg-[#f5f5f7] text-[#6e6e73]"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    },
                  )}
                </div>

                <textarea
                  rows={2}
                  value={fbComment}
                  onChange={(e) => setFbComment(e.target.value)}
                  placeholder="Anything you loved or we can improve? (optional)"
                  className="w-full rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5 text-xs text-[#1d1d1f] resize-none focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
                />

                <button
                  type="submit"
                  disabled={fbSubmitting}
                  className="w-full rounded-2xl bg-[#1d1d1f] text-white font-semibold py-3.5 text-sm active:scale-[0.98] transition-transform duration-150"
                >
                  {fbSubmitting ? "Submitting…" : "Submit Review"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════ FLOATING iOS TRANSLUCENT TAB DOCK ═══════════════════════════ */}
      <nav className="fixed bottom-4 inset-x-4 z-40 max-w-md mx-auto">
        <div className="rounded-[28px] border border-white/70 bg-white/80 backdrop-blur-2xl backdrop-saturate-[180%] shadow-[0_12px_36px_rgba(0,0,0,0.12)] grid grid-cols-4 p-1.5">
          {(
            [
              { key: "explore", label: "Explore", icon: Compass },
              { key: "bag", label: "Bag", icon: ShoppingBag, badge: cartCount },
              { key: "orders", label: "Orders", icon: Receipt, badge: savedOrders.length > 0 && trackStage < 3 ? 1 : 0 },
              { key: "account", label: "Account", icon: User },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchTab(item.key)}
                className={`relative rounded-2xl py-2 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-transform duration-150 active:scale-[0.94] ${
                  active ? "bg-[#1d1d1f] text-white" : "text-[#6e6e73]"
                }`}
              >
                <div className="relative">
                  <Icon className="h-4 w-4" />
                  {"badge" in item && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 h-4 min-w-4 px-1 rounded-full bg-[#ff6b35] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
