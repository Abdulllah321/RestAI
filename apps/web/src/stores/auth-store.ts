import { create } from "zustand";
import { persist } from "zustand/middleware";

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationId: string;
  branches: string[];
  customRoleId?: string | null;
  effectivePermissions?: string[];
  revokedPermissions?: string[];
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  selectedBranchId: string | null;
  branchCurrency: string;
  branchTimezone: string;
  setAuth: (user: User, accessToken: string, refreshToken: string) => void;
  setAccessToken: (token: string) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  setSelectedBranch: (branchId: string) => void;
  setBranchMeta: (currency?: string | null, timezone?: string | null) => void;
  setEffectivePermissions: (effective: string[], revoked?: string[], role?: string) => void;
  logout: () => void;
  isAuthenticated: () => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      selectedBranchId: null,
      branchCurrency: "USD",
      branchTimezone: "America/New_York",
      setAuth: (user, accessToken, refreshToken) => {
        const branchId = user.branches?.[0] || null;
        set({ user, accessToken, refreshToken, selectedBranchId: branchId });
        if (typeof window !== "undefined") {
          localStorage.setItem("access_token", accessToken);
          localStorage.setItem("refresh_token", refreshToken);
          if (branchId) localStorage.setItem("selected_branch_id", branchId);
        }
      },
      setAccessToken: (accessToken) => {
        set({ accessToken });
        if (typeof window !== "undefined") {
          localStorage.setItem("access_token", accessToken);
        }
      },
      setTokens: (accessToken, refreshToken) => {
        set({ accessToken, refreshToken });
        if (typeof window !== "undefined") {
          localStorage.setItem("access_token", accessToken);
          localStorage.setItem("refresh_token", refreshToken);
        }
      },
      setSelectedBranch: (branchId) => {
        set({ selectedBranchId: branchId });
        if (typeof window !== "undefined") {
          localStorage.setItem("selected_branch_id", branchId);
        }
      },
      setBranchMeta: (currency, timezone) => {
        const nextCurrency = currency || "USD";
        const nextTimezone = timezone || "America/New_York";
        set({ branchCurrency: nextCurrency, branchTimezone: nextTimezone });
        if (typeof window !== "undefined") {
          localStorage.setItem("branch_currency", nextCurrency);
          localStorage.setItem("branch_timezone", nextTimezone);
        }
      },
      setEffectivePermissions: (effective, revoked = [], role) => {
        const cur = get().user;
        if (!cur) return;
        set({
          user: {
            ...cur,
            ...(role ? { role } : {}),
            effectivePermissions: effective,
            revokedPermissions: revoked,
          },
        });
      },
      logout: () => {
        set({ user: null, accessToken: null, refreshToken: null, selectedBranchId: null });
        if (typeof window !== "undefined") {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          localStorage.removeItem("selected_branch_id");
        }
      },
      isAuthenticated: () => !!get().accessToken,
    }),
    { name: "restai-auth" }
  )
);
