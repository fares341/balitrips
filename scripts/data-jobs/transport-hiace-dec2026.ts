/**
 * One-time data job (owner, 4 Dec 2026), after `transport-dec2026.ts`:
 *
 *  - the Hiace minibus goes on sale at the Alkhder sheet's prices (SAR, a
 *    10-hour day, +10%): 325 for Ubud · Kuta · Nusa Dua · Denpasar and 350
 *    for Kintamani · Bedugul · Karangasem · Payangan. The sheet names no
 *    price for Git Git, the Twin Lakes or Batur: they take the 350 of the
 *    mountain areas around them (editable in Studio → Transport);
 *  - the classic car is hired for 6 or 8 hours only («أقل حاجة 6 ساعات»):
 *    its 2- and 4-hour costs go; 8 hours stays as on the Marvia sheet; 6
 *    hours is the 8-hour cost less 15% (the owner's rule — Marvia sells no
 *    6 hours). It is listed last.
 *
 * A car someone already changed in Studio is left alone: the Hiace only if
 * it still has no price, the classic only if it still has its 2-hour costs.
 *
 * SAFETY (same pattern as transport-dec2026.ts): runs once (marker row),
 * advisory lock, one transaction, audit rows, never fails the deploy, runs
 * before `next build` so the prerendered pages offer the car.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/transport-hiace-dec2026.ts [--dry-run] [--strict]
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { siteSettings, transportVehicles } from '@/db/schema'

export const MARKER = 'datajob.transport-hiace-2026-12'
const LOCK_KEY = 2026120405

/** Seats for travellers, the driver not counted (owner, 4 Dec 2026: 11 exactly). */
export const HIACE_SEATS = 11

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[transport-hiace]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: transport hiace',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const dayCost = (riyals: number) => ({ '0': riyals * 100 })

export const HIACE_COSTS: Record<string, Record<string, number>> = {
  south: dayCost(325),
  kuta: dayCost(325),
  ubud: dayCost(325),
  north: dayCost(350),
  kintamani: dayCost(350),
  gitgit: dayCost(350),
  twinlake: dayCost(350),
  batur: dayCost(350),
}

/** The 6-hour cost: the 8-hour cost less 15% (owner, 4 Dec 2026). */
export const SIX_OF_EIGHT = 0.85

/**
 * The classic's costs for the hours it is still hired for: 8 hours as on the
 * Marvia sheet, 6 hours = 8 hours less 15% (a whole rupiah, never down).
 */
export function classicCosts(
  costs: Record<string, Record<string, number>>,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  for (const [zone, byHours] of Object.entries(costs)) {
    const eight = byHours['8']
    if (typeof eight !== 'number' || !(eight > 0)) continue
    out[zone] = { '6': Math.ceil((eight * SIX_OF_EIGHT) / 100) * 100, '8': eight }
  }
  return out
}

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

async function run(): Promise<string> {
  const cars = await db.select().from(transportVehicles)
  const hiace = cars.find((c) => c.key === 'hiace')
  const classic = cars.find((c) => c.key === 'classic')
  const lastSort = Math.max(0, ...cars.filter((c) => c.key !== 'classic').map((c) => c.sortOrder))
  const hiaceTodo = hiace && Object.keys(hiace.costs).length === 0 ? hiace : null
  const classicTodo =
    classic && Object.values(classic.costs).some((byHours) => '2' in byHours) ? classic : null
  const summary =
    `hiace ${hiaceTodo ? `→ active, ${HIACE_SEATS} seats, SAR 325/350 +10%` : 'kept'}; ` +
    `classic ${classicTodo ? `→ 6/8 hours, sort ${lastSort + 1}` : 'kept'}`
  if (dryRun) return `would: ${summary}`

  await db.transaction(async (tx) => {
    if (hiaceTodo) {
      const after = {
        status: 'active',
        capacity: HIACE_SEATS,
        costCurrency: 'SAR',
        markupPct: 10,
        costs: HIACE_COSTS,
      }
      await tx.update(transportVehicles).set(after).where(eq(transportVehicles.id, hiaceTodo.id))
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'transport.update',
          entityType: 'transport_vehicle',
          entityId: hiaceTodo.id,
          before: {
            status: hiaceTodo.status,
            capacity: hiaceTodo.capacity,
            costCurrency: hiaceTodo.costCurrency,
            markupPct: hiaceTodo.markupPct,
            costs: hiaceTodo.costs,
          },
          after,
        },
        tx,
      )
    }
    if (classicTodo) {
      const after = { costs: classicCosts(classicTodo.costs), sortOrder: lastSort + 1 }
      await tx.update(transportVehicles).set(after).where(eq(transportVehicles.id, classicTodo.id))
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'transport.update',
          entityType: 'transport_vehicle',
          entityId: classicTodo.id,
          before: { costs: classicTodo.costs, sortOrder: classicTodo.sortOrder },
          after,
        },
        tx,
      )
    }
  })
  return summary
}

async function main(): Promise<number> {
  if (await markerExists()) {
    log(`already done (${MARKER}) — nothing to do`)
    return 0
  }
  const lockConn = postgres(process.env.DATABASE_URL ?? '', { max: 1 })
  const [lock] = await lockConn<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_KEY}) as ok`
  if (!lock?.ok) {
    log('another run holds the lock — skipping')
    await lockConn.end()
    return 0
  }
  try {
    if (await markerExists()) return 0
    const result = await run()
    log(result)
    if (dryRun) return 0
    await db
      .insert(siteSettings)
      .values({ key: MARKER, value: { doneAt: new Date().toISOString(), result } })
    return 0
  } finally {
    await lockConn`select pg_advisory_unlock(${LOCK_KEY})`
    await lockConn.end()
  }
}

if (!process.env.VITEST) {
  main()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error('[transport-hiace] FAILED:', error instanceof Error ? error.message : error)
      process.exit(strict ? 1 : 0)
    })
}
