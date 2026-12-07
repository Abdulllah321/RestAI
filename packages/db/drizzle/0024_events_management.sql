CREATE TABLE IF NOT EXISTS "events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "event_number" varchar(50) NOT NULL,
  "title" varchar(255) NOT NULL,
  "event_type" varchar(60) DEFAULT 'wedding' NOT NULL,
  "status" varchar(40) DEFAULT 'inquiry' NOT NULL,
  "event_date" timestamp with time zone NOT NULL,
  "end_date" timestamp with time zone,
  "guest_count" integer DEFAULT 50 NOT NULL,
  "venue_name" varchar(255),
  "venue_address" text,
  "service_style" varchar(60) DEFAULT 'full_theka' NOT NULL,
  "host_name" varchar(255) NOT NULL,
  "host_phone" varchar(40),
  "host_email" varchar(255),
  "package_name" varchar(255),
  "price_per_guest_cents" integer DEFAULT 0 NOT NULL,
  "setup_fee_cents" integer DEFAULT 0 NOT NULL,
  "service_charge_cents" integer DEFAULT 0 NOT NULL,
  "discount_cents" integer DEFAULT 0 NOT NULL,
  "tax_cents" integer DEFAULT 0 NOT NULL,
  "total_cents" integer DEFAULT 0 NOT NULL,
  "deposit_due_cents" integer DEFAULT 0 NOT NULL,
  "paid_cents" integer DEFAULT 0 NOT NULL,
  "staff_assigned" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "equipment_checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "dietary_notes" text,
  "notes" text,
  "linked_order_id" uuid REFERENCES "orders"("id") ON DELETE SET NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_events_branch_date" ON "events" ("branch_id", "event_date");
CREATE INDEX IF NOT EXISTS "idx_events_org_status" ON "events" ("organization_id", "status");

CREATE TABLE IF NOT EXISTS "event_menu_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "menu_item_id" uuid REFERENCES "menu_items"("id") ON DELETE SET NULL,
  "name" varchar(255) NOT NULL,
  "category_label" varchar(100) DEFAULT 'Main Course' NOT NULL,
  "unit_label" varchar(50) DEFAULT 'tray' NOT NULL,
  "quantity" integer DEFAULT 1 NOT NULL,
  "unit_price_cents" integer DEFAULT 0 NOT NULL,
  "total_cents" integer DEFAULT 0 NOT NULL,
  "prep_notes" text
);

CREATE INDEX IF NOT EXISTS "idx_event_menu_items_event" ON "event_menu_items" ("event_id");

CREATE TABLE IF NOT EXISTS "event_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "amount_cents" integer NOT NULL,
  "method" varchar(40) DEFAULT 'card' NOT NULL,
  "milestone" varchar(40) DEFAULT 'deposit' NOT NULL,
  "reference" varchar(255),
  "notes" text,
  "paid_at" timestamp with time zone DEFAULT now() NOT NULL,
  "recorded_by" uuid REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_event_payments_event" ON "event_payments" ("event_id");
