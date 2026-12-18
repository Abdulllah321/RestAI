import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations, branches } from "./tenants";
import { users } from "./auth";

/**
 * 100% Database-driven Hierarchical Chart of Accounts (COA).
 * Supports arbitrary depth via parent_id (e.g., Assets -> Bank Accounts -> Bank of America Checking).
 * Only leaf accounts (is_group = false) accept voucher postings; group accounts roll up child balances.
 */
export const financeAccounts = pgTable(
  "finance_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    parent_id: uuid("parent_id"),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    type: varchar("type", { length: 24 }).notNull(), // asset | liability | equity | revenue | expense
    sub_type: varchar("sub_type", { length: 40 }), // cash | bank | card_merchant | receivable | inventory | payable | tax_payable | sales | cogs | operating_expense | catering_revenue
    normal_balance: varchar("normal_balance", { length: 10 }).notNull(), // debit | credit
    is_group: boolean("is_group").default(false).notNull(),
    description: text("description"),
    is_active: boolean("is_active").default(true).notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("finance_accounts_org_code_uidx").on(t.organization_id, t.code)],
);

/**
 * Database-driven mapping of operational channels / payment methods / merchants to COA leaf accounts.
 * Example keys: "payment:cash", "payment:card", "payment:transfer", "payment:yape_plin",
 * "revenue:pos_sales", "revenue:events", "liability:sales_tax", "asset:inventory", "expense:cogs"
 */
export const financeAccountMappings = pgTable(
  "finance_account_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    mapping_key: varchar("mapping_key", { length: 64 }).notNull(),
    label: varchar("label", { length: 140 }).notNull(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "restrict" }),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("finance_mappings_org_key_uidx").on(t.organization_id, t.mapping_key)],
);

/**
 * Accounting Vouchers (JV, PV, RV).
 * STRICT RULE: Only vouchers with status = 'approved' are reflected in the General Ledger,
 * Trial Balance, Cash Book, P&L, and Balance Sheet.
 */
export const financeVouchers = pgTable(
  "finance_vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    voucher_number: varchar("voucher_number", { length: 40 }).notNull(),
    voucher_type: varchar("voucher_type", { length: 8 }).notNull(), // JV | PV | RV
    voucher_date: timestamp("voucher_date", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 24 }).default("pending_approval").notNull(), // draft | pending_approval | approved | voided
    reference: varchar("reference", { length: 120 }),
    narration: text("narration").notNull(),
    source_type: varchar("source_type", { length: 40 }).default("manual").notNull(), // manual | day_end_sales | day_end_events | day_end_inventory | reversal
    source_key: varchar("source_key", { length: 120 }), // idempotency key e.g. day_end_sales:branchId:2026-12-17
    total_debit_cents: integer("total_debit_cents").notNull(),
    total_credit_cents: integer("total_credit_cents").notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    approved_by: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approved_at: timestamp("approved_at", { withTimezone: true }),
    voided_by: uuid("voided_by").references(() => users.id, { onDelete: "set null" }),
    voided_at: timestamp("voided_at", { withTimezone: true }),
    reversed_voucher_id: uuid("reversed_voucher_id"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("finance_vouchers_org_num_uidx").on(t.organization_id, t.voucher_number)],
);

export const financeVoucherLines = pgTable("finance_voucher_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  voucher_id: uuid("voucher_id")
    .notNull()
    .references(() => financeVouchers.id, { onDelete: "cascade" }),
  account_id: uuid("account_id")
    .notNull()
    .references(() => financeAccounts.id, { onDelete: "restrict" }),
  description: text("description"),
  party_name: varchar("party_name", { length: 160 }),
  debit_cents: integer("debit_cents").default(0).notNull(),
  credit_cents: integer("credit_cents").default(0).notNull(),
  sort_order: integer("sort_order").default(0).notNull(),
  is_reconciled: boolean("is_reconciled").default(false).notNull(),
  reconciled_at: timestamp("reconciled_at", { withTimezone: true }),
  reconciled_by: uuid("reconciled_by").references(() => users.id, { onDelete: "set null" }),
});

export const bankReconciliations = pgTable("bank_reconciliations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organization_id: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  account_id: uuid("account_id")
    .notNull()
    .references(() => financeAccounts.id, { onDelete: "cascade" }),
  statement_date: timestamp("statement_date", { withTimezone: true }).notNull(),
  statement_balance_cents: integer("statement_balance_cents").notNull(),
  cleared_balance_cents: integer("cleared_balance_cents").notNull(),
  difference_cents: integer("difference_cents").notNull(),
  cleared_count: integer("cleared_count").default(0).notNull(),
  notes: text("notes"),
  reconciled_by: uuid("reconciled_by").references(() => users.id, { onDelete: "set null" }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
