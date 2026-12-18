import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { db, schema } from "@restai/db";
import { eq } from "drizzle-orm";
import {
  updateOrgSettingsSchema,
  updateBranchSettingsSchema,
  updateVoiceAgentConfigSchema,
} from "@restai/validators";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { auditFromContext } from "../lib/audit.js";
import { encryptSecret, decryptSecret, isEncryptionAvailable } from "../lib/crypto.js";
import { buildDailyDigest, sendDailyDigestNow } from "../services/owner-alerts.service.js";

const settings = new Hono<AppEnv>();
settings.use("*", authMiddleware, tenantMiddleware);

/**
 * Fusiona ajustes jsonb preservando lo que no venga en el cuerpo.
 *
 * REEMPLAZAR el objeto entero (lo que hacía antes `/org`) borra en silencio
 * claves que escriben otros módulos: la configuración de referidos, las series
 * de SUNAT, los interruptores de sede. El usuario guarda "el nombre del local" y
 * se lleva por delante la configuración fiscal sin enterarse.
 */
function mergeSettings(
  current: unknown,
  incoming: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const base = (current as Record<string, unknown>) ?? {};
  if (!incoming) return base;
  return { ...base, ...incoming };
}

// GET /org
//
// `settings:read` explícito: la configuración incluye datos fiscales y ajustes
// del negocio. Antes bastaba con estar autenticado, así que cualquier rol —
// incluido cocina— podía leerla entera.
settings.get("/org", requirePermission("settings:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const [org] = await db.select().from(schema.organizations)
    .where(eq(schema.organizations.id, tenant.organizationId));
  if (!org) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Organización no encontrada" } }, 404);
  }
  return c.json({ success: true, data: org });
});

// PATCH /org
settings.patch("/org", requirePermission("org:update"), zValidator("json", updateOrgSettingsSchema), async (c) => {
  const tenant = c.get("tenant") as any;
  const body = c.req.valid("json");

  const [before] = await db
    .select({
      name: schema.organizations.name,
      logo_url: schema.organizations.logo_url,
      ruc: schema.organizations.ruc,
      legal_name: schema.organizations.legal_name,
      settings: schema.organizations.settings,
    })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, tenant.organizationId))
    .limit(1);

  if (!before) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Organización no encontrada" } }, 404);
  }

  const updateData: any = { updated_at: new Date() };
  if (body.name !== undefined) updateData.name = body.name;
  if (body.logoUrl !== undefined) updateData.logo_url = body.logoUrl;
  if (body.ruc !== undefined) updateData.ruc = body.ruc;
  if (body.legalName !== undefined) updateData.legal_name = body.legalName;
  if (body.settings !== undefined) {
    updateData.settings = mergeSettings(before.settings, body.settings);
  }

  const [updated] = await db.update(schema.organizations)
    .set(updateData)
    .where(eq(schema.organizations.id, tenant.organizationId))
    .returning();

  await auditFromContext(c, {
    action: "settings.update",
    entityType: "organization",
    entityId: tenant.organizationId,
    summary: "Actualización de datos de la organización",
    before,
    after: {
      name: updated.name,
      logo_url: updated.logo_url,
      ruc: updated.ruc,
      legal_name: updated.legal_name,
      settings: updated.settings,
    },
  });

  return c.json({ success: true, data: updated });
});

// GET /branch
settings.get("/branch", requirePermission("settings:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  if (!tenant.branchId) {
    return c.json({ success: false, error: { code: "BAD_REQUEST", message: "Branch ID requerido" } }, 400);
  }
  const [branch] = await db.select().from(schema.branches)
    .where(eq(schema.branches.id, tenant.branchId));
  if (!branch) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Sede no encontrada" } }, 404);
  }
  return c.json({ success: true, data: branch });
});

