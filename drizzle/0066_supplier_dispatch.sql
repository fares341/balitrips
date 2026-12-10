-- Isnad (owner, Dec 2026): every paid booking line goes to the supplier that
-- runs it — the whole activity or one package of it (activity_supplier_offers)
-- — by the ways the supplier is set up for, and the supplier's answer comes
-- back to the site on its own.
--
--   suppliers.dispatch_channels  any of "link" (WhatsApp + e-mail with a
--                                private page to accept or decline), "sheet"
--                                (a row in the supplier's Google Sheet, its
--                                status column read back) and "api" (the
--                                supplier's own system, through its
--                                supplier_integrations connection). Empty =
--                                staff book by hand, as before.
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "dispatch_channels" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "response_hours" integer NOT NULL DEFAULT 4;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "backup_supplier_id" uuid REFERENCES "suppliers"("id") ON DELETE SET NULL;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "reveal_customer" varchar(16) NOT NULL DEFAULT 'after_accept';
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "language" varchar(2) NOT NULL DEFAULT 'en';
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "sheet_id" varchar(128);
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "sheet_tab" varchar(100);
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "portal_version" integer NOT NULL DEFAULT 1;

-- Where each line stands with its supplier.
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "dispatched_at" timestamp with time zone;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "response_due_at" timestamp with time zone;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "dispatch_channels" jsonb;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "dispatch_error" text;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "dispatch_tried" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_answer" varchar(12);
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_answer_at" timestamp with time zone;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_answer_via" varchar(8);
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_note" text;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_pickup_time" varchar(5);
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_done_at" timestamp with time zone;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supplier_reminded_at" timestamp with time zone;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "sheet_row" integer;
CREATE INDEX IF NOT EXISTS "order_items_dispatch_idx" ON "order_items" ("booking_status", "dispatched_at");
