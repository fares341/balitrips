-- Owner, 1 Dec 2026 (WhatsApp):
--   «الكل مفتوح الا المطاعم، المقاهي المختصة، السبا، الصوالين النسائية،
--    الافطار، الالعاب الأطفال»
--   «ايضا دمج (الانشطة و المزارات السياحية) وتغيير ايقونة الانشطة»
-- Idempotent.
--
-- 1. Tourist sites join the activities: their places move to «activities»
--    (main and extra categories) and «sights» leaves the map (map_tier NULL;
--    the category row stays for the places pages and history).
-- 2. The activities chip is renamed «Activities & sights».
-- 3. Every map type is Free except the six VIP ones above.
-- 4. Every place's free flag is recomputed from its category (same rule as
--    syncPlaceAccessSql: free tier or free_override, never a hidden gem).

UPDATE "map_places" mp SET "category_id" = a."id", "updated_at" = now()
FROM "categories" s, "categories" a
WHERE s."key" = 'sights' AND a."key" = 'activities' AND mp."category_id" = s."id";
--> statement-breakpoint

INSERT INTO "map_place_extra_categories" ("place_id", "category_id")
SELECT x."place_id", a."id"
FROM "map_place_extra_categories" x
JOIN "categories" s ON s."id" = x."category_id" AND s."key" = 'sights'
JOIN "categories" a ON a."key" = 'activities'
JOIN "map_places" mp ON mp."id" = x."place_id" AND mp."category_id" <> a."id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint

DELETE FROM "map_place_extra_categories" x
USING "categories" s
WHERE s."id" = x."category_id" AND s."key" = 'sights';
--> statement-breakpoint

UPDATE "categories" SET "map_tier" = NULL, "updated_at" = now()
WHERE "key" = 'sights' AND "map_tier" IS NOT NULL;
--> statement-breakpoint

UPDATE "categories"
SET "label" = '{"en":"Activities & sights","ar":"الأنشطة والمزارات السياحية","id":"Aktivitas & wisata"}'::jsonb,
    "icon" = 'compass',
    "updated_at" = now()
WHERE "key" = 'activities';
--> statement-breakpoint

UPDATE "categories" SET
  "map_tier" = CASE WHEN "key" IN ('restaurants','cafes','spa','beauty','breakfast','kids-care')
                    THEN 'vip' ELSE 'free' END,
  "updated_at" = now()
WHERE "map_tier" IS NOT NULL AND "parent_id" IS NULL AND "key" <> 'all'
  AND "map_tier" IS DISTINCT FROM
      CASE WHEN "key" IN ('restaurants','cafes','spa','beauty','breakfast','kids-care')
           THEN 'vip' ELSE 'free' END;
--> statement-breakpoint

UPDATE "map_places" mp SET
  "is_free" = (coalesce((SELECT c."map_tier" = 'free' FROM "categories" c WHERE c."id" = mp."category_id"), false)
               OR mp."free_override") AND NOT mp."is_hidden_gem",
  "required_entitlement" = 'map_access';
