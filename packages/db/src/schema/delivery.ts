import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  doublePrecision,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations, branches } from "./tenants";
import { orders } from "./orders";
import { users } from "./auth";

export const riders = pgTable("riders", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 140 }).notNull(),
  phone: varchar("phone", { length: 40 }).notNull(),
  vehicle_type: varchar("vehicle_type", { length: 40 }).default("motorbike").notNull(), // motorbike | car | bicycle | scooter
  vehicle_plate: varchar("vehicle_plate", { length: 40 }),
  status: varchar("status", { length: 24 }).default("available").notNull(), // available | on_delivery | offline
  current_lat: doublePrecision("current_lat"),
  current_lng: doublePrecision("current_lng"),
  location_updated_at: timestamp("location_updated_at", { withTimezone: true }),
  is_active: boolean("is_active").default(true).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const deliveryZones = pgTable("delivery_zones", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 160 }).notNull(),
  keywords: text("keywords").default("").notNull(), // comma-separated areas/blocks e.g. "block 1, block 2, johar"
  fee_cents: integer("fee_cents").default(0).notNull(),
  free_delivery_min_cents: integer("free_delivery_min_cents"), // null = no free delivery threshold
  estimated_extra_min: integer("estimated_extra_min").default(0).notNull(),
  max_distance_km: doublePrecision("max_distance_km"), // optional GPS radius in km from branch
  sort_order: integer("sort_order").default(0).notNull(),
  is_active: boolean("is_active").default(true).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const riderCodSettlements = pgTable("rider_cod_settlements", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branch_id: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  rider_id: uuid("rider_id")
    .notNull()
    .references(() => riders.id, { onDelete: "cascade" }),
  delivery_count: integer("delivery_count").default(0).notNull(),
  total_cod_cents: integer("total_cod_cents").notNull(),
  voucher_id: uuid("voucher_id"),
  voucher_number: varchar("voucher_number", { length: 40 }),
  notes: text("notes"),
  settled_by: uuid("settled_by").references(() => users.id, { onDelete: "set null" }),
  settled_at: timestamp("settled_at", { withTimezone: true }).defaultNow().notNull(),
});

export const deliveries = pgTable(
  "deliveries",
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
    rider_id: uuid("rider_id").references(() => riders.id, { onDelete: "set null" }),
    customer_name: varchar("customer_name", { length: 160 }),
    customer_phone: varchar("customer_phone", { length: 40 }),
    delivery_address: text("delivery_address"),
    delivery_zone_name: varchar("delivery_zone_name", { length: 160 }),
    delivery_fee_cents: integer("delivery_fee_cents").default(0).notNull(),
    is_cod: boolean("is_cod").default(true).notNull(),
    cod_collected_cents: integer("cod_collected_cents").default(0).notNull(),
    settlement_id: uuid("settlement_id").references(() => riderCodSettlements.id, { onDelete: "set null" }),
    status: varchar("status", { length: 24 }).default("assigned").notNull(), // assigned | picked_up | on_the_way | delivered | cancelled
    last_lat: doublePrecision("last_lat"),
    last_lng: doublePrecision("last_lng"),
    assigned_at: timestamp("assigned_at", { withTimezone: true }).defaultNow().notNull(),
    picked_up_at: timestamp("picked_up_at", { withTimezone: true }),
    delivered_at: timestamp("delivered_at", { withTimezone: true }),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("deliveries_order_uidx").on(t.order_id)],
);
