import { eq } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { decryptSecret } from "../crypto.js";
import { openaiProvider } from "./openai.js";
import { geminiProvider } from "./gemini.js";
import type { VoiceProvider } from "./types.js";

export * from "./types.js";
export { openaiProvider } from "./openai.js";
export { geminiProvider } from "./gemini.js";

const PROVIDERS: Record<string, VoiceProvider> = {
  openai: openaiProvider,
  gemini: geminiProvider,
};

/**
 * Proveedor activo a nivel DE DESPLIEGUE (variables de entorno).
 *
 * `VOICE_AGENT_PROVIDER` manda; si no está puesto se autodetecta por la clave
 * disponible, con OpenAI primero por ser el que ya estaba en marcha. Se
 * resuelve en CADA llamada, no al importar: en Cloudflare Workers
 * `process.env` se hidrata después de cargar los módulos.
 *
 * Hoy sirve de fallback para desarrollo y demo. En producción multi-tenant la
 * voz se enciende POR ORGANIZACIÓN (ver `activeVoiceProviderFor`).
 */
export function activeVoiceProvider(): VoiceProvider | null {
  const configured = process.env.VOICE_AGENT_PROVIDER?.trim().toLowerCase();
  if (configured) {
    const provider = PROVIDERS[configured];
    // Un nombre mal escrito debe notarse, no caer en silencio a otro proveedor
    // con otro precio y otra voz.
    if (!provider) return null;
    return provider.isConfigured() ? provider : null;
  }

  if (openaiProvider.isConfigured()) return openaiProvider;
  if (geminiProvider.isConfigured()) return geminiProvider;
  return null;
}

/** ¿Está el agente de voz utilizable en este despliegue? */
export function voiceAgentEnabled(): boolean {
  if (process.env.VOICE_AGENT_ENABLED === "false") return false;
  return activeVoiceProvider() !== null;
}

/**
 * Candado maestro del despliegue. Aunque un restaurante tenga su config
 * guardada, con esto apagado nadie habla: es el interruptor de emergencia
 * para un incidente de costes o de proveedor.
 */
function platformSwitchOn(): boolean {
  return process.env.VOICE_AGENT_ENABLED !== "false";
}

/**
 * ¿Se permite caer a la clave de plataforma cuando el org no tiene config?
 *
 * Por defecto sí (desarrollo y demos no deberían tener que configurar nada).
 * Con `VOICE_AGENT_PLATFORM_FALLBACK=false`, sin config propia NO hay voz:
 * modo producción estricto donde cada local paga lo suyo o no tiene la
 * función.
 */
function platformFallbackAllowed(): boolean {
  return process.env.VOICE_AGENT_PLATFORM_FALLBACK !== "false";
}

/**
 * Resolución POR ORGANIZACIÓN.
 *
 * - Fila propia completa (enabled + clave) → adaptador del org con SUS
 *   credenciales, modelo y voz.
 * - Fila propia incompleta o apagada → null SIN fallback: si el local ya tocó
 *   la configuración, su decisión es soberana; caer en silencio a la clave de
 *   plataforma le cobraría a otro lo que él apagó.
 * - Sin fila (nunca configuró) → clave de plataforma si el fallback está
 *   permitido (desarrollo/demo).
 *
 * Ni la clave descifrada ni su origen salen de este módulo: viajan dentro del
 * objeto como `credentials` de la sesión.
 */
export async function activeVoiceProviderFor(
  organizationId: string | undefined,
): Promise<VoiceProvider | null> {
  if (!platformSwitchOn()) return null;

  if (organizationId) {
    const [config] = await db
      .select()
      .from(schema.voiceAgentConfig)
      .where(eq(schema.voiceAgentConfig.organization_id, organizationId))
      .limit(1);

    // El org nunca configuró voz: ahí sí cabe el fallback de despliegue.
    if (!config) {
      return platformFallbackAllowed() ? activeVoiceProvider() : null;
    }

    if (!config.enabled || !config.provider || !config.api_key_enc) return null;

    const provider = PROVIDERS[config.provider];
    if (!provider) return null;

    let apiKey: string;
    try {
      apiKey = decryptSecret(config.api_key_enc);
    } catch {
      // Clave ilegible (p. ej. cambió SUNAT_ENCRYPTION_KEY): mejor sin voz
      // que una sesión que revienta a mitad de pedido.
      return null;
    }

    return {
      ...provider,
      id: provider.id,
      transport: provider.transport,
      model: () => config.model || provider.model(),
      voice: () => config.voice || provider.voice(),
      createSession: (request) =>
        provider.createSession({
          ...request,
          credentials: { apiKey, model: config.model, voice: config.voice },
        }),
    };
  }

  return activeVoiceProvider();
}

/** Variante booleana para las rutas que solo preguntan "¿hay voz?". */
export async function voiceAgentEnabledFor(
  organizationId: string | undefined,
): Promise<boolean> {
  return (await activeVoiceProviderFor(organizationId)) !== null;
}
