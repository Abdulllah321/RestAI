import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  numeric,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { organizations, branches } from "./tenants";
import { users } from "./auth";
import { inventoryItems } from "./inventory";

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 180 }).notNull(),
    contact_name: varchar("contact_name", { length: 140 }),
    phone: varchar("phone", { length: 40 }),
    email: varchar("email", { length: 160 }),
    address: text("address"),
    tax_id: varchar("tax_id", { length: 64 }),
    category: varchar("category", { length: 64 }).default("General").notNull(),
    payment_terms: varchar("payment_terms", { length: 40 }).default("Cash").notNull(),
    opening_balance_cents: integer("opening_balance_cents").default(0).notNull(),
    is_active: boolean("is_active").default(true).notNull(),
    notes: text("notes"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_suppliers_branch").on(t.branch_id)],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    po_number: varchar("po_number", { length: 40 }).notNull(),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    status: varchar("status", { length: 24 }).default("draft").notNull(), // draft | ordered | received | cancelled
    order_date: timestamp("order_date", { withTimezone: true }).defaultNow().notNull(),
    expected_date: timestamp("expected_date", { withTimezone: true }),
    received_at: timestamp("received_at", { withTimezone: true }),
    subtotal_cents: integer("subtotal_cents").default(0).notNull(),
    tax_cents: integer("tax_cents").default(0).notNull(),
    total_cents: integer("total_cents").default(0).notNull(),
    paid_cents: integer("paid_cents").default(0).notNull(),
    payment_status: varchar("payment_status", { length: 24 }).default("unpaid").notNull(), // unpaid | partial | paid
    voucher_id: uuid("voucher_id"),
    voucher_number: varchar("voucher_number", { length: 40 }),
    notes: text("notes"),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_po_branch_status").on(t.branch_id, t.status),
    index("idx_po_supplier").on(t.supplier_id),
  ],
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    po_id: uuid("po_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    inventory_item_id: uuid("inventory_item_id").references(() => inventoryItems.id, {
      onDelete: "set null",
    }),
    item_name: varchar("item_name", { length: 255 }).notNull(),
    unit: varchar("unit", { length: 50 }).default("kg").notNull(),
    quantity_ordered: numeric("quantity_ordered", { precision: 10, scale: 3 }).notNull(),
    quantity_received: numeric("quantity_received", { precision: 10, scale: 3 }).default("0").notNull(),
    unit_cost_cents: integer("unit_cost_cents").default(0).notNull(),
    line_total_cents: integer("line_total_cents").default(0).notNull(),
  },
  (t) => [index("idx_po_items_po").on(t.po_id)],
);

export const supplierPayments = pgTable(
  "supplier_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    po_id: uuid("po_id").references(() => purchaseOrders.id, { onDelete: "set null" }),
    amount_cents: integer("amount_cents").notNull(),
    method: varchar("method", { length: 32 }).default("cash").notNull(), // cash | bank | transfer | cheque | other
    reference: varchar("reference", { length: 120 }),
    notes: text("notes"),
    voucher_id: uuid("voucher_id"),
    voucher_number: varchar("voucher_number", { length: 40 }),
    paid_by: uuid("paid_by").references(() => users.id, { onDelete: "set null" }),
    paid_at: timestamp("paid_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_supplier_payments_branch").on(t.branch_id),
    index("idx_supplier_payments_supplier").on(t.supplier_id),
  ],
);