// PATCH /branch
settings.patch("/branch", requirePermission("branch:update"), zValidator("json", updateBranchSettingsSchema), async (c) => {
  const tenant = c.get("tenant") as any;
  if (!tenant.branchId) {
    return c.json({ success: false, error: { code: "BAD_REQUEST", message: "Branch ID requerido" } }, 400);
  }
  const body = c.req.valid("json");

  const [before] = await db
    .select({
      name: schema.branches.name,
      address: schema.branches.address,
      phone: schema.branches.phone,
      tax_rate: schema.branches.tax_rate,
      timezone: schema.branches.timezone,
      currency: schema.branches.currency,
      menu_mode: schema.branches.menu_mode,
      settings: schema.branches.settings,
    })
    .from(schema.branches)
    .where(eq(schema.branches.id, tenant.branchId))
    .limit(1);

  if (!before) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Sede no encontrada" } }, 404);
  }

  const updateData: any = { updated_at: new Date() };
  if (body.name !== undefined) updateData.name = body.name;
  if (body.address !== undefined) updateData.address = body.address;
  if (body.phone !== undefined) updateData.phone = body.phone;
  if (body.taxRate !== undefined) updateData.tax_rate = body.taxRate;
  if (body.timezone !== undefined) updateData.timezone = body.timezone;
  if (body.currency !== undefined) updateData.currency = body.currency;
  // Columna propia, no clave del jsonb: se escribe directa y no pasa por la
  // fusión superficial de `settings`, que puede perder claves.
  if (body.menuMode !== undefined) updateData.menu_mode = body.menuMode;

  // Un solo camino de escritura para los ajustes: primero se fusiona lo libre,
  // después se aplican los interruptores con nombre. Antes eran dos ramas y la
  // primera (`settings` a pelo) machacaba las claves de otros módulos, incluidas
  // las series de SUNAT que viven aquí.
  const hasToggles =
    body.inventoryEnabled !== undefined || body.waiterTableAssignmentEnabled !== undefined;

  if (body.settings !== undefined || hasToggles) {
    const merged = mergeSettings(before.settings, body.settings);
    if (body.inventoryEnabled !== undefined) merged.inventory_enabled = body.inventoryEnabled;
    if (body.waiterTableAssignmentEnabled !== undefined) {
      merged.waiter_table_assignment_enabled = body.waiterTableAssignmentEnabled;
    }
    updateData.settings = merged;
  }

  const [updated] = await db.update(schema.branches)
    .set(updateData)
    .where(eq(schema.branches.id, tenant.branchId))
    .returning();

  await auditFromContext(c, {
    action: "settings.update",
    entityType: "branch",
    entityId: tenant.branchId,
    // El IGV es el dato más sensible de esta pantalla: se destaca en el resumen
    // para que salte a la vista en la traza.
    summary:
      body.taxRate !== undefined && body.taxRate !== before.tax_rate
        ? `Cambio de IGV: ${(before.tax_rate / 100).toFixed(2)}% → ${(body.taxRate / 100).toFixed(2)}%`
        : body.menuMode !== undefined && body.menuMode !== before.menu_mode
          ? body.menuMode === "static"
            ? "La carta pasa a solo lectura: el QR deja de admitir pedidos"
            : "La carta vuelve a admitir pedidos desde la mesa"
          : "Actualización de la configuración de la sede",
    before,
    after: {
      name: updated.name,
      address: updated.address,
      phone: updated.phone,
      tax_rate: updated.tax_rate,
      timezone: updated.timezone,
      currency: updated.currency,
      menu_mode: updated.menu_mode,
      settings: updated.settings,
    },
  });

  return c.json({ success: true, data: updated });
});

// ── Owner Daily WhatsApp Closing Digest ──────────────────────────────────────

settings.get("/owner-digest/preview", requirePermission("settings:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  if (!tenant.branchId) {
    return c.json({ success: false, error: { code: "BAD_REQUEST", message: "Branch ID required" } }, 400);
  }
  const digest = await buildDailyDigest({
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    dateStr: c.req.query("date") || undefined,
  });
  if (!digest) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Branch not found" } }, 404);
  }
  return c.json({ success: true, data: digest });
});

settings.post("/owner-digest/send", requirePermission("branch:update"), async (c) => {
  const tenant = c.get("tenant") as any;
  if (!tenant.branchId) {
    return c.json({ success: false, error: { code: "BAD_REQUEST", message: "Branch ID required" } }, 400);
  }
  const body = await c.req.json().catch(() => ({}));
  const res = await sendDailyDigestNow({
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    phoneOverride: typeof body?.phone === "string" ? body.phone : undefined,
  });
  if (!res.sent) {
    return c.json({ success: false, error: { code: "SEND_FAILED", message: res.error || "Could not send digest" } }, 400);
  }
  return c.json({ success: true, data: { phone: res.phone, date: res.digest?.date } });
});

// ── Agente de voz (por organización) ─────────────────────────────────────────

/**
 * Vista de la config de voz SIN secretos. `tieneApiKey` solo dice si hay clave
 * guardada: la clave jamás vuelve, ni enmascarada.
 */
settings.get("/voice-agent", requirePermission("settings:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const [config] = await db
    .select()
    .from(schema.voiceAgentConfig)
    .where(eq(schema.voiceAgentConfig.organization_id, tenant.organizationId))
    .limit(1);

  return c.json({
    success: true,
    data: {
      enabled: config?.enabled ?? false,
      provider: config?.provider ?? null,
      model: config?.model ?? null,
      voice: config?.voice ?? null,
      maxMinutesPerSession: config?.max_minutes_per_session ?? null,
      tieneApiKey: Boolean(config?.api_key_enc),
    },
  });
});

