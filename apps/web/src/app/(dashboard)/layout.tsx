"use client";

import { useAuthStore } from "@/stores/auth-store";
import { OfflineSyncBanner } from "@/components/offline-sync-banner";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  LayoutDashboard,
  UtensilsCrossed,
  Percent,
  ClipboardList,
  Grid3X3,
  CalendarClock,
  ChefHat,
  Package,
  ShoppingCart,
  Wifi,
  Heart,
  Users,
  CreditCard,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  Building2,
  ChevronDown,
  Store,
  Smartphone,
  Megaphone,
  Share2,
  Wallet,
  Receipt,
  ScrollText,
  ShieldAlert,
  CalendarHeart,
  MessageCircle,
  Star,
  Bike,
  Landmark,
  ShieldCheck,
  Printer,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@restai/ui/components/select";
import { cn } from "@/lib/utils";
import { canAccessRoute, landingRouteForRole, roleLabel } from "@/lib/permissions";
import { useOrgSettings, useBranches, useBranchSettings } from "@/hooks/use-settings";
import { NotificationBell } from "@/components/notification-bell";
import { WhatsAppHandoffNotifier } from "@/components/whatsapp-handoff-notifier";
import { apiFetch } from "@/lib/fetcher";

interface NavGroup {
  label: string;
  items: {
    href: string;
    label: string;
    icon: React.ElementType;
    children?: { href: string; label: string }[];
  }[];
}

interface Branch {
  id: string;
  name: string;
  slug: string;
  address: string | null;
}

