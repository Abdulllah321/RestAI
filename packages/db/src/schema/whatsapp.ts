import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations, branches } from "./tenants";
import { orders } from "./orders";

export const whatsappSettings = pgTable(
  "whatsapp_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    is_enabled: boolean("is_enabled").default(true).notNull(),
    connection_status: varchar("connection_status", { length: 32 })
      .default("disconnected")
      .notNull(),
    phone_number: varchar("phone_number", { length: 40 }),
    business_name: varchar("business_name", { length: 160 }),
    welcome_message: text("welcome_message")
      .default(
        "Welcome! Choose an option below:\n1. Browse Live Menu & Order\n2. Book Catering & Events\n3. Track My Order\n4. Talk to Staff",
      )
      .notNull(),
    auto_reply_enabled: boolean("auto_reply_enabled").default(true).notNull(),
    auto_feedback_enabled: boolean("auto_feedback_enabled").default(true).notNull(),
    feedback_delay_minutes: integer("feedback_delay_minutes").default(30).notNull(),
    menu_base_url: varchar("menu_base_url", { length: 255 })
      .default("http://localhost:4000")
      .notNull(),
    ai_enabled: boolean("ai_enabled").default(false).notNull(),
    ai_provider: varchar("ai_provider", { length: 32 }).default("groq").notNull(), // groq | gemini | openrouter | ollama
    ai_model: varchar("ai_model", { length: 120 }).default("llama-3.3-70b-versatile").notNull(),
    ai_api_key: text("ai_api_key"),
    ai_system_prompt: text("ai_system_prompt")
      .default(
        "Be warm, concise, and hospitable like a real restaurant host. Match the customer's language (English, Roman Urdu, Urdu, or Spanish). Naturally recommend chef specials or pairings (like Garlic Naan or Mango Lassi) without being pushy. Always confirm items, order type (pickup/delivery), address (if delivery), and customer name before triggering create_order.",
      )
      .notNull(),
    last_connected_at: timestamp("last_connected_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("whatsapp_settings_branch_uidx").on(t.branch_id)],
);

export const whatsappConversations = pgTable(
  "whatsapp_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    phone_number: varchar("phone_number", { length: 40 }).notNull(),
    remote_jid: varchar("remote_jid", { length: 120 }),
    customer_name: varchar("customer_name", { length: 160 }),
    mode: varchar("mode", { length: 16 }).default("ai").notNull(), // ai | human
    needs_human_attention: boolean("needs_human_attention").default(false).notNull(),
    handoff_reason: text("handoff_reason"),
    unread_count: integer("unread_count").default(0).notNull(),
    last_message_preview: text("last_message_preview"),
    last_message_direction: varchar("last_message_direction", { length: 16 }).default("inbound").notNull(),
    last_message_at: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("whatsapp_conversations_branch_phone_uidx").on(t.branch_id, t.phone_number)],
);

export const whatsappMessages = pgTable("whatsapp_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  phone_number: varchar("phone_number", { length: 40 }).notNull(),
  customer_name: varchar("customer_name", { length: 160 }),
  direction: varchar("direction", { length: 16 }).notNull(), // inbound | outbound
  message_type: varchar("message_type", { length: 40 }).default("text").notNull(),
  body: text("body").notNull(),
  order_id: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  status: varchar("status", { length: 24 }).default("sent").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const customerFeedback = pgTable("customer_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  order_id: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  channel: varchar("channel", { length: 24 }).default("dine_in").notNull(), // whatsapp | dine_in | takeout | delivery | qr | pos
  customer_name: varchar("customer_name", { length: 160 }),
  customer_phone: varchar("customer_phone", { length: 40 }),
  rating: integer("rating").notNull(), // 1..5
  food_rating: integer("food_rating"),
  service_rating: integer("service_rating"),
  comment: text("comment"),
  tags: jsonb("tags").$type<string[]>().default([]).notNull(),
  source: varchar("source", { length: 32 }).default("web_link").notNull(), // whatsapp_reply | web_link | staff_entry
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const feedbackRequests = pgTable(
  "feedback_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    order_id: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    customer_phone: varchar("customer_phone", { length: 40 }).notNull(),
    customer_name: varchar("customer_name", { length: 160 }),
    channel: varchar("channel", { length: 24 }).default("whatsapp").notNull(),
    scheduled_for: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    sent_at: timestamp("sent_at", { withTimezone: true }),
    status: varchar("status", { length: 24 }).default("pending").notNull(), // pending | sent | completed | skipped
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("feedback_requests_order_uidx").on(t.order_id)],
);
