-- A banner to another activity above the packages (owner, 23 Dec 2026: the
-- luxury yacht day becomes an activity of its own, and the ordinary Nusa
-- Penida page points to it from a banner). Null = no banner.
ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "promo_activity_id" uuid;
DO $$ BEGIN
  ALTER TABLE "activities" ADD CONSTRAINT "activities_promo_activity_id_fk"
    FOREIGN KEY ("promo_activity_id") REFERENCES "activities"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
