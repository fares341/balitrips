-- Owner's map notes (30 Nov 2026). Additive and idempotent; a label or icon
-- changed in Studio since is kept (each write checks the old value).
--
-- 2. Restaurant sections in his order: Italian, Indian, Arabic, burger,
--    steak, fine dining first (sort_order 1–6), then the rest.
-- 3. A new section: breakfast places (restaurants-breakfast), 7th.
-- 4. «kids-care» becomes «kids' play & nurseries» (only if still the 0026
--    label).
-- 5. Ladies' salons: already the «beauty» category, nothing to change.
-- 6. A new VIP map category: desserts & ice cream (desserts), right after
--    cafés in the chip row.

DO $$
DECLARE parent uuid;
BEGIN
  SELECT "id" INTO parent FROM "categories" WHERE "key" = 'restaurants';
  IF parent IS NULL THEN
    RAISE NOTICE '0060: no «restaurants» category, breakfast section not seeded';
    RETURN;
  END IF;
  INSERT INTO "categories" ("key", "label", "parent_id", "sort_order", "status") VALUES
    ('restaurants-breakfast', '{"ar":"مطاعم الإفطار","en":"Breakfast","id":"Sarapan"}', parent, 7, 'active')
  ON CONFLICT ("key") DO NOTHING;
END $$;
--> statement-breakpoint

UPDATE "categories" c SET "sort_order" = o."ord", "updated_at" = now()
FROM (VALUES
  ('restaurants-italian', 1), ('restaurants-indian', 2), ('restaurants-arabic', 3),
  ('restaurants-burgers', 4), ('restaurants-steak', 5), ('restaurants-fine-dining', 6),
  ('restaurants-breakfast', 7), ('restaurants-greek', 8), ('restaurants-mexican', 9),
  ('restaurants-japanese', 10), ('restaurants-indonesian', 11), ('restaurants-seafood', 12)
) AS o("key", "ord")
WHERE c."key" = o."key" AND c."sort_order" IS DISTINCT FROM o."ord";
--> statement-breakpoint

UPDATE "categories"
SET "label" = '{"en":"Kids'' play & nurseries","ar":"ألعاب الأطفال والحضانات","id":"Permainan & penitipan anak"}'::jsonb,
    "updated_at" = now()
WHERE "key" = 'kids-care' AND "label"->>'ar' = 'حضانات الأطفال';
--> statement-breakpoint

INSERT INTO "categories" ("key","label","icon","sort_order","status","map_tier","map_order","map_color")
SELECT 'desserts',
       '{"en":"Desserts & ice cream","ar":"الحلويات والآيسكريم","id":"Pencuci mulut & es krim"}'::jsonb,
       'coffee', 60, 'active', 'vip',
       coalesce((SELECT "map_order" FROM "categories" WHERE "key" = 'cafes'), 5),
       '#4F5FBF'
ON CONFLICT ("key") DO NOTHING;
