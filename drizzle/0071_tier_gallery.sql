-- A package's own photos (owner, 18 Dec 2026: the First Class Nusa Penida
-- trip shows its own yacht when chosen). Media ids in order; while the
-- package is chosen on the activity page they replace the activity's
-- gallery. Null or empty = the package shows the activity's photos.
ALTER TABLE "activity_tiers" ADD COLUMN IF NOT EXISTS "gallery_ids" jsonb;