const navGroups: NavGroup[] = [
  {
    label: "General",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/pos", label: "POS", icon: Smartphone },
      { href: "/orders", label: "Orders", icon: ClipboardList },
      { href: "/tables", label: "Tables", icon: Grid3X3 },
      { href: "/reservations", label: "Reservations", icon: CalendarClock },
      { href: "/kitchen", label: "Kitchen", icon: ChefHat },
      { href: "/events", label: "Events & Catering", icon: CalendarHeart },
      { href: "/riders", label: "Riders & Delivery", icon: Bike },
      { href: "/whatsapp", label: "WhatsApp Bot", icon: MessageCircle },
      { href: "/feedback", label: "Feedback", icon: Star },
      { href: "/connections", label: "Connections", icon: Wifi },
      { href: "/menu", label: "Menu", icon: UtensilsCrossed },
      { href: "/deals", label: "Deals & Happy Hour", icon: Percent },
    ],
  },
  {
    label: "Register",
    items: [
      { href: "/payments", label: "Payments", icon: CreditCard },
      { href: "/caja", label: "Cash Drawer", icon: Wallet },
      { href: "/invoices", label: "Invoices", icon: Receipt },
      {
        href: "/finance",
        label: "Finance & ERP",
        icon: Landmark,
        children: [
          { href: "/finance", label: "Overview & Day-End" },
          { href: "/finance/coa", label: "Chart of Accounts" },
          { href: "/finance/vouchers", label: "Vouchers (JV / PV / RV)" },
          { href: "/finance/ledger", label: "General Ledger" },
          { href: "/finance/trial-balance", label: "Trial Balance & P&L" },
          { href: "/finance/cash-book", label: "Cash & Bank Book" },
          { href: "/finance/reconciliation", label: "Bank Reconciliation" },
          { href: "/finance/mappings", label: "Bank & Merchant Map" },
        ],
      },
    ],
  },
  {
    label: "Management",
    items: [
      { href: "/inventory", label: "Inventory", icon: Package },
      { href: "/procurement", label: "Purchases & Suppliers", icon: ShoppingCart },
      { href: "/staff", label: "Staff", icon: Users },
      { href: "/roles", label: "Roles & Permissions", icon: ShieldCheck },
      { href: "/printers", label: "Thermal Printers", icon: Printer },
    ],
  },
  {
    label: "Business",
    items: [
      { href: "/loyalty", label: "Loyalty", icon: Heart },
      { href: "/campaigns", label: "Campaigns", icon: Megaphone },
      { href: "/referrals", label: "Referrals", icon: Share2 },
      { href: "/reports", label: "Reports", icon: BarChart3 },
      { href: "/audit", label: "Audit Log", icon: ScrollText },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

/**
 * La navegación se deriva de la MISMA matriz de permisos que aplica la API.
 * Antes había una lista paralela por rol que se desincronizó: el cocinero
 * aterrizaba en "/" (que exige reports:read, permiso que no tiene) y recibía dos
 * bandas rojas de error nada más fichar.
 *
 * Un rol desconocido ahora no ve NADA, en vez de heredar el menú completo de
 * administrador como ocurría con el antiguo `|| roleNavAccess.org_admin`.
 */
function getFilteredNavGroups(
  role: string | undefined,
  sunatEnabled: boolean,
  effectivePermissions?: readonly string[],
  revokedPermissions?: readonly string[],
): NavGroup[] {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          canAccessRoute(role, item.href, effectivePermissions, revokedPermissions) &&
          (item.href !== "/invoices" || sunatEnabled),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

function isActive(pathname: string, href: string) {
  return pathname === href || (href !== "/" && pathname.startsWith(href));
}

function BrandMark({ logoUrl }: { logoUrl?: string | null }) {
  if (logoUrl) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
        <img src={logoUrl} alt="Logo" className="h-full w-full object-contain p-0.5" />
      </div>
    );
  }
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
      <Store className="h-4 w-4" />
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const {
    user,
    accessToken,
    isAuthenticated,
    logout,
    selectedBranchId,
    branchCurrency,
    setSelectedBranch,
    setBranchMeta,
    setEffectivePermissions,
  } = useAuthStore();
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const queryClient = useQueryClient();

  const { data: org } = useOrgSettings();
  const { data: branches } = useBranches();
  const { data: branchSettings } = useBranchSettings();
  const availableBranches = branches ?? [];
  const canSwitchBranch = availableBranches.length > 1;
  const sunatEnabled = Boolean(org?.settings?.sunat_enabled);

  useEffect(() => {
    if (branchSettings) {
      setBranchMeta(branchSettings.currency, branchSettings.timezone);
    }
  }, [branchSettings, setBranchMeta]);

  const currentBranch = availableBranches.find((branch: Branch) => branch.id === selectedBranchId);

  const handleBranchChange = useCallback(
    (branchId: string) => {
      if (branchId === selectedBranchId) return;
      setSelectedBranch(branchId);
      queryClient.invalidateQueries();
    },
    [selectedBranchId, setSelectedBranch, queryClient],
  );

  useEffect(() => {
    if (!isAuthenticated()) {
      router.push("/login");
    }
  }, [isAuthenticated, router]);

  // Hydrate live custom role & per-user permission overrides from /api/auth/me
  useEffect(() => {
    if (!accessToken) return;
    apiFetch<any>("/api/auth/me", { includeBranchHeader: false })
      .then((me) => {
        if (Array.isArray(me?.effectivePermissions)) {
          setEffectivePermissions(me.effectivePermissions, me.revokedPermissions || [], me.role);
        }
      })
      .catch(() => {});
  }, [accessToken, setEffectivePermissions]);

  // Guard de ruta real. Ocultar el enlace en el menú no impedía escribir la URL:
  // /settings estaba oculto para el gerente pero seguía siendo accesible, y sus
  // GET tampoco exigían permiso, así que podía bajar el IGV del 18 % al 0 %.
  // Rutas anidadas (p. ej. /loyalty/<id>) heredan el permiso de su raíz.
  const routeRoot = pathname === "/" ? "/" : `/${pathname.split("/")[1] ?? ""}`;
  const routeAllowed = user
    ? canAccessRoute(user.role, routeRoot, user.effectivePermissions, user.revokedPermissions)
    : true;

  useEffect(() => {
    if (user && !routeAllowed) {
      router.replace(landingRouteForRole(user.role));
    }
  }, [user, routeAllowed, router]);

  useEffect(() => {
    if (availableBranches.length === 0) return;

    const selectedBranchStillAllowed = selectedBranchId
      ? availableBranches.some((branch: Branch) => branch.id === selectedBranchId)
      : false;

    if (!selectedBranchStillAllowed) {
      setSelectedBranch(availableBranches[0].id);
      queryClient.invalidateQueries();
    }
  }, [availableBranches, selectedBranchId, setSelectedBranch, queryClient]);

  // Sin usuario en memoria: o se está restaurando la sesión, o el refresh token
  // caducó de noche. Antes esto era un "Cargando..." eterno y la tablet de la
  // cocina amanecía inservible; ahora se ofrece siempre una salida.
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="animate-pulse text-muted-foreground">Loading your session...</div>
        <p className="text-sm text-muted-foreground max-w-xs">
          If this screen doesn&apos;t load, your session may have expired.
        </p>
        <Button variant="outline" size="sm" onClick={() => router.push("/login")}>
          Sign in again
        </Button>
      </div>
    );
  }

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  const orgName = org?.name || "RestAI";

  const filteredNavGroups = getFilteredNavGroups(
    user.role,
    sunatEnabled,
    user.effectivePermissions,
    user.revokedPermissions,
  );
  const allFilteredItems = filteredNavGroups.flatMap((g) => g.items);

  // Barra inferior del móvil: los 5 destinos que ese rol usa de verdad, no los 5
  // primeros del menú. Con el antiguo slice(0,5) ciego, "Conexiones" —donde el
  // mesero aprueba a cada comensal que escanea— caía fuera y costaba dos toques
  // extra cada vez, todo el turno.
  const MOBILE_PRIORITY: Record<string, string[]> = {
    waiter: ["/tables", "/connections", "/orders", "/pos", "/kitchen"],
    cashier: ["/pos", "/orders", "/payments", "/caja", "/invoices"],
    kitchen: ["/kitchen"],
    branch_manager: ["/", "/tables", "/orders", "/kitchen", "/reports"],
    org_admin: ["/", "/tables", "/orders", "/reports", "/settings"],
  };
  const priority = MOBILE_PRIORITY[user.role ?? ""] ?? [];
  const prioritized = priority
    .map((href) => allFilteredItems.find((i) => i.href === href))
    .filter((i): i is NavGroup["items"][number] => Boolean(i));
  const mobileNavItems = [
    ...prioritized,
    ...allFilteredItems.filter((i) => !prioritized.some((p) => p.href === i.href)),
  ].slice(0, 5);

  return (
    <div className="h-screen flex overflow-hidden">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden md:flex flex-col border-r bg-sidebar transition-all duration-300 relative",
          collapsed ? "w-[68px]" : "w-64"
        )}
      >
        {/* Brand header */}
        <div className="h-14 flex items-center gap-3 px-4 border-b border-sidebar-border">
          <BrandMark logoUrl={org?.logo_url} />
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-sidebar-foreground truncate leading-tight">
                {orgName}
              </p>
              <p className="text-[11px] text-muted-foreground truncate leading-tight">
                Restaurant management
              </p>
            </div>
          )}
        </div>

        {/* Branch selector */}
        {!collapsed && canSwitchBranch && (
          <div className="px-3 py-2 border-b border-sidebar-border">
            <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1 block">
              Active branch
            </label>
            <Select value={selectedBranchId || undefined} onValueChange={handleBranchChange}>
              <SelectTrigger className="h-auto text-xs bg-sidebar-accent/50 text-sidebar-foreground border-sidebar-border py-1.5 focus:ring-sidebar-ring">
                <SelectValue placeholder="Select branch" />
              </SelectTrigger>
              <SelectContent>
                {availableBranches.map((branch: Branch) => (
                  <SelectItem key={branch.id} value={branch.id}>
                    {branch.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Branch name display (single branch or collapsed) */}
        {!collapsed && availableBranches.length === 1 && currentBranch && (
          <div className="px-3 py-2 border-b border-sidebar-border">
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs text-muted-foreground truncate">
                {currentBranch.name}
              </span>
            </div>
          </div>
        )}

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-2 px-2">
          {filteredNavGroups.map((group) => (
            <div key={group.label} className="mb-1">
              {!collapsed && (
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 pt-3 pb-1">
                  {group.label}
                </p>
              )}
              {collapsed && group.label !== "General" && (
                <div className="mx-2 my-2 border-t border-sidebar-border" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const hasChildren = Boolean(item.children?.length);
                  const active = hasChildren
                    ? pathname === item.href || pathname.startsWith(`${item.href}/`)
                    : isActive(pathname, item.href);

                  if (hasChildren && !collapsed) {
                    const isOpen = financeOpen || active;
                    return (
                      <div key={item.href} className="space-y-0.5">
                        <button
                          type="button"
                          onClick={() => setFinanceOpen((o) => !o)}
                          className={cn(
                            "w-full flex items-center justify-between gap-2 rounded-md px-3 py-2 text-[13px] transition-colors relative",
                            active
                              ? "bg-sidebar-accent/70 text-sidebar-accent-foreground font-medium"
                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </span>
                          <ChevronDown
                            className={cn("h-3.5 w-3.5 transition-transform duration-150", isOpen && "rotate-180")}
                          />
                        </button>
                        {isOpen && (
                          <div className="ml-4 pl-3 border-l border-sidebar-border/80 space-y-0.5 py-0.5">
                            {item.children!.map((child) => {
                              const childActive = pathname === child.href;
                              return (
                                <Link
                                  key={child.href}
                                  href={child.href}
                                  className={cn(
                                    "block rounded-md px-2.5 py-1.5 text-[12px] transition-colors",
                                    childActive
                                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                                      : "text-sidebar-foreground/65 hover:bg-sidebar-accent/40 hover:text-sidebar-foreground"
                                  )}
                                >
                                  {child.label}
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-md text-[13px] transition-colors relative",
                        collapsed
                          ? "justify-center px-0 py-2.5 mx-auto w-10"
                          : "px-3 py-2",
                        active
                          ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                      )}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 bg-sidebar-primary rounded-r-full" />
                      )}
                      <item.icon className={cn("shrink-0", collapsed ? "h-5 w-5" : "h-4 w-4")} />
                      {!collapsed && <span>{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="absolute -right-3 top-20 z-10 flex h-6 w-6 items-center justify-center rounded-full border bg-background shadow-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronLeft
            className={cn(
              "h-3 w-3 transition-transform",
              collapsed && "rotate-180"
            )}
          />
        </button>

        {/* User footer */}
        <div className="border-t border-sidebar-border p-2">
          {!collapsed ? (
            <div className="flex items-center gap-3 rounded-md px-2 py-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-sidebar-accent-foreground text-xs font-medium uppercase">
                {user.name?.charAt(0) || "?"}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-sidebar-foreground truncate leading-tight">
                  {user.name}
                </p>
                <p className="text-[11px] text-muted-foreground truncate leading-tight">
                  {roleLabel(user.role)}
                </p>
              </div>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 py-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sidebar-accent text-sidebar-accent-foreground text-xs font-medium uppercase">
                {user.name?.charAt(0) || "?"}
              </div>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex items-center justify-between h-14 px-4">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                onClick={() => setMobileOpen(!mobileOpen)}
              >
                {mobileOpen ? (
                  <X className="h-5 w-5" />
                ) : (
                  <Menu className="h-5 w-5" />
                )}
              </Button>
              <span className="font-semibold md:hidden">{orgName}</span>
            </div>

            <div className="flex items-center gap-3">
              {/* Mobile branch selector */}
              {canSwitchBranch && (
                <div className="md:hidden">
                  <Select value={selectedBranchId || undefined} onValueChange={handleBranchChange}>
                    <SelectTrigger className="h-auto text-xs py-1.5 w-auto min-w-[8rem]">
                      <SelectValue placeholder="Branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableBranches.map((branch: Branch) => (
                        <SelectItem key={branch.id} value={branch.id}>
                          {branch.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {/* Current branch badge on desktop */}
              {currentBranch && (
                <div className="hidden md:flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>{currentBranch.name}</span>
                </div>
              )}
              <NotificationBell />
              <div className="hidden md:flex items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {user.name}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Mobile sidebar overlay */}
        {mobileOpen && (
          <div className="md:hidden fixed inset-0 z-50">
            <div
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-72 bg-sidebar border-r shadow-xl flex flex-col">
              {/* Mobile header */}
              <div className="h-14 flex items-center justify-between px-4 border-b border-sidebar-border">
                <div className="flex items-center gap-3">
                  <BrandMark logoUrl={org?.logo_url} />
                  <span className="font-semibold text-sm text-sidebar-foreground">
                    {orgName}
                  </span>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Mobile branch selector */}
              {canSwitchBranch && (
                <div className="px-3 py-2 border-b border-sidebar-border">
                  <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1 block">
                    Active branch
                  </label>
                  <Select value={selectedBranchId || undefined} onValueChange={handleBranchChange}>
                    <SelectTrigger className="h-auto text-xs bg-sidebar-accent/50 text-sidebar-foreground border-sidebar-border py-1.5 focus:ring-sidebar-ring">
                      <SelectValue placeholder="Select branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableBranches.map((branch: Branch) => (
                        <SelectItem key={branch.id} value={branch.id}>
                          {branch.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {currentBranch && availableBranches.length <= 1 && (
                <div className="px-3 py-2 border-b border-sidebar-border">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="text-xs text-muted-foreground truncate">
                      {currentBranch.name}
                    </span>
                  </div>
                </div>
              )}

              {/* Mobile nav */}
              <nav className="flex-1 overflow-y-auto py-2 px-2">
                {filteredNavGroups.map((group) => (
                  <div key={group.label} className="mb-1">
                    <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-3 pt-3 pb-1">
                      {group.label}
                    </p>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const active = isActive(pathname, item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setMobileOpen(false)}
                            className={cn(
                              "flex items-center gap-3 px-3 py-2 rounded-md text-[13px] transition-colors relative",
                              active
                                ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                                : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                            )}
                          >
                            {active && (
                              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 bg-sidebar-primary rounded-r-full" />
                            )}
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>

              {/* Mobile user footer */}
              <div className="border-t border-sidebar-border p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-sidebar-accent-foreground text-xs font-medium uppercase">
                    {user.name?.charAt(0) || "?"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-medium text-sidebar-foreground truncate">
                      {user.name}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {user.email}
                    </p>
                  </div>
                  <button
                    onClick={handleLogout}
                    className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <OfflineSyncBanner />
        {/* Page content */}
        <main key={branchCurrency} className="flex-1 overflow-y-auto p-4 md:p-6 pb-20 md:pb-6">
          {routeAllowed ? (
            children
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
              <ShieldAlert className="h-10 w-10 text-muted-foreground" />
              <h2 className="text-lg font-semibold">This section is not available for your role</h2>
              <p className="text-sm text-muted-foreground max-w-sm">
                Your {roleLabel(user.role).toLowerCase()} account does not have access to this page.
                Redirecting you back to your workspace.
              </p>
            </div>
          )}
        </main>

        {/* Mobile bottom nav */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-background border-t z-40">
          <div className="flex items-center justify-around h-16">
            {mobileNavItems.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center gap-1 px-3 py-2 text-xs transition-colors",
                    active
                      ? "text-primary font-medium"
                      : "text-muted-foreground"
                  )}
                >
                  <item.icon className="h-5 w-5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
      <WhatsAppHandoffNotifier />
    </div>
  );
}
