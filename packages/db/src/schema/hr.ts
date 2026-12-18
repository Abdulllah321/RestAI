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
import { users } from "./auth";
import { riders } from "./delivery";

export const staffPayProfiles = pgTable(
  "staff_pay_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    rider_id: uuid("rider_id").references(() => riders.id, { onDelete: "cascade" }),
    monthly_salary_cents: integer("monthly_salary_cents").default(0).notNull(),
    per_delivery_commission_cents: integer("per_delivery_commission_cents").default(0).notNull(),
    fuel_allowance_cents: integer("fuel_allowance_cents").default(0).notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_pay_profiles_branch").on(t.branch_id)],
);

export const staffAdvances = pgTable(
  "staff_advances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    rider_id: uuid("rider_id").references(() => riders.id, { onDelete: "set null" }),
    person_name: varchar("person_name", { length: 160 }).notNull(),
    amount_cents: integer("amount_cents").notNull(),
    method: varchar("method", { length: 24 }).default("cash").notNull(),
    notes: text("notes"),
    is_deducted: boolean("is_deducted").default(false).notNull(),
    payroll_id: uuid("payroll_id"),
    voucher_id: uuid("voucher_id"),
    voucher_number: varchar("voucher_number", { length: 40 }),
    given_by: uuid("given_by").references(() => users.id, { onDelete: "set null" }),
    given_at: timestamp("given_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_staff_advances_branch").on(t.branch_id)],
);

export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organization_id: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    period_ym: varchar("period_ym", { length: 7 }).notNull(), // YYYY-MM
    user_id: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    rider_id: uuid("rider_id").references(() => riders.id, { onDelete: "set null" }),
    person_name: varchar("person_name", { length: 160 }).notNull(),
    person_type: varchar("person_type", { length: 16 }).default("staff").notNull(), // staff | rider
    base_salary_cents: integer("base_salary_cents").default(0).notNull(),
    deliveries_count: integer("deliveries_count").default(0).notNull(),
    commission_cents: integer("commission_cents").default(0).notNull(),
    allowance_cents: integer("allowance_cents").default(0).notNull(),
    bonus_cents: integer("bonus_cents").default(0).notNull(),
    advances_deducted_cents: integer("advances_deducted_cents").default(0).notNull(),
    net_paid_cents: integer("net_paid_cents").notNull(),
    method: varchar("method", { length: 24 }).default("cash").notNull(),
    notes: text("notes"),
    voucher_id: uuid("voucher_id"),
    voucher_number: varchar("voucher_number", { length: 40 }),
    paid_by: uuid("paid_by").references(() => users.id, { onDelete: "set null" }),
    paid_at: timestamp("paid_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_payroll_runs_branch_period").on(t.branch_id, t.period_ym)],
);
