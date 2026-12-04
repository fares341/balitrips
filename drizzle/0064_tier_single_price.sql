-- A price for one person on a couples package (owner, 4 Dec 2026: «الفرد
-- أغلى من الفردين» — Nusa Penida west tour $50 alone, $86.67 for two). The
-- odd person of a party pays it instead of a whole couple. Null = as before.
ALTER TABLE "activity_tiers" ADD COLUMN IF NOT EXISTS "single_price_minor" bigint;
