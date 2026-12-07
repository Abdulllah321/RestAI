import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";
import { organizations, branches } from "./tenants";
import { users } from "./auth";
import { menuItems } from "./menu";
import { orders } from "./orders";

export const cateringPackages = pgTable("catering_packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  service_style: varchar("service_style", { length: 60 }).default("full_theka").notNull(),
  description: text("description"),
  price_per_guest_cents: integer("price_per_guest_cents").default(0).notNull(),
  min_guests: integer("min_guests").default(50).notNull(),
  setup_fee_cents: integer("setup_fee_cents").default(0).notNull(),
  service_charge_cents: integer("service_charge_cents").default(0).notNull(),
  items: jsonb("items")
    .$type<
      Array<{
        menuItemId?: string | null;
        name: string;
        categoryLabel: string;
        unitLabel: string;
        quantity: number;
        unitPriceCents: number;
      }>
    >()
    .default([])
    .notNull(),
  is_active: boolean("is_active").default(true).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cateringVendors = pgTable("catering_vendors", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  specialty: varchar("specialty", { length: 60 }).default("full_catering").notNull(),
  contact_name: varchar("contact_name", { length: 255 }),
  phone: varchar("phone", { length: 40 }),
  email: varchar("email", { length: 255 }),
  default_rate_cents: integer("default_rate_cents").default(0).notNull(),
  rate_type: varchar("rate_type", { length: 30 }).default("per_event").notNull(),
  notes: text("notes"),
  is_active: boolean("is_active").default(true).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cateringVenues = pgTable("catering_venues", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  address: text("address"),
  max_capacity: integer("max_capacity").default(300).notNull(),
  contact_name: varchar("contact_name", { length: 255 }),
  contact_phone: varchar("contact_phone", { length: 40 }),
  outdoor_grill_allowed: boolean("outdoor_grill_allowed").default(true).notNull(),
  notes: text("notes"),
  is_active: boolean("is_active").default(true).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  event_number: varchar("event_number", { length: 50 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  event_type: varchar("event_type", { length: 60 }).default("wedding").notNull(),
  status: varchar("status", { length: 40 }).default("inquiry").notNull(),
  event_date: timestamp("event_date", { withTimezone: true }).notNull(),
  end_date: timestamp("end_date", { withTimezone: true }),
  guest_count: integer("guest_count").default(50).notNull(),
  venue_name: varchar("venue_name", { length: 255 }),
  venue_address: text("venue_address"),
  service_style: varchar("service_style", { length: 60 }).default("full_theka").notNull(),
  host_name: varchar("host_name", { length: 255 }).notNull(),
  host_phone: varchar("host_phone", { length: 40 }),
  host_email: varchar("host_email", { length: 255 }),
  package_name: varchar("package_name", { length: 255 }),
  package_id: uuid("package_id").references(() => cateringPackages.id, { onDelete: "set null" }),
  venue_id: uuid("venue_id").references(() => cateringVenues.id, { onDelete: "set null" }),
  price_per_guest_cents: integer("price_per_guest_cents").default(0).notNull(),
  setup_fee_cents: integer("setup_fee_cents").default(0).notNull(),
  service_charge_cents: integer("service_charge_cents").default(0).notNull(),
  discount_cents: integer("discount_cents").default(0).notNull(),
  tax_cents: integer("tax_cents").default(0).notNull(),
  total_cents: integer("total_cents").default(0).notNull(),
  deposit_due_cents: integer("deposit_due_cents").default(0).notNull(),
  paid_cents: integer("paid_cents").default(0).notNull(),
  staff_assigned: jsonb("staff_assigned")
    .$type<Array<{ name: string; role: string; phone?: string }>>()
    .default([])
    .notNull(),
  equipment_checklist: jsonb("equipment_checklist")
    .$type<Array<{ label: string; done: boolean }>>()
    .default([])
    .notNull(),
  dietary_notes: text("dietary_notes"),
  notes: text("notes"),
  linked_order_id: uuid("linked_order_id").references(() => orders.id, {
    onDelete: "set null",
  }),
  created_by: uuid("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const eventMenuItems = pgTable("event_menu_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  event_id: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  menu_item_id: uuid("menu_item_id").references(() => menuItems.id, {
    onDelete: "set null",
  }),
  name: varchar("name", { length: 255 }).notNull(),
  category_label: varchar("category_label", { length: 100 }).default("Main Course").notNull(),
  unit_label: varchar("unit_label", { length: 50 }).default("tray").notNull(),
  quantity: integer("quantity").default(1).notNull(),
  unit_price_cents: integer("unit_price_cents").default(0).notNull(),
  total_cents: integer("total_cents").default(0).notNull(),
  prep_notes: text("prep_notes"),
});

export const eventPayments = pgTable("event_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  event_id: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  amount_cents: integer("amount_cents").notNull(),
  method: varchar("method", { length: 40 }).default("card").notNull(),
  milestone: varchar("milestone", { length: 40 }).default("deposit").notNull(),
  reference: varchar("reference", { length: 255 }),
  notes: text("notes"),
  paid_at: timestamp("paid_at", { withTimezone: true }).defaultNow().notNull(),
  recorded_by: uuid("recorded_by").references(() => users.id, {
    onDelete: "set null",
  }),
});
