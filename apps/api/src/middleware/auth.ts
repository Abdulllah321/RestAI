import { createMiddleware } from "hono/factory";
import { eq } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { resolveEffectivePermissions } from "@restai/config";
import { verifyAccessToken } from "../lib/jwt.js";
import type { AppEnv } from "../types.js";

export const authMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header("Authorization");
  if (!header || !header.startsWith("Bearer ")) {
    return c.json(
      {
        success: false,
        error: { code: "UNAUTHORIZED", message: "Token no proporcionado" },
      },
      401,
    );
  }

  const token = header.slice(7);
  try {
    const payload: any = await verifyAccessToken(token);
    let effectivePermissions = resolveEffectivePermissions(payload.role);
    let revokedPermissions: string[] = [];

    // Resolve live custom role & per-user overrides so admin changes take effect immediately
    if (payload.sub) {
      try {
        const [u] = await db
          .select({
            role: schema.users.role,
            customRoleId: schema.users.custom_role_id,
            overrides: schema.users.permission_overrides,
            customPerms: schema.customRoles.permissions,
          })
          .from(schema.users)
          .leftJoin(schema.customRoles, eq(schema.users.custom_role_id, schema.customRoles.id))
          .where(eq(schema.users.id, payload.sub))
          .limit(1);

        if (u) {
          payload.role = u.role;
          payload.customRoleId = u.customRoleId;
          payload.permissionOverrides = u.overrides || { grant: [], revoke: [] };
          effectivePermissions = resolveEffectivePermissions(u.role, u.customPerms ?? null, u.overrides);
          revokedPermissions = u.overrides?.revoke || [];
        }
      } catch {
        // Fallback cleanly to JWT role if DB lookup fails in isolated unit tests
      }
    }

    c.set("user", {
      ...payload,
      id: payload.sub || payload.id,
      effectivePermissions,
      revokedPermissions,
    } as any);
    return next();
  } catch {
    return c.json(
      {
        success: false,
        error: { code: "UNAUTHORIZED", message: "Token inválido o expirado" },
      },
      401,
    );
  }
});
