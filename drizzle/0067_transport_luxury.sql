-- Owner, 11 Dec 2026: luxury cars (the classic car now, more later) get their
-- own prominent section on the driver page. Studio → Vehicles → the car.
ALTER TABLE "transport_vehicles" ADD COLUMN IF NOT EXISTS "luxury" boolean NOT NULL DEFAULT false;
UPDATE "transport_vehicles" SET "luxury" = true WHERE "key" = 'classic';
