import { createMiddleware } from "hono/factory";
import { hasEffectivePermission, PERMISSIONS } from "@restai/config";
import type { AppEnv } from "../types.js";

export function requirePermission(permission: string) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user") as any;
    if (!user) {
      return c.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "No autenticado" } },
        401,
      );
    }

    const granted: readonly string[] | undefined =
      Array.isArray(user.effectivePermissions)
        ? user.effectivePermissions
        : (PERMISSIONS[user.role as keyof typeof PERMISSIONS] as readonly string[] | undefined);

    if (!granted) {
      return c.json(
        { success: false, error: { code: "FORBIDDEN", message: "Rol no válido" } },
        403,
      );
    }

    if (!hasEffectivePermission(granted, permission, user.revokedPermissions)) {
      return c.json(
        { success: false, error: { code: "FORBIDDEN", message: "Sin permisos" } },
        403,
      );
    }

    return next();
  });
}

// Convenience helpers
export const requireAdmin = () => requirePermission("org:read");
export const requireManager = () => requirePermission("branch:read");
