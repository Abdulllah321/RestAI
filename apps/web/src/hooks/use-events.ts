"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/fetcher";

export interface EventStaffMember {
  name: string;
  role: string;
  phone?: string;
}

export interface EventEquipmentItem {
  label: string;
  done: boolean;
}

export interface EventMenuItemRow {
  id?: string;
  menu_item_id?: string | null;
  menuItemId?: string | null;
  name: string;
  category_label?: string;
  categoryLabel?: string;
  unit_label?: string;
  unitLabel?: string;
  quantity: number;
  unit_price_cents?: number;
  unitPriceCents?: number;
  total_cents?: number;
  prep_notes?: string | null;
  prepNotes?: string | null;
}

export interface EventPaymentRow {
  id: string;
  amount_cents: number;
  method: string;
  milestone: string;
  reference: string | null;
  notes: string | null;
  paid_at: string;
}

export interface EventContract {
  id: string;
  event_number: string;
  title: string;
  event_type: string;
  status: "inquiry" | "quoted" | "confirmed" | "in_prep" | "completed" | "cancelled";
  event_date: string;
  end_date: string | null;
  guest_count: number;
  venue_name: string | null;
  venue_address: string | null;
  service_style: string;
  host_name: string;
  host_phone: string | null;
  host_email: string | null;
  package_id?: string | null;
  venue_id?: string | null;
  package_name: string | null;
  price_per_guest_cents: number;
  setup_fee_cents: number;
  service_charge_cents: number;
  discount_cents: number;
  tax_cents: number;
  total_cents: number;
  deposit_due_cents: number;
  paid_cents: number;
  balance_due_cents: number;
  item_count?: number;
  staff_assigned: EventStaffMember[];
  equipment_checklist: EventEquipmentItem[];
  dietary_notes: string | null;
  notes: string | null;
  linked_order_id: string | null;
  created_at: string;
  items?: EventMenuItemRow[];
  payments?: EventPaymentRow[];
}

export interface EventsSummary {
  total: number;
  upcoming14d: number;
  confirmedCount: number;
  contractedTotalCents: number;
  collectedCents: number;
  balanceDueCents: number;
  upcomingGuests: number;
}

export interface EventsListResponse {
  events: EventContract[];
  summary: EventsSummary;
}

export function useEvents(filters?: { status?: string; q?: string; upcoming?: boolean }) {
  const params = new URLSearchParams();
  if (filters?.status && filters.status !== "all") params.set("status", filters.status);
  if (filters?.q) params.set("q", filters.q);
  if (filters?.upcoming) params.set("upcoming", "true");
  const qs = params.toString();

  return useQuery<EventsListResponse>({
    queryKey: ["events", filters?.status ?? "all", filters?.q ?? "", Boolean(filters?.upcoming)],
    queryFn: () => apiFetch<EventsListResponse>(`/api/events${qs ? `?${qs}` : ""}`),
  });
}

export function useEventDetail(eventId: string | null) {
  return useQuery<EventContract>({
    queryKey: ["events", "detail", eventId],
    queryFn: () => apiFetch<EventContract>(`/api/events/${eventId}`),
    enabled: Boolean(eventId),
  });
}

export function useCreateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch<EventContract>("/api/events", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}

export function useUpdateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & Record<string, unknown>) =>
      apiFetch<EventContract>(`/api/events/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}

export function useRecordEventPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      eventId,
      ...payload
    }: {
      eventId: string;
      amountCents: number;
      method: string;
      milestone: string;
      reference?: string;
      notes?: string;
    }) =>
      apiFetch(`/api/events/${eventId}/payments`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}

export function useSendEventToKitchen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) =>
      apiFetch(`/api/events/${eventId}/send-to-kitchen`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["events"] });
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/events/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}
