/**
 * One-time data job (owner, 8–9 Dec 2026): «بالي في 10 أيام» (bali-10d) sells
 * at SAR 200 (it showed «يبدأ من 372»). Sets the plan's price to 20,000
 * halalas, and any per-tier price it has to the same, so every place that
 * shows «from» reads 200. Studio → Itineraries stays the place to change it.
 *
 * SAFETY (same pattern as the other data jobs): runs once (marker row),
 * advisory lock, one transaction, audit row, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/itinerary-10d-price-dec2026.ts [--dry-run] [--strict]
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { itineraries, siteSettings } from '@/db/schema'

export const MARKER = 'datajob.itinerary-10d-price-2026-12'
const LOCK_KEY = 2026120901
const SLUG = 'bali-10d'
const PRICE_MINOR = 20_000

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[itinerary-10d-price]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: itinerary 10d price',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

async function run(): Promise<string> {
  const [row] = await db
    .select({
      id: itineraries.id,
      priceMinor: itineraries.priceMinor,
      currency: itineraries.currency,
      tierPrices: itineraries.tierPrices,
    })
    .from(itineraries)
    .where(eq(itineraries.slug, SLUG))
  if (!row) return `${SLUG} not found — nothing to do`
  if (row.currency !== 'SAR') return `${SLUG} is priced in ${row.currency} — left alone`
  const tiers: Record<string, number> = {}
  for (const [key, value] of Object.entries(row.tierPrices ?? {})) {
    if (typeof value === 'number') tiers[key] = PRICE_MINOR
  }
  const after = {
    priceMinor: PRICE_MINOR,
    tierPrices: Object.keys(tiers).length > 0 ? tiers : row.tierPrices,
  }
  const summary = `${SLUG}: ${row.priceMinor} → ${PRICE_MINOR}, tiers ${JSON.stringify(row.tierPrices)} → ${JSON.stringify(after.tierPrices)}`
  if (dryRun) return `would set ${summary}`
  await db.transaction(async (tx) => {
    await tx
      .update(itineraries)
      .set({
        priceMinor: after.priceMinor,
        tierPrices: after.tierPrices ?? null,
        updatedAt: new Date(),
      })
      .where(eq(itineraries.id, row.id))
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'itinerary.update',
        entityType: 'itinerary',
        entityId: row.id,
        before: { priceMinor: row.priceMinor, tierPrices: row.tierPrices },
        after,
      },
      tx,
    )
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
      console.error('[itinerary-10d-price] FAILED:', error instanceof Error ? error.message : error)
      process.exit(strict ? 1 : 0)
    })
}
