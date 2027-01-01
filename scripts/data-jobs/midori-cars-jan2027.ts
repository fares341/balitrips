/**
 * One-time data job (owner, 1 Jan 2027: the Bali Midori cars, «الباقي مثل
 * ماهي»; Ziad: the prices exactly as sent, no markup added):
 *
 *  - «أفانزا / إكسباندر / راش» (5 travellers), by the hour: half a day (5
 *    hours) IDR 900,000, a full day (10 hours) IDR 1,100,000, each extra hour
 *    IDR 110,000 — the traveller's prices on the owner's message, converted
 *    at the Studio rate like every IDR car;
 *  - «مرسيدس S400» (2017, black; 3 travellers: 4 seats with the driver), in
 *    «السيارات الفاخرة»: 5 hours SAR 2,233, 10 hours SAR 3,350, each extra
 *    hour 10% of the 10-hour price (SAR 335);
 *  - the driver page opens (Studio → أقسام الموقع → السائق: «مفتوح»), unless
 *    someone already set it in Studio.
 *
 * The same price in every zone (the owner's message names one). Both cars
 * carry no markup (`markup_pct` 0) so the traveller pays what the owner
 * wrote. The other cars stay as they are. A car whose key already exists is
 * left alone. Runs once (marker row), advisory lock, audit rows, never fails
 * the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/midori-cars-jan2027.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { TRANSPORT_ZONE_KEYS } from '@/lib/transport/price'

const MARKER = 'datajob.midori-cars-2027-01'
const LOCK_KEY = 2027010101

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[midori-cars]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: Bali Midori cars',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const everyZone = (byHours: Record<string, number>) =>
  Object.fromEntries(TRANSPORT_ZONE_KEYS.map((zone) => [zone, byHours]))

const CARS = [
  {
    key: 'midori-avanza',
    name: {
      ar: 'أفانزا / إكسباندر / راش',
      en: 'Avanza / Xpander / Rush',
      id: 'Avanza / Xpander / Rush',
    },
    imageUrl: '/transport/standard.webp',
    capacity: 5,
    pricing: 'hours',
    status: 'active',
    costCurrency: 'IDR',
    markupPct: 0,
    // IDR minor units (×100).
    costs: everyZone({ '5': 900_000_00, '10': 1_100_000_00 }),
    overtimeCostMinor: 110_000_00,
    sortOrder: 3,
    luxury: false,
  },
  {
    key: 's400',
    name: {
      ar: 'مرسيدس S400 — 2017',
      en: 'Mercedes-Benz S400 — 2017',
      id: 'Mercedes-Benz S400 — 2017',
    },
    imageUrl: '/transport/s400.webp',
    capacity: 3,
    pricing: 'hours',
    status: 'active',
    costCurrency: 'SAR',
    markupPct: 0,
    costs: everyZone({ '5': 2_233_00, '10': 3_350_00 }),
    overtimeCostMinor: 335_00,
    sortOrder: 7,
    luxury: true,
  },
] as const

type Sections = { driverOpen?: boolean; packagesOpen?: boolean; states?: Record<string, string> }

async function main(): Promise<number> {
  const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1 })
  try {
    if ((await sql`select 1 from site_settings where key = ${MARKER}`).length > 0) {
      log('already done — nothing to do')
      return 0
    }
    const [lock] = await sql<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_KEY}) as ok`
    if (!lock?.ok) return 0
    try {
      const existing = new Set(
        (await sql<{ key: string }[]>`select key from transport_vehicles`).map((r) => r.key),
      )
      const todo = CARS.filter((car) => !existing.has(car.key))
      const [row] = await sql<{ value: Sections }[]>`
        select value from site_settings where key = 'sections'`
      const sections: Sections = row?.value ?? {
        driverOpen: false,
        packagesOpen: false,
        states: {},
      }
      const driverSet = sections.states?.driver !== undefined
      log(
        `cars to add: ${todo.map((c) => c.key).join(', ') || 'none'}; driver page: ${
          driverSet ? `kept (${sections.states?.driver})` : 'open'
        }`,
      )
      if (dryRun) return 0

      await sql.begin(async (tx) => {
        for (const car of todo) {
          const [added] = await tx<{ id: string }[]>`
            insert into transport_vehicles
              (key, name, image_url, capacity, pricing, status, cost_currency, markup_pct,
               costs, overtime_cost_minor, sort_order, luxury)
            values (${car.key}, ${tx.json(car.name as never)}, ${car.imageUrl}, ${car.capacity},
                    ${car.pricing}, ${car.status}, ${car.costCurrency}, ${car.markupPct},
                    ${tx.json(car.costs as never)}, ${car.overtimeCostMinor}, ${car.sortOrder},
                    ${car.luxury})
            returning id`
          await writeAudit({
            actor: SYSTEM,
            action: 'transport.create',
            entityType: 'transport_vehicle',
            entityId: added!.id,
            before: null,
            after: { ...car, source: 'data-job' },
          })
        }
        if (!driverSet) {
          const next: Sections = {
            ...sections,
            driverOpen: true,
            states: { ...(sections.states ?? {}), driver: 'open' },
          }
          await tx`
            insert into site_settings (key, value) values ('sections', ${tx.json(next as never)})
            on conflict (key) do update set value = excluded.value, updated_at = now()`
          await writeAudit({
            actor: SYSTEM,
            action: 'config.update',
            entityType: 'setting',
            entityId: null,
            before: { sections },
            after: { sections: next, source: 'data-job' },
          })
        }
        await tx`insert into site_settings (key, value)
                 values (${MARKER}, ${tx.json({ doneAt: new Date().toISOString(), cars: todo.length } as never)})`
      })
      return 0
    } finally {
      await sql`select pg_advisory_unlock(${LOCK_KEY})`
    }
  } finally {
    await sql.end()
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('[midori-cars] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