settings.put(
  "/voice-agent",
  requirePermission("settings:*"),
  zValidator("json", updateVoiceAgentConfigSchema),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const body = c.req.valid("json");

    // Sin cifrado disponible no se aceptan claves nuevas: guardarlas en claro
    // sería peor que rechazar el guardado.
    if (body.apiKey && !isEncryptionAvailable()) {
      return c.json(
        {
          success: false,
          error: {
            code: "ENCRYPTION_UNAVAILABLE",
            message: "El servidor no tiene clave de cifrado configurada",
          },
        },
        400,
      );
    }

    const [before] = await db
      .select()
      .from(schema.voiceAgentConfig)
      .where(eq(schema.voiceAgentConfig.organization_id, tenant.organizationId))
      .limit(1);

    // Encender exige proveedor y clave RESUELTOs: lo nuevo manda, y donde no
    // hay nada nuevo cuenta lo guardado. Un PUT de una línea para re-habilitar
    // con la clave ya cifrada es legítimo; encender a ciegas no.
    if (body.enabled === true) {
      const providerResuelto = body.provider !== undefined ? body.provider : before?.provider;
      const claveResuelta = body.apiKey !== undefined ? body.apiKey : before?.api_key_enc;
      if (!providerResuelto) {
        return c.json(
          {
            success: false,
            error: {
              code: "PROVIDER_REQUIRED",
              message: "Elige un proveedor para encender el agente de voz",
            },
          },
          400,
        );
      }
      if (!claveResuelta) {
        return c.json(
          {
            success: false,
            error: { code: "API_KEY_REQUIRED", message: "Pega tu API key del proveedor" },
          },
          400,
        );
      }
    }

    const values: Record<string, unknown> = {
      organization_id: tenant.organizationId,
      updated_at: new Date(),
    };
    if (body.enabled !== undefined) values.enabled = body.enabled;
    if (body.provider !== undefined) values.provider = body.provider;
    if (body.model !== undefined) values.model = body.model;
    if (body.voice !== undefined) values.voice = body.voice;
    if (body.maxMinutesPerSession !== undefined) {
      values.max_minutes_per_session = body.maxMinutesPerSession;
    }
    // Omitir la clave la conserva; null explícito la borra.
    if (body.apiKey !== undefined) {
      values.api_key_enc = body.apiKey ? encryptSecret(body.apiKey) : null;
    }

    const [saved] = await db
      .insert(schema.voiceAgentConfig)
      .values(values as typeof schema.voiceAgentConfig.$inferInsert)
      .onConflictDoUpdate({
        target: schema.voiceAgentConfig.organization_id,
        set: values,
      })
      .returning();

    await auditFromContext(c, {
      action: "settings.voice_agent",
      entityType: "organization",
      entityId: tenant.organizationId,
      summary:
        body.apiKey !== undefined
          ? "Configuración del agente de voz actualizada (clave incluida)"
          : "Configuración del agente de voz actualizada",
      before: before
        ? { enabled: before.enabled, provider: before.provider, model: before.model }
        : null,
      after: { enabled: saved.enabled, provider: saved.provider, model: saved.model },
    });

    return c.json({
      success: true,
      data: {
        enabled: saved.enabled,
        provider: saved.provider,
        model: saved.model,
        voice: saved.voice,
        maxMinutesPerSession: saved.max_minutes_per_session,
        tieneApiKey: Boolean(saved.api_key_enc),
      },
    });
  },
);

/**
 * Prueba de la clave ANTES de guardarla. Recibe la clave en texto plano y hace
 * una llamada mínima al proveedor elegido; si responde, es válida. Así el
 * administrador no descubre una clave mal pegada con un comensal esperando.
 */
settings.post("/voice-agent/test", requirePermission("settings:*"), async (c) => {
  const body = await c.req.json().catch(() => null);
  const providerId = body?.provider;
  const apiKey = body?.apiKey;

  if (providerId !== "gemini" && providerId !== "openai") {
    return c.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Proveedor inválido" } },
      400,
    );
  }

  const tenant = c.get("tenant") as any;

  // Sin clave en el cuerpo se prueba la GUARDADA: útil para verificar que una
  // clave dejó de funcionar sin volver a pegarla entera.
  let key = typeof apiKey === "string" ? apiKey : null;
  if (!key) {
    const [config] = await db
      .select({ api_key_enc: schema.voiceAgentConfig.api_key_enc })
      .from(schema.voiceAgentConfig)
      .where(eq(schema.voiceAgentConfig.organization_id, tenant.organizationId))
      .limit(1);
    key = decryptSecretOrNull(config?.api_key_enc);
    if (!key) {
      return c.json(
        {
          success: false,
          error: { code: "NO_KEY", message: "No hay clave guardada para probar" },
        },
        400,
      );
    }
  }

  const ok = providerId === "gemini" ? await testGemini(key) : await testOpenAi(key);
  if (!ok) {
    return c.json(
      {
        success: false,
        error: { code: "KEY_REJECTED", message: "La clave fue rechazada por el proveedor" },
      },
      400,
    );
  }
  return c.json({ success: true, data: { ok: true } });
});

function decryptSecretOrNull(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    return decryptSecret(payload);
  } catch {
    return null;
  }
}

/** Listado de modelos: barato, no consume nada y exige clave válida. */
async function testGemini(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
      { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(8000) },
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function testOpenAi(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch("https://api.openai.com/v1/models?limit=1", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export { settings };
