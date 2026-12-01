-- Owner's Google Maps lists (1 Dec 2026). Additive and idempotent.
--
-- 1. map_place_extra_categories: a place listed in two of his lists (Penny
--    Lane: burgers AND breakfast) keeps one main category and is also shown
--    under the others.
-- 2. Breakfast is its own VIP map category (his file: «cafés - breakfast -
--    desserts»), not a restaurant section: the empty section 0060 added goes.
-- 3. Category names follow his list names: specialty coffee, breakfast,
--    chocolate & ice cream, local markets, shopping malls, kids' play,
--    hospitals & clinics, ladies' salons.

CREATE TABLE IF NOT EXISTS "map_place_extra_categories" (
  "place_id" uuid NOT NULL REFERENCES "map_places"("id") ON DELETE CASCADE,
  "category_id" uuid NOT NULL REFERENCES "categories"("id") ON DELETE CASCADE,
  CONSTRAINT "map_place_extra_categories_place_id_category_id_pk" PRIMARY KEY ("place_id", "category_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "map_place_extra_categories_category_idx" ON "map_place_extra_categories" ("category_id");
--> statement-breakpoint

DELETE FROM "categories" c
WHERE c."key" = 'restaurants-breakfast'
  AND NOT EXISTS (SELECT 1 FROM "map_place_subcategories" s WHERE s."category_id" = c."id")
  AND NOT EXISTS (SELECT 1 FROM "map_places" p WHERE p."category_id" = c."id");
--> statement-breakpoint

INSERT INTO "categories" ("key","label","icon","sort_order","status","map_tier","map_order","map_color")
SELECT 'breakfast',
       '{"en":"Breakfast","ar":"الفطور","id":"Sarapan"}'::jsonb,
       'coffee', 61, 'active', 'vip',
       coalesce((SELECT "map_order" FROM "categories" WHERE "key" = 'cafes'), 5),
       '#B07D12'
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint

UPDATE "categories" c SET "label" = o."label"::jsonb, "updated_at" = now()
FROM (VALUES
  ('cafes', '{"en":"Specialty coffee","ar":"القهوة المختصة","id":"Kopi spesialti"}'),
  ('desserts', '{"en":"Chocolate & ice cream","ar":"الشوكولاتة والآيس كريم","id":"Cokelat & es krim"}'),
  ('markets', '{"en":"Local markets","ar":"الأسواق الشعبية","id":"Pasar tradisional"}'),
  ('malls', '{"en":"Shopping malls","ar":"مولات التسوق","id":"Mal belanja"}'),
  ('kids-care', '{"en":"Kids'' play","ar":"ألعاب الأطفال","id":"Permainan anak"}'),
  ('hospital', '{"en":"Hospitals & clinics","ar":"المستشفيات والمستوصفات","id":"Rumah sakit & klinik"}'),
  ('beauty', '{"en":"Ladies'' salons","ar":"الصوالين النسائية","id":"Salon wanita"}')
) AS o("key", "label")
WHERE c."key" = o."key" AND c."label" IS DISTINCT FROM o."label"::jsonb;
