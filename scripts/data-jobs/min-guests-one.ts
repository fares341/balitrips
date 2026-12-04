/**
 * One-time data job (owner, 4 Dec 2026): every activity can be booked for one
 * person. The booking box opened at 2 and some activities (Tanjung Benoa
 * water sports) could not go below 2 because their row, or a package's, held
 * `min_guests = 2`.
 *
 * Sets `min_guests` to 1 on every activity and package that asks for more.
 * A couples package without a single price still sells whole couples — the
 * code enforces that (`couplesOnly` in activities/[slug]/party.ts), not this
 * column — so it is unaffected. A minimum the Studio saves later is the
 * owner's choice and is kept (the job runs once).
 *
 * SAFETY (same pattern as whatsapp-number-dec2026.ts): runs once (marker
 * row), advisory lock, one transaction, one audit row per changed row, never
 * fails the deploy, runs before `next build` so the prerendered pages carry
 * the new minimum.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/min-guests-one.ts [--dry-run] [--strict]
 */

import { eq, gt, inArray } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, activityTiers, siteSettings } from '@/db/schema'

export const MARKER = 'datajob.min-guests-one-2026-12'
const LOCK_KEY = 2026120403

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[min-guests-one]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: one person minimum',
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

/** A package's name for the log (names are stored per language). */
function label(name: unknown, id: string): string {
  if (typeof name === 'string') return name
  const en = (name as { en?: unknown } | null)?.en
  return typeof en === 'string' ? en : id
}

async function run(): Promise<string> {
  const acts = await db
    .select({ id: activities.id, slug: activities.slug, minGuests: activities.minGuests })
    .from(activities)
    .where(gt(activities.minGuests, 1))
  const tiers = await db
    .select({ id: activityTiers.id, name: activityTiers.name, minGuests: activityTiers.minGuests })
    .from(activityTiers)
    .where(gt(activityTiers.minGuests, 1))
  const summary =
    `${acts.length} activities (${acts.map((a) => `${a.slug}=${a.minGuests}`).join(', ') || '—'}), ` +
    `${tiers.length} packages (${tiers.map((t) => `${label(t.name, t.id)}=${t.minGuests}`).join(', ') || '—'})`
  if (dryRun) return `would set min 1 on ${summary}`
  if (acts.length === 0 && tiers.length === 0) return 'nothing above 1'
  await db.transaction(async (tx) => {
    if (acts.length > 0) {
      await tx
        .update(activities)
        .set({ minGuests: 1 })
        .where(
          inArray(
            activities.id,
            acts.map((a) => a.id),
          ),
        )
    }
    if (tiers.length > 0) {
      await tx
        .update(activityTiers)
        .set({ minGuests: 1 })
        .where(
          inArray(
            activityTiers.id,
            tiers.map((t) => t.id),
          ),
        )
    }
    for (const a of acts) {
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'activity.update',
          entityType: 'activity',
          entityId: a.id,
          before: { minGuests: a.minGuests },
          after: { minGuests: 1 },
        },
        tx,
      )
    }
    for (const t of tiers) {
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'activity_tier.update',
          entityType: 'activity_tier',
          entityId: t.id,
          before: { minGuests: t.minGuests },
          after: { minGuests: 1 },
        },
        tx,
      )
    }
  })
  return `set min 1 on ${summary}`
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

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('[min-guests-one] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
