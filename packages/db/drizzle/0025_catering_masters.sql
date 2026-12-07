CREATE TABLE IF NOT EXISTS "catering_packages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "service_style" varchar(60) DEFAULT 'full_theka' NOT NULL,
  "description" text,
  "price_per_guest_cents" integer DEFAULT 0 NOT NULL,
  "min_guests" integer DEFAULT 50 NOT NULL,
  "setup_fee_cents" integer DEFAULT 0 NOT NULL,
  "service_charge_cents" integer DEFAULT 0 NOT NULL,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "catering_vendors" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "specialty" varchar(60) DEFAULT 'full_catering' NOT NULL,
  "contact_name" varchar(255),
  "phone" varchar(40),
  "email" varchar(255),
  "default_rate_cents" integer DEFAULT 0 NOT NULL,
  "rate_type" varchar(30) DEFAULT 'per_event' NOT NULL,
  "notes" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "catering_venues" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "address" text,
  "max_capacity" integer DEFAULT 300 NOT NULL,
  "contact_name" varchar(255),
  "contact_phone" varchar(40),
  "outdoor_grill_allowed" boolean DEFAULT true NOT NULL,
  "notes" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "events"
  ADD COLUMN IF NOT EXISTS "package_id" uuid REFERENCES "catering_packages"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "venue_id" uuid REFERENCES "catering_venues"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "idx_catering_packages_branch" ON "catering_packages" ("branch_id");
CREATE INDEX IF NOT EXISTS "idx_catering_vendors_branch" ON "catering_vendors" ("branch_id");
CREATE INDEX IF NOT EXISTS "idx_catering_venues_branch" ON "catering_venues" ("branch_id");
