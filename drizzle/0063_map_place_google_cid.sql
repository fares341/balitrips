-- «Get directions» to the place itself (owner, 3 Dec 2026): the CID of the
-- owner's Google Maps list entry. Filled by scripts/apply-owner-lists.ts.
ALTER TABLE "map_places" ADD COLUMN IF NOT EXISTS "google_maps_cid" varchar(24);
