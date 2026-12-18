import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { organizations, branches } from "./tenants";
import { tables } from "./tables";

export const tableReservations = pgTable(
  "table_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    table_id: uuid("table_id").references(() => tables.id, { onDelete: "set null" }),
    customer_name: varchar("customer_name", { length: 160 }).notNull(),
    customer_phone: varchar("customer_phone", { length: 40 }),
    party_size: integer("party_size").default(2).notNull(),
    reserved_for: timestamp("reserved_for", { withTimezone: true }).defaultNow().notNull(),
    kind: varchar("kind", { length: 16 }).default("reservation").notNull(), // reservation | waitlist
    status: varchar("status", { length: 24 }).default("confirmed").notNull(), // confirmed | waiting | seated | completed | cancelled | no_show
    reminder_sent: boolean("reminder_sent").default(false).notNull(),
    notes: text("notes"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_reservations_branch_date").on(t.branch_id, t.reserved_for),
    index("idx_reservations_status").on(t.branch_id, t.status),
  ],
);
