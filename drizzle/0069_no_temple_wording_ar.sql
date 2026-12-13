-- Owner, Dec 2026: no «معبد» / «معابد» (temple) wording in Arabic — the rest
-- after 0068 (names): the «Temples» map filter, a place category and a
-- landmark blurb, plus any Studio «الترجمات» override still holding the old
-- shipped Arabic text. Each update only touches a value still holding the
-- old text, so anything the owner changed in Studio is left as it is.

UPDATE "tags" SET "label" = jsonb_set("label", '{ar}', '"معالم ثقافية"')
  WHERE "key" = 'temples' AND "label"->>'ar' IN ('المعابد', 'معابد');
--> statement-breakpoint
UPDATE "map_places" SET "category" = jsonb_set("category", '{ar}', '"منحدرات وإطلالات"')
  WHERE "category"->>'ar' = 'منحدرات ومعابد';
--> statement-breakpoint
UPDATE "landmarks" SET "blurb" = jsonb_set("blurb", '{ar}', '"قلب الجزيرة الثقافي — معارض وأسواق وأدغال وطعام."')
  WHERE "blurb"->>'ar' = 'قلب الجزيرة الثقافي — معارض ومعابد وأدغال وطعام.';
--> statement-breakpoint
UPDATE "message_overrides" SET "values" = "values" - 'ar'
  WHERE "key" IN (
    'ab_why_b', 'ex_sub', 'home_inc6_b', 'home_map_b', 'intro_map_b',
    'lmap_d_bedugul_desc', 'lmap_d_ubud_desc', 'lmap_d_uluwatu_desc', 'map_f_temples',
    'hv7_alt_temple_gate', 'hv7_alt_ulun_danu', 'hv7_alt_lempuyang'
  )
  AND ("values"->>'ar' LIKE '%معبد%' OR "values"->>'ar' LIKE '%معابد%');
