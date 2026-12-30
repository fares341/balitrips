/**
 * One-time data job (owner, 29 Dec 2026): the standard car (Avanza / Xenia)
 * sells for 199 SAR a day in the south, Kuta and Ubud («خلي سعرها 199
 * ريال»; Ziad, 30 Dec: only the zones that showed 138). Other zones keep
 * their prices.
 *
 * Studio stores a cost and the car's markup (10 %), and the price is the cost
 * plus markup rounded UP to a whole riyal (`sellMinor`). A cost of 180.90 SAR
 * gives 198.99 → 199. A zone whose day cost is no longer the seeded 125 SAR
 * was changed in Studio and is left alone; so is a car whose markup is no
 * longer 10 %. Runs once (marker row), advisory lock, audit row, never fails
 * the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/standard-car-199-dec2026.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'

const MARKER = 'datajob.standard-car-199-2026-12'
const LOCK_KEY = 2026122901
const ZONES = ['south', 'kuta', 'ubud'] as const
const OLD_COST = 125_00
/** 180.90 SAR × 1.10 = 198.99, rounded up to 199. */
const NEW_COST = 180_90

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[standard-car-199]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: standard car 199',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

type Costs = Record<string, Record<string, number>>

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
      const [car] = await sql<
        { id: string; costs: Costs; markup_pct: number; cost_currency: string }[]
      >`
        select id, costs, markup_pct, cost_currency from transport_vehicles where key = 'standard'`
      if (!car) {
        log('standard car not there yet — will retry next deploy')
        return 0
      }
      if (Number(car.markup_pct) !== 10 || car.cost_currency !== 'SAR') {
        log('markup or currency changed in Studio — left alone')
      } else {
        const next: Costs = structuredClone(car.costs)
        const changed = ZONES.filter((zone) => next[zone]?.['0'] === OLD_COST)
        for (const zone of changed) next[zone] = { ...next[zone], '0': NEW_COST }
        log(`zones to change: ${changed.join(', ') || 'none'}`)
        if (!dryRun && changed.length > 0) {
          await sql`update transport_vehicles set costs = ${sql.json(next as never)}, updated_at = now()
                     where id = ${car.id}`
          await writeAudit({
            actor: SYSTEM,
            action: 'transport_vehicle.update',
            entityType: 'transport_vehicle',
            entityId: car.id,
            before: { costs: Object.fromEntries(changed.map((z) => [z, car.costs[z]])) },
            after: {
              costs: Object.fromEntries(changed.map((z) => [z, next[z]])),
              source: 'data-job',
            },
          })
        }
      }
      if (!dryRun) {
        await sql`insert into site_settings (key, value)
                  values (${MARKER}, ${sql.json({ doneAt: new Date().toISOString() })})`
      }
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
    console.error('[standard-car-199] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
