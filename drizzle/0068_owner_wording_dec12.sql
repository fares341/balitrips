-- Owner, 12 Dec 2026: no «معبد» (temple) wording in the Arabic names of the
-- landmarks, and the phone example in the sign-in field is Saudi, not Emirati.
-- Each update only touches a row still holding the old shipped text, so a
-- name the owner already changed in Studio is left as it is.

UPDATE "landmarks" SET "name" = jsonb_set("name", '{ar}', '"منحدرات أولواتو"')
  WHERE "name"->>'ar' = 'معبد أولواتو';
--> statement-breakpoint
UPDATE "landmarks" SET "type" = jsonb_set("type", '{ar}', '"منحدرات وغروب"')
  WHERE "type"->>'ar' = 'معبد ومنحدرات';
--> statement-breakpoint
UPDATE "landmarks" SET "blurb" = jsonb_set("blurb", '{ar}', '"منحدرات بارتفاع 70 مترًا فوق المحيط الهندي، مشهورة برقصة النار عند الغروب."')
  WHERE "blurb"->>'ar' = 'معبد بحري على منحدر بارتفاع 70 مترًا، مشهور برقصة النار عند الغروب.';
--> statement-breakpoint
UPDATE "landmarks" SET "name" = jsonb_set("name", '{ar}', '"بوابة ليمبويانغ"')
  WHERE "name"->>'ar' = 'معبد ليمبويانغ';
--> statement-breakpoint
UPDATE "landmarks" SET "type" = jsonb_set("type", '{ar}', '"إطلالات وجبال"')
  WHERE "type"->>'ar' = 'معبد وإطلالات';
--> statement-breakpoint
UPDATE "map_places" SET "name" = jsonb_set("name", '{ar}', '"منحدرات أولواتو"')
  WHERE "name"->>'ar' = 'معبد أولواتو';
--> statement-breakpoint
UPDATE "map_places" SET "name" = jsonb_set("name", '{ar}', '"بوابة ليمبويانغ"')
  WHERE "name"->>'ar' = 'معبد ليمبويانغ';
--> statement-breakpoint
UPDATE "activities" SET "description" = jsonb_set("description", '{ar}', '"مئة صوت منشد على حافة منحدر ورقصة نار أمام غروب المحيط الهندي."')
  WHERE "description"->>'ar' = 'مئة صوت منشد ومعبد على حافة منحدر ورقصة نار أمام غروب المحيط الهندي.';
--> statement-breakpoint
-- A Studio «الترجمات» save had kept the old Emirati example (+971 50 123 4567)
-- as an override of the sign-in placeholder. Drop that stale language so the
-- bundled Saudi example (0501234567) shows, and swap the example anywhere else.
UPDATE "message_overrides" SET "values" = "values" - 'ar'
  WHERE "key" = 'auth_identifier_ph' AND "values"->>'ar' LIKE '%+971%';
--> statement-breakpoint
UPDATE "message_overrides" SET "values" = "values" - 'en'
  WHERE "key" = 'auth_identifier_ph' AND "values"->>'en' LIKE '%+971%';
--> statement-breakpoint
UPDATE "message_overrides" SET "values" = replace("values"::text, '+971 50 123 4567', '+966 50 123 4567')::jsonb
  WHERE "values"::text LIKE '%+971 50 123 4567%';
