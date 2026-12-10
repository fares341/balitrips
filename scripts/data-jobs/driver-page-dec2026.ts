/**
 * One-time data job (owner, 10 Dec 2026): the private driver page.
 *
 * Seeds `bali-private-driver` — status `hidden` (the /driver page sells it,
 * the activities list does not show it), zone `kuta` (see
 * lib/driver/constants.ts), price 0 — with one published tier, `car-day`,
 * price 0, per group. The traveller pays the car picked on the page, priced
 * from Studio → Transport like the car on an activity page. Everything stays
 * editable in Studio → Activities. An activity with this slug already there
 * is left alone.
 *
 * SAFETY (same pattern as the other data jobs): runs once (marker row),
 * advisory lock, one transaction, audit row, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/driver-page-dec2026.ts [--dry-run] [--strict]
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, activityTiers, siteSettings } from '@/db/schema'
import {
  DRIVER_BASE_ZONE,
  DRIVER_LEAD_HOURS,
  DRIVER_SLUG,
  DRIVER_TIER_KEY,
} from '@/lib/driver/constants'

export const MARKER = 'datajob.driver-page-2026-12'
const LOCK_KEY = 2026121001

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[driver-page]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: driver page',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const L = (ar: string, en: string, id: string) => ({ ar, en, id })

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

async function run(): Promise<string> {
  const existing = await db
    .select({ id: activities.id })
    .from(activities)
    .where(eq(activities.slug, DRIVER_SLUG))
  if (existing.length > 0) return 'activity already there — kept'
  const summary = `activity ${DRIVER_SLUG} (hidden, zone ${DRIVER_BASE_ZONE}) + tier ${DRIVER_TIER_KEY}`
  if (dryRun) return `would add: ${summary}`

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(activities)
      .values({
        slug: DRIVER_SLUG,
        status: 'hidden',
        name: L('سائق خاص في بالي', 'Private driver in Bali', 'Sopir pribadi di Bali'),
        description: L(
          'سيارة مع سائق يستلمك من مكان إقامتك ويرافقك طوال اليوم، بسعر واضح حسب السيارة والمنطقة.',
          'A car with a driver who picks you up where you stay and stays with you all day, at a clear price by car and area.',
          'Mobil dengan sopir yang menjemput Anda di penginapan dan menemani sepanjang hari, dengan harga jelas sesuai mobil dan area.',
        ),
        priceMinor: 0,
        currency: 'SAR',
        leadTimeHours: DRIVER_LEAD_HOURS,
        maxGuests: 30,
        minGuests: 1,
        transportZone: DRIVER_BASE_ZONE,
        included: [
          L('السيارة والوقود والسائق', 'The car, fuel and driver', 'Mobil, bensin, dan sopir'),
          L(
            'الاستلام من مكان إقامتك والعودة إليه',
            'Pick-up from where you stay and back',
            'Jemput dari penginapan dan kembali',
          ),
        ],
        excluded: [
          L(
            'تذاكر الدخول والوجبات وتكاليف المواقف',
            'Entry tickets, meals and parking fees',
            'Tiket masuk, makan, dan biaya parkir',
          ),
        ],
      })
      .returning({ id: activities.id })
    if (!row) throw new Error('insert returned no row')
    await tx.insert(activityTiers).values({
      activityId: row.id,
      key: DRIVER_TIER_KEY,
      name: L('يوم سيارة مع سائق', 'A day with a car and driver', 'Sehari mobil dengan sopir'),
      priceMinor: 0,
      currency: 'SAR',
      pricingMode: 'per_group',
      status: 'published',
      sortOrder: 0,
    })
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'activity.create',
        entityType: 'activity',
        entityId: row.id,
        before: null,
        after: { slug: DRIVER_SLUG, zone: DRIVER_BASE_ZONE, tier: DRIVER_TIER_KEY },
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
      console.error('[driver-page] FAILED:', error instanceof Error ? error.message : error)
      process.exit(strict ? 1 : 0)
    })
}
