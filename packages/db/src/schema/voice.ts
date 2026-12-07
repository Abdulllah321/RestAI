import {
  pgTable, uuid, varchar, text, boolean, integer, timestamp,
} from "drizzle-orm/pg-core";
import { organizations } from "./tenants";

/**
 * Configuración del agente de voz, POR ORGANIZACIÓN.
 *
 * Cada local decide si quiere mesero por voz y con SU propia clave de
 * proveedor: así el consumo de Gemini/OpenAI lo paga quien lo usa, y un
 * restaurante que no quiere voz simplemente no tiene fila (o enabled=false).
 *
 * La clave viaja cifrada en reposo (AES-256-GCM con SUNAT_ENCRYPTION_KEY),
 * igual que las credenciales SOL: jamás se devuelve al cliente, ni siquiera
 * enmascarada — solo la presencia (`tiene_api_key`).
 */
export const voiceAgentConfig = pgTable("voice_agent_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: "cascade" }),
  /** 'gemini' | 'openai'. Solo tiene sentido con enabled=true. */
  provider: varchar("provider", { length: 20 }),
  api_key_enc: text("api_key_enc"),
  model: varchar("model", { length: 80 }),
  voice: varchar("voice", { length: 80 }),
  max_minutes_per_session: integer("max_minutes_per_session"),
  enabled: boolean("enabled").default(false).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
