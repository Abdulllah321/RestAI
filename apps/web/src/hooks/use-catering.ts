"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/fetcher";

export interface CateringPackageItem {
  menuItemId?: string | null;
  name: string;
  categoryLabel: string;
  unitLabel: string;
  quantity: number;
  unitPriceCents: number;
}

export interface CateringPackage {
  id: string;
  organization_id: string;
  branch_id: string;
  name: string;
  service_style: string;
  description: string | null;
  price_per_guest_cents: number;
  min_guests: number;
  setup_fee_cents: number;
  service_charge_cents: number;
  items: CateringPackageItem[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CateringPackagePayload {
  name: string;
  serviceStyle: string;
  description?: string | null;
  pricePerGuestCents: number;
  minGuests: number;
  setupFeeCents: number;
  serviceChargeCents: number;
  items: CateringPackageItem[];
  isActive: boolean;
}

export interface CateringVendor {
  id: string;
  organization_id: string;
  branch_id: string;
  name: string;
  specialty: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  default_rate_cents: number;
  rate_type: string;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CateringVendorPayload {
  name: string;
  specialty: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  defaultRateCents: number;
  rateType: string;
  notes?: string | null;
  isActive: boolean;
}

export interface CateringVenue {
  id: string;
  organization_id: string;
  branch_id: string;
  name: string;
  address: string | null;
  max_capacity: number;
  contact_name: string | null;
  contact_phone: string | null;
  outdoor_grill_allowed: boolean;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CateringVenuePayload {
  name: string;
  address?: string | null;
  maxCapacity: number;
  contactName?: string | null;
  contactPhone?: string | null;
  outdoorGrillAllowed: boolean;
  notes?: string | null;
  isActive: boolean;
}

export function useCateringPackages() {
  return useQuery<CateringPackage[]>({
    queryKey: ["catering", "packages"],
    queryFn: () => apiFetch<CateringPackage[]>("/api/catering/packages"),
  });
}

export function useCreateCateringPackage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CateringPackagePayload) =>
      apiFetch<CateringPackage>("/api/catering/packages", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "packages"] }),
  });
}

export function useUpdateCateringPackage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & Partial<CateringPackagePayload>) =>
      apiFetch<CateringPackage>(`/api/catering/packages/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "packages"] }),
  });
}

export function useDeleteCateringPackage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/catering/packages/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "packages"] }),
  });
}

export function useCateringVendors() {
  return useQuery<CateringVendor[]>({
    queryKey: ["catering", "vendors"],
    queryFn: () => apiFetch<CateringVendor[]>("/api/catering/vendors"),
  });
}

export function useCreateCateringVendor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CateringVendorPayload) =>
      apiFetch<CateringVendor>("/api/catering/vendors", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "vendors"] }),
  });
}

export function useUpdateCateringVendor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & Partial<CateringVendorPayload>) =>
      apiFetch<CateringVendor>(`/api/catering/vendors/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "vendors"] }),
  });
}

export function useDeleteCateringVendor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/catering/vendors/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "vendors"] }),
  });
}

export function useCateringVenues() {
  return useQuery<CateringVenue[]>({
    queryKey: ["catering", "venues"],
    queryFn: () => apiFetch<CateringVenue[]>("/api/catering/venues"),
  });
}

export function useCreateCateringVenue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CateringVenuePayload) =>
      apiFetch<CateringVenue>("/api/catering/venues", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "venues"] }),
  });
}

export function useUpdateCateringVenue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & Partial<CateringVenuePayload>) =>
      apiFetch<CateringVenue>(`/api/catering/venues/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "venues"] }),
  });
}

export function useDeleteCateringVenue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/catering/venues/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catering", "venues"] }),
  });
}
