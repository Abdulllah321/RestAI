"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";

interface PermissionItem {
  key: string;
  label: string;
}

interface PermissionGroup {
  module: string;
  permissions: PermissionItem[];
}

interface BuiltInRole {
  key: string;
  label: string;
  level: number;
  permissions: string[];
}

interface CustomRole {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  user_count: number;
}

interface StaffUserRbac {
  id: string;
  name: string;
  email: string;
  role: string;
  is_active: boolean;
  custom_role_id: string | null;
  custom_role_name: string | null;
  permission_overrides: { grant?: string[]; revoke?: string[] };
  effective_permissions: string[];
}

export default function RolesAndPermissionsPage() {
  const [tab, setTab] = useState<"roles" | "users">("roles");
  const [catalog, setCatalog] = useState<PermissionGroup[]>([]);
  const [builtInRoles, setBuiltInRoles] = useState<BuiltInRole[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [users, setUsers] = useState<StaffUserRbac[]>([]);
  const [loading, setLoading] = useState(true);
  const [permSearch, setPermSearch] = useState("");

  // Custom Role Editor state
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [rolePerms, setRolePerms] = useState<Set<string>>(new Set());
  const [savingRole, setSavingRole] = useState(false);

  // User Access Editor state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userBaseRole, setUserBaseRole] = useState("cashier");
  const [userCustomRoleId, setUserCustomRoleId] = useState<string>("");
  const [userGrants, setUserGrants] = useState<Set<string>>(new Set());
  const [userRevokes, setUserRevokes] = useState<Set<string>>(new Set());
  const [savingUser, setSavingUser] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [catRes, rolesRes, usersRes] = await Promise.all([
        apiFetch<{ catalog: PermissionGroup[]; builtInRoles: BuiltInRole[] }>("/api/roles/catalog"),
        apiFetch<CustomRole[]>("/api/roles"),
        apiFetch<StaffUserRbac[]>("/api/roles/users"),
      ]);
      setCatalog(catRes?.catalog || []);
      setBuiltInRoles(catRes?.builtInRoles || []);
      setCustomRoles(rolesRes || []);
      setUsers(usersRes || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load RBAC settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredCatalog = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog
      .map((g) => ({
        ...g,
        permissions: g.permissions.filter((p) => `${p.key} ${p.label} ${g.module}`.toLowerCase().includes(q)),
      }))
      .filter((g) => g.permissions.length > 0);
  }, [catalog, permSearch]);

  const startNewRole = () => {
    setEditingRoleId(null);
    setRoleName("");
    setRoleDesc("");
    setRolePerms(new Set(["branch:read", "settings:read"]));
  };

  const editExistingRole = (r: CustomRole) => {
    setEditingRoleId(r.id);
    setRoleName(r.name);
    setRoleDesc(r.description || "");
    setRolePerms(new Set(r.permissions || []));
  };

  const cloneBuiltIn = (b: BuiltInRole) => {
    setEditingRoleId(null);
    setRoleName(`${b.label} (Custom)`);
    setRoleDesc(`Cloned from built-in ${b.label}`);
    setRolePerms(new Set(b.permissions));
    toast.info(`Loaded permissions from ${b.label} — adjust and save!`);
  };

  const toggleRolePerm = (key: string) => {
    setRolePerms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleModuleAll = (grp: PermissionGroup) => {
    const keys = grp.permissions.map((p) => p.key);
    const allOn = keys.every((k) => rolePerms.has(k));
    setRolePerms((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (allOn) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleName.trim()) {
      toast.error("Enter a role name");
      return;
    }
    setSavingRole(true);
    try {
      const payload = {
        name: roleName.trim(),
        description: roleDesc.trim() || null,
        permissions: [...rolePerms],
      };
      if (editingRoleId) {
        await apiFetch(`/api/roles/${editingRoleId}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast.success(`Updated custom role "${roleName.trim()}"`);
      } else {
        await apiFetch("/api/roles", { method: "POST", body: JSON.stringify(payload) });
        toast.success(`Created custom role "${roleName.trim()}"`);
      }
      startNewRole();
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not save role");
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (r: CustomRole) => {
    if (!confirm(`Delete custom role "${r.name}"? Assigned staff will fall back to their base role.`)) return;
    try {
      await apiFetch(`/api/roles/${r.id}`, { method: "DELETE" });
      toast.success("Custom role deleted");
      if (editingRoleId === r.id) startNewRole();
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not delete role");
    }
  };

  const selectUser = (u: StaffUserRbac) => {
    setSelectedUserId(u.id);
    setUserBaseRole(u.role);
    setUserCustomRoleId(u.custom_role_id || "");
    setUserGrants(new Set(u.permission_overrides?.grant || []));
    setUserRevokes(new Set(u.permission_overrides?.revoke || []));
  };

  const cycleUserOverride = (key: string, target: "default" | "grant" | "revoke") => {
    setUserGrants((prev) => {
      const next = new Set(prev);
      if (target === "grant") next.add(key);
      else next.delete(key);
      return next;
    });
    setUserRevokes((prev) => {
      const next = new Set(prev);
      if (target === "revoke") next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleSaveUser = async () => {
    if (!selectedUserId) return;
    setSavingUser(true);
    try {
      await apiFetch(`/api/roles/users/${selectedUserId}`, {
        method: "PATCH",
        body: JSON.stringify({
          role: userBaseRole,
          customRoleId: userCustomRoleId || null,
          permissionOverrides: {
            grant: [...userGrants],
            revoke: [...userRevokes],
          },
        }),
      });
      toast.success("User access updated immediately!");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Could not update user permissions");
    } finally {
      setSavingUser(false);
    }
  };

  const selectedUser = users.find((u) => u.id === selectedUserId) || null;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-emerald-500" />
            Roles &amp; Granular Permissions (RBAC)
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Create unlimited custom roles or grant/revoke individual permissions per staff member — enforced live on every API route and sidebar screen.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAll}>
          <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {/* Tabs */}
      <div className="inline-flex rounded-lg border bg-muted/40 p-1">
        <button
          onClick={() => setTab("roles")}
          className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition ${
            tab === "roles" ? "bg-background shadow-sm" : "text-muted-foreground"
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          Custom Roles &amp; Matrix ({customRoles.length})
        </button>
        <button
          onClick={() => setTab("users")}
          className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition ${
            tab === "users" ? "bg-background shadow-sm" : "text-muted-foreground"
          }`}
        >
          <UserCog className="h-3.5 w-3.5 text-sky-500" />
          Assign Staff &amp; Overrides ({users.length})
        </button>
      </div>

      {/* ═══════════════════════════ TAB 1: CUSTOM ROLES ═══════════════════════════ */}
      {tab === "roles" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Custom Roles + Cloneable Built-ins */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-sm">Your Custom Roles</h2>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={startNewRole}>
                  <Plus className="h-3 w-3 mr-1" /> New Role
                </Button>
              </div>
              {customRoles.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center border border-dashed rounded-lg">
                  No custom roles yet. Create one on the right or clone a built-in template below.
                </p>
              ) : (
                <div className="space-y-2">
                  {customRoles.map((r) => (
                    <div
                      key={r.id}
                      onClick={() => editExistingRole(r)}
                      className={`rounded-xl border p-3 cursor-pointer flex items-start justify-between gap-2 transition ${
                        editingRoleId === r.id ? "border-emerald-500 bg-emerald-500/10" : "hover:bg-muted/40"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">{r.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {r.permissions.length} permissions · {r.user_count} staff
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteRole(r);
                        }}
                        className="text-muted-foreground hover:text-destructive p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border bg-card p-4 space-y-2.5">
              <h2 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                Clone Built-In Template
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {builtInRoles
                  .filter((b) => b.key !== "super_admin")
                  .map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => cloneBuiltIn(b)}
                      className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-[11px] font-medium hover:border-emerald-500/50"
                    >
                      <Copy className="h-2.5 w-2.5 opacity-60" />
                      {b.label}
                    </button>
                  ))}
              </div>
            </div>
          </div>

          {/* Right: Permission Matrix Editor */}
          <form onSubmit={handleSaveRole} className="lg:col-span-8 rounded-2xl border bg-card p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-base">
                {editingRoleId ? `Edit Role: ${roleName}` : "Create New Custom Role"}
              </h2>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500">
                {rolePerms.size} permissions selected
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Role Name (e.g. Senior Accountant)"
                required
                className="rounded-lg border bg-background px-3 py-2 text-sm"
              />
              <input
                value={roleDesc}
                onChange={(e) => setRoleDesc(e.target.value)}
                placeholder="Short description (optional)"
                className="rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
                placeholder="Filter permissions (e.g. finance, void, events, approve)..."
                className="w-full rounded-lg border bg-background pl-8 pr-3 py-1.5 text-xs"
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {filteredCatalog.map((grp) => {
                const allOn = grp.permissions.every((p) => rolePerms.has(p.key));
                return (
                  <div key={grp.module} className="rounded-xl border bg-background/40 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between border-b pb-1.5">
                      <span className="font-semibold text-xs">{grp.module}</span>
                      <button
                        type="button"
                        onClick={() => toggleModuleAll(grp)}
                        className="text-[11px] font-semibold text-emerald-500 hover:underline"
                      >
                        {allOn ? "Clear" : "Select All"}
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {grp.permissions.map((p) => {
                        const checked = rolePerms.has(p.key);
                        return (
                          <label
                            key={p.key}
                            className="flex items-start gap-2 text-xs cursor-pointer hover:text-foreground text-muted-foreground"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRolePerm(p.key)}
                              className="mt-0.5"
                            />
                            <span className={checked ? "text-foreground font-medium" : ""}>
                              {p.label}{" "}
                              <span className="font-mono text-[10px] opacity-55">({p.key})</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button type="submit" disabled={savingRole} className="bg-emerald-600 hover:bg-emerald-500 text-white">
                <Check className="h-4 w-4 mr-1.5" />
                {savingRole ? "Saving..." : editingRoleId ? "Update Custom Role" : "Create Custom Role"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* ═══════════════════════════ TAB 2: ASSIGN USERS & OVERRIDES ═══════════════════════════ */}
      {tab === "users" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 rounded-2xl border bg-card p-4 space-y-2.5 h-fit">
            <h2 className="font-semibold text-sm">Staff Members</h2>
            <div className="space-y-2">
              {users.map((u) => {
                const overrideCount =
                  (u.permission_overrides?.grant?.length || 0) + (u.permission_overrides?.revoke?.length || 0);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => selectUser(u)}
                    className={`w-full text-left rounded-xl border p-3 transition ${
                      selectedUserId === u.id ? "border-emerald-500 bg-emerald-500/10" : "hover:bg-muted/40"
                    }`}
                  >
                    <div className="font-semibold text-sm truncate">{u.name}</div>
                    <div className="text-[11px] text-muted-foreground truncate">{u.email}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold capitalize">
                        {u.custom_role_name || u.role.replace("_", " ")}
                      </span>
                      {overrideCount > 0 && (
                        <span className="rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-semibold">
                          {overrideCount} override{overrideCount > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-2xl border bg-card p-5 space-y-5">
            {!selectedUser ? (
              <div className="py-16 text-center text-sm text-muted-foreground">
                Select a staff member on the left to assign a role or override individual permissions.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
                  <div>
                    <h2 className="font-bold text-base">{selectedUser.name}</h2>
                    <p className="text-xs text-muted-foreground">{selectedUser.email}</p>
                  </div>
                  <Button
                    onClick={handleSaveUser}
                    disabled={savingUser || selectedUser.role === "super_admin"}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <Check className="h-4 w-4 mr-1.5" />
                    {savingUser ? "Saving..." : "Save User Access"}
                  </Button>
                </div>

                {selectedUser.role === "super_admin" ? (
                  <p className="text-sm text-muted-foreground">
                    Super Admins always retain full wildcard (<code>*</code>) permissions across the organization.
                  </p>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="text-xs text-muted-foreground">Base Built-In Role</label>
                        <select
                          value={userBaseRole}
                          onChange={(e) => setUserBaseRole(e.target.value)}
                          className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm capitalize"
                        >
                          {builtInRoles
                            .filter((b) => b.key !== "super_admin")
                            .map((b) => (
                              <option key={b.key} value={b.key}>
                                {b.label} ({b.key})
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Custom Role (replaces base permissions)</label>
                        <select
                          value={userCustomRoleId}
                          onChange={(e) => setUserCustomRoleId(e.target.value)}
                          className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                        >
                          <option value="">— Use Base Built-In Role —</option>
                          {customRoles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name} ({r.permissions.length} perms)
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Per-User Permission Overrides (Default / Force Allow / Force Block)
                      </h3>
                      <div className="grid gap-3 md:grid-cols-2">
                        {catalog.map((grp) => (
                          <div key={grp.module} className="rounded-xl border bg-background/40 p-3 space-y-2">
                            <div className="font-semibold text-xs border-b pb-1">{grp.module}</div>
                            {grp.permissions.map((p) => {
                              const isGrant = userGrants.has(p.key);
                              const isRevoke = userRevokes.has(p.key);
                              return (
                                <div key={p.key} className="flex items-center justify-between gap-2 text-xs">
                                  <span className="truncate">{p.label}</span>
                                  <div className="inline-flex rounded border bg-background p-0.5 shrink-0 text-[10px]">
                                    <button
                                      type="button"
                                      onClick={() => cycleUserOverride(p.key, "default")}
                                      className={`px-1.5 py-0.5 rounded ${
                                        !isGrant && !isRevoke ? "bg-muted font-bold" : "text-muted-foreground"
                                      }`}
                                    >
                                      Def
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => cycleUserOverride(p.key, "grant")}
                                      className={`px-1.5 py-0.5 rounded ${
                                        isGrant ? "bg-emerald-600 text-white font-bold" : "text-muted-foreground"
                                      }`}
                                    >
                                      +Allow
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => cycleUserOverride(p.key, "revoke")}
                                      className={`px-1.5 py-0.5 rounded ${
                                        isRevoke ? "bg-red-600 text-white font-bold" : "text-muted-foreground"
                                      }`}
                                    >
                                      −Block
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
