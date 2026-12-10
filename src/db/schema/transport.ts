import {
  boolean,
  bigint,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

import { localized, timestamps } from './_shared'

/**
 * A private car with a driver, offered on the activity page (owner, 4 Dec
 * 2026). One row per car the owner sells: the Alkhder day cars (Avanza,
 * Alphard, Alphard hybrid — 10 hours), the Marvia classic (by the hour) and
 * the Hiace minibus.
 *
 * `costs` is what Bali Trips pays, per transport zone and duration:
 * `{ [zoneKey]: { [hours]: minor } }`, hours `"0"` for a whole day. The
 * traveller's price is computed (`lib/transport/price.ts`): the cost in
 * riyals (an IDR cost converted at the Studio rate), plus `markup_pct`,
 * rounded up to a whole riyal.
 */
export const transportVehicles = pgTable('transport_vehicles', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: varchar('key', { length: 48 }).notNull().unique(),
  name: localized('name').notNull(),
  imageUrl: text('image_url'),
  /** People one car carries; more people book more cars. */
  capacity: integer('capacity').notNull().default(4),
  /** `day` (one price for the day) | `hours` (2 / 4 / 8 hours). */
  pricing: varchar('pricing', { length: 8 }).notNull().default('day'),
  /** `active` | `soon` (shown, not bookable) | `hidden`. */
  status: varchar('status', { length: 8 }).notNull().default('active'),
  /** `SAR` or `IDR`: the currency the supplier prices in. */
  costCurrency: varchar('cost_currency', { length: 3 }).notNull().default('SAR'),
  markupPct: real('markup_pct').notNull().default(0),
  costs: jsonb('costs').$type<Record<string, Record<string, number>>>().notNull().default({}),
  /** Extra time (per half hour, or per hour on an 8-hour hire), in `cost_currency`. */
  overtimeCostMinor: bigint('overtime_cost_minor', { mode: 'number' }),
  sortOrder: integer('sort_order').notNull().default(0),
  /** Shown in the driver page's «Luxury cars» section (migration 0067). */
  luxury: boolean('luxury').notNull().default(false),
  ...timestamps,
})

export type TransportVehicleRow = typeof transportVehicles.$inferSelect
