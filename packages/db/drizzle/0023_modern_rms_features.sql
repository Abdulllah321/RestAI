-- Migration 0023: Kitchen stations, course hold/fire, combo platters, collaborative QR cart, and scheduled catering orders.
CREATE TABLE IF NOT EXISTS "kitchen_stations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
  "branch_id" uuid NOT NULL REFERENCES "public"."branches"("id") ON DELETE cascade,
  "name" varchar(100) NOT NULL,
  "slug" varchar(100) NOT NULL,
  "color" varchar(32) DEFAULT '#6366f1' NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "uq_kitchen_stations_branch_slug" UNIQUE("branch_id", "slug")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_kitchen_stations_branch" ON "kitchen_stations" ("branch_id");
--> statement-breakpoint
ALTER TABLE "menu_categories" ADD COLUMN IF NOT EXISTS "station_id" uuid REFERENCES "public"."kitchen_stations"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "station_id" uuid REFERENCES "public"."kitchen_stations"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "is_combo" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "menu_combo_items" (
  "combo_item_id" uuid NOT NULL REFERENCES "public"."menu_items"("id") ON DELETE cascade,
  "component_item_id" uuid NOT NULL REFERENCES "public"."menu_items"("id") ON DELETE cascade,
  "quantity" integer DEFAULT 1 NOT NULL,
  CONSTRAINT "menu_combo_items_pk" PRIMARY KEY("combo_item_id", "component_item_id")
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "is_held" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "held_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "table_sessions" ADD COLUMN IF NOT EXISTS "shared_cart" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "scheduled_for" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "customer_phone" varchar(25);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_orders_branch_scheduled" ON "orders" ("branch_id", "scheduled_for");
