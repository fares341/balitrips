-- A private car with a driver on the activity page (owner, 4 Dec 2026).
-- The cars (Alkhder day cars, the Marvia classic by the hour, the Hiace),
-- what each costs Bali Trips per transport zone, and the zone an activity
-- is in. The traveller's price = cost (IDR converted at the Studio rate) +
-- the car's markup, rounded up to a whole riyal.
CREATE TABLE IF NOT EXISTS "transport_vehicles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "key" varchar(48) NOT NULL UNIQUE,
  "name" jsonb NOT NULL,
  "image_url" text,
  "capacity" integer NOT NULL DEFAULT 4,
  "pricing" varchar(8) NOT NULL DEFAULT 'day',
  "status" varchar(8) NOT NULL DEFAULT 'active',
  "cost_currency" varchar(3) NOT NULL DEFAULT 'SAR',
  "markup_pct" real NOT NULL DEFAULT 0,
  "costs" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "overtime_cost_minor" bigint,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "transport_zone" varchar(32);
