/**
 * One-time data job (owner, 8 Dec 2026): the private photographer.
 *
 * Seeds the partner's four packages («Partnership Proposal for Balitrips»,
 * 4 Dec 2026) as one activity, `bali-photographer`, status `hidden` — the
 * /photographer page sells it; it is not listed among the activities. Prices
 * = the partner's IDR price at IDR 4,800 per riyal + 20% (owner, 8 Dec 2026),
 * rounded up to a whole riyal:
 *
 *   Photo session (1 h, 20 photos)            IDR 2,000,000 → SAR 500
 *   Photo + video (1 h, 20 photos + video)    IDR 3,200,000 → SAR 800
 *   Half-day tour (4 h, 60 photos)            IDR 4,500,000 → SAR 1,125
 *   Full-day tour (10 h, 120 photos)          IDR 7,000,000 → SAR 1,750
 *
 * No drone (the partner has none for now). Everything is editable in Studio
 * → Activities. An activity with this slug already there is left alone.
 *
 * SAFETY (same pattern as transport-hiace-dec2026.ts): runs once (marker
 * row), advisory lock, one transaction, audit rows, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/photographer-dec2026.ts [--dry-run] [--strict]
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, activityTiers, siteSettings } from '@/db/schema'
import { PHOTOGRAPHER_SLUG, PHOTO_PACKAGES } from '@/lib/photographer/packages'

export const MARKER = 'datajob.photographer-2026-12'
const LOCK_KEY = 2026120801

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[photographer]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: photographer',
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
    .where(eq(activities.slug, PHOTOGRAPHER_SLUG))
  if (existing.length > 0) return 'activity already there — kept'
  const summary = `activity ${PHOTOGRAPHER_SLUG} (hidden) + ${PHOTO_PACKAGES.length} packages`
  if (dryRun) return `would add: ${summary}`

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(activities)
      .values({
        slug: PHOTOGRAPHER_SLUG,
        status: 'hidden',
        name: L('مصوّر خاص في بالي', 'Private photographer in Bali', 'Fotografer pribadi di Bali'),
        description: L(
          'مصوّر محترف يرافقك في بالي ويوثّق رحلتك بالصور والفيديو، وتصلك الصور معدّلة عبر Google Drive.',
          'A professional photographer joins you in Bali and captures your trip in photos and video; the edited photos arrive by Google Drive.',
          'Fotografer profesional menemani Anda di Bali dan mengabadikan perjalanan dalam foto dan video; foto hasil edit dikirim lewat Google Drive.',
        ),
        priceMinor: Math.min(...PHOTO_PACKAGES.map((p) => p.priceMinor)),
        currency: 'SAR',
        leadTimeHours: 72,
        maxGuests: 20,
        minGuests: 1,
        excluded: [
          L(
            'تذاكر الدخول ووجبات المصوّر والقارب إن لزم، والإقامة في رحلات شمال وشرق بالي',
            "The photographer's entry tickets, meals and boat if needed, and lodging on North and East Bali tours",
            'Tiket masuk, makan, dan perahu fotografer bila perlu, serta penginapan untuk tur Bali Utara dan Timur',
          ),
        ],
        cancellationPolicy: L(
          'الجلسات: إلغاء مجاني قبل يومين أو أكثر، وأقل من ذلك يُحتسب 50%. الجولات: إلغاء مجاني قبل 7 أيام أو أكثر، وأقل من ذلك يُحتسب 50%.',
          'Sessions: free cancellation 2 or more days before; less than that, 50% is charged. Tours: free cancellation 7 or more days before; less than that, 50% is charged.',
          'Sesi: pembatalan gratis 2 hari atau lebih sebelumnya; kurang dari itu dikenakan 50%. Tur: pembatalan gratis 7 hari atau lebih sebelumnya; kurang dari itu dikenakan 50%.',
        ),
      })
      .returning({ id: activities.id })
    if (!row) throw new Error('insert returned no row')
    for (const [index, pkg] of PHOTO_PACKAGES.entries()) {
      await tx.insert(activityTiers).values({
        activityId: row.id,
        key: pkg.key,
        name: pkg.name,
        duration: pkg.duration,
        includes: [pkg.gets],
        priceMinor: pkg.priceMinor,
        currency: 'SAR',
        pricingMode: 'per_group',
        status: 'published',
        sortOrder: index,
      })
    }
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'activity.create',
        entityType: 'activity',
        entityId: row.id,
        before: null,
        after: { slug: PHOTOGRAPHER_SLUG, packages: PHOTO_PACKAGES.map((p) => p.key) },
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
      console.error('[photographer] FAILED:', error instanceof Error ? error.message : error)
      process.exit(strict ? 1 : 0)
    })
}
