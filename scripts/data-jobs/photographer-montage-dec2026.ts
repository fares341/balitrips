/**
 * One-time data job (owner, 9 Dec 2026): the «صور وفيديو» photographer
 * package read as if a separate video shoot were included. It is a 1–2
 * minute montage made from the session's photos. Renames the tier and
 * rewrites its first «includes» line from src/lib/photographer/packages.ts —
 * only where they still hold the seeded text, so a Studio edit is kept.
 *
 * SAFETY (same pattern as the other data jobs): runs once (marker row),
 * advisory lock, one transaction, audit row, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/photographer-montage-dec2026.ts [--dry-run] [--strict]
 */

import { and, eq } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, activityTiers, siteSettings } from '@/db/schema'
import { PHOTOGRAPHER_SLUG, photoPackage } from '@/lib/photographer/packages'

export const MARKER = 'datajob.photographer-montage-2026-12'
const LOCK_KEY = 2026120902
const TIER_KEY = 'photo-video'

/** What the first data job seeded (photographer-dec2026). */
const OLD_NAME_AR = 'صور وفيديو'
const OLD_GETS_AR = '20 صورة معدّلة وفيديو من دقيقة إلى دقيقتين'

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[photographer-montage]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: photographer montage',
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
  const pkg = photoPackage(TIER_KEY)
  if (!pkg) return `package ${TIER_KEY} missing in code — nothing to do`
  const [tier] = await db
    .select({ id: activityTiers.id, name: activityTiers.name, includes: activityTiers.includes })
    .from(activityTiers)
    .innerJoin(activities, eq(activities.id, activityTiers.activityId))
    .where(and(eq(activities.slug, PHOTOGRAPHER_SLUG), eq(activityTiers.key, TIER_KEY)))
  if (!tier) return `${PHOTOGRAPHER_SLUG}/${TIER_KEY} not found — nothing to do`

  const name = tier.name as Record<string, string> | null
  const includes = (tier.includes ?? []) as Record<string, string>[]
  const renamed = name?.ar === OLD_NAME_AR
  const rewritten = includes[0]?.ar === OLD_GETS_AR
  if (!renamed && !rewritten) return 'already edited in Studio — left alone'

  const after = {
    name: renamed ? pkg.name : name,
    includes: rewritten ? [pkg.gets, ...includes.slice(1)] : includes,
  }
  const summary = `${TIER_KEY}: name ${renamed ? 'updated' : 'kept'}, includes ${rewritten ? 'updated' : 'kept'}`
  if (dryRun) return `would set ${summary}`
  await db.transaction(async (tx) => {
    await tx
      .update(activityTiers)
      .set({
        ...(renamed ? { name: pkg.name } : {}),
        ...(rewritten ? { includes: [pkg.gets, ...(tier.includes ?? []).slice(1)] } : {}),
      })
      .where(eq(activityTiers.id, tier.id))
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'activity_tier.update',
        entityType: 'activity_tier',
        entityId: tier.id,
        before: { name, includes },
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
      console.error('[photographer-montage] FAILED:', error instanceof Error ? error.message : error)
      process.exit(strict ? 1 : 0)
    })
}
