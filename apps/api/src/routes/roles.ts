import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { PERMISSION_CATALOG, PERMISSIONS, resolveEffectivePermissions, ROLES } from "@restai/config";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";

const rolesRoute = new Hono<AppEnv>();

rolesRoute.use("*", authMiddleware);
rolesRoute.use("*", tenantMiddleware);

// GET /api/roles/catalog — Full grouped permission matrix & built-in roles
rolesRoute.get("/catalog", requirePermission("staff:read"), async (c) => {
  return c.json({
    success: true,
    data: {
      catalog: PERMISSION_CATALOG,
      builtInRoles: Object.entries(ROLES).map(([key, meta]) => ({
        key,
        label: meta.label,
        level: meta.level,
        permissions: [...(PERMISSIONS[key as keyof typeof PERMISSIONS] || [])],
      })),
    },
  });
});

// GET /api/roles — List custom roles for the organization
rolesRoute.get("/", requirePermission("staff:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const roles = await db
    .select()
    .from(schema.customRoles)
    .where(eq(schema.customRoles.organization_id, organizationId))
    .orderBy(asc(schema.customRoles.name));

  const counts = await db
    .select({
      customRoleId: schema.users.custom_role_id,
      count: sql<number>`count(*)::int`,
    })
    .from(schema.users)
    .where(eq(schema.users.organization_id, organizationId))
    .groupBy(schema.users.custom_role_id);

  const countMap = new Map(counts.filter((r) => r.customRoleId).map((r) => [r.customRoleId!, r.count]));

  return c.json({
    success: true,
    data: roles.map((r) => ({
      ...r,
      user_count: countMap.get(r.id) || 0,
    })),
  });
});

const roleInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  permissions: z.array(z.string().trim().min(2).max(80)).max(200),
});

rolesRoute.post(
  "/",
  requirePermission("staff:update"),
  zValidator("json", roleInputSchema),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const body = c.req.valid("json");
    try {
      const [created] = await db
        .insert(schema.customRoles)
        .values({
          organization_id: organizationId,
          name: body.name,
          description: body.description ?? null,
          permissions: [...new Set(body.permissions)],
        })
        .returning();
      return c.json({ success: true, data: created }, 201);
    } catch (err: any) {
      if (String(err?.message || "").includes("custom_roles_org_name_uidx")) {
        return c.json({ success: false, error: { code: "DUPLICATE", message: "A role with this name already exists" } }, 409);
      }
      throw err;
    }
  },
);

rolesRoute.patch(
  "/:id",
  requirePermission("staff:update"),
  zValidator("json", roleInputSchema.partial()),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const id = c.req.param("id");
    const body = c.req.valid("json");

    const [updated] = await db
      .update(schema.customRoles)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.permissions !== undefined ? { permissions: [...new Set(body.permissions)] } : {}),
        updated_at: new Date(),
      })
      .where(and(eq(schema.customRoles.id, id), eq(schema.customRoles.organization_id, organizationId)))
      .returning();

    if (!updated) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Role not found" } }, 404);
    return c.json({ success: true, data: updated });
  },
);

rolesRoute.delete("/:id", requirePermission("staff:update"), async (c) => {
  const { organizationId } = c.get("tenant");
  const id = c.req.param("id");

  const [deleted] = await db
    .delete(schema.customRoles)
    .where(and(eq(schema.customRoles.id, id), eq(schema.customRoles.organization_id, organizationId)))
    .returning();

  if (!deleted) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Role not found" } }, 404);
  return c.json({ success: true, data: { id: deleted.id } });
});

// GET /api/roles/users — List all org staff with assigned custom role & effective permissions
rolesRoute.get("/users", requirePermission("staff:read"), async (c) => {
  const { organizationId } = c.get("tenant");
  const rows = await db
    .select({
      id: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      role: schema.users.role,
      is_active: schema.users.is_active,
      custom_role_id: schema.users.custom_role_id,
      permission_overrides: schema.users.permission_overrides,
      custom_role_name: schema.customRoles.name,
      custom_role_permissions: schema.customRoles.permissions,
    })
    .from(schema.users)
    .leftJoin(schema.customRoles, eq(schema.users.custom_role_id, schema.customRoles.id))
    .where(eq(schema.users.organization_id, organizationId))
    .orderBy(asc(schema.users.name));

  return c.json({
    success: true,
    data: rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      is_active: u.is_active,
      custom_role_id: u.custom_role_id,
      custom_role_name: u.custom_role_name,
      permission_overrides: u.permission_overrides || { grant: [], revoke: [] },
      effective_permissions: resolveEffectivePermissions(
        u.role,
        u.custom_role_permissions ?? null,
        u.permission_overrides,
      ),
    })),
  });
});

// PATCH /api/roles/users/:userId — Assign built-in role, custom role, and/or grant/revoke overrides
rolesRoute.patch(
  "/users/:userId",
  requirePermission("staff:update"),
  zValidator(
    "json",
    z.object({
      role: z
        .enum([
          "org_admin",
          "branch_manager",
          "cashier",
          "waiter",
          "kitchen",
          "accountant",
          "event_coordinator",
          "rider_dispatcher",
          "whatsapp_agent",
        ])
        .optional(),
      customRoleId: z.string().uuid().nullable().optional(),
      permissionOverrides: z
        .object({
          grant: z.array(z.string()).default([]),
          revoke: z.array(z.string()).default([]),
        })
        .optional(),
    }),
  ),
  async (c) => {
    const { organizationId } = c.get("tenant");
    const userId = c.req.param("userId");
    const body = c.req.valid("json");

    const [updated] = await db
      .update(schema.users)
      .set({
        ...(body.role !== undefined ? { role: body.role } : {}),
        ...(body.customRoleId !== undefined ? { custom_role_id: body.customRoleId } : {}),
        ...(body.permissionOverrides !== undefined
          ? {
              permission_overrides: {
                grant: [...new Set(body.permissionOverrides.grant)],
                revoke: [...new Set(body.permissionOverrides.revoke)],
              },
            }
          : {}),
      })
      .where(and(eq(schema.users.id, userId), eq(schema.users.organization_id, organizationId)))
      .returning();

    if (!updated) return c.json({ success: false, error: { code: "NOT_FOUND", message: "User not found" } }, 404);
    return c.json({ success: true, data: updated });
  },
);

export { rolesRoute };
