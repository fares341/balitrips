/**
 * One-time data job (owner, 27 Dec 2026): water sports packages A, B and C at
 * Tanjung Benoa can be booked by one person or more («عادي، ممكن شخص أو
 * شخصين»). The price guide had set them to «حد أدنى شخصان» (minimum two).
 *
 * For those three packages only: the minimum party goes from 2 to 1, and the
 * «حد أدنى شخصان» / «Minimum 2 people» line leaves their text (features,
 * includes, details, notes). A package someone has since changed in Studio
 * (minimum other than 1 or 2) is left alone. Runs once (marker row), advisory
 * lock, audit row per package, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/water-sports-one-person-dec2026.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { dropFromList, same } from '@/lib/content/l-text'

const MARKER = 'datajob.water-sports-one-person-2026-12'
const LOCK_KEY = 2026122701
const SLUG = 'tanjung-benoa-water-sports'
/** «باقة الرياضات المائية A / B / C» (ids from data/jobs/guide-2026-12/prices.json). */
const TIERS = [
  '7e3372bd-f815-4492-b766-78719cbfa3a5',
  'dd8f225d-b089-4768-b1ce-7bd608730a47',
  'd61590aa-d9e1-4587-8969-fad5e8cd7a46',
]
/** «حد أدنى شخصان», «الحد الأدنى شخصين», «Minimum 2 people», «Minimal 2 orang». */
const MIN_TWO =
  /(?:الحد\s+)?(?:ال)?أدنى\s+(?:شخصان|شخصين|٢|2)|minimum\s+(?:of\s+)?(?:2|two)\b|min\.?\s*2\s*(?:people|persons|pax)|minimal\s+2\b/i
const LIST_COLS = ['features', 'includes', 'details', 'notes'] as const

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[water-sports-one]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: water sports from one person',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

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
      const tiers = await sql<Record<string, unknown>[]>`
        select t.id, t.min_guests, ${sql(LIST_COLS.map((c) => `t.${c}`) as unknown as string[])}
          from activity_tiers t join activities a on a.id = t.activity_id
         where a.slug = ${SLUG} and t.id in ${sql(TIERS)}`
      if (tiers.length === 0) {
        log(`${SLUG} packages not there yet — will retry next deploy`)
        return 0
      }
      const changes = tiers.flatMap((t) => {
        const set: Record<string, unknown> = {}
        // Null means «the activity's minimum», which may itself be 2: set 1 on
        // the package so these three open from one person either way.
        if (t.min_guests === 2 || t.min_guests === null) set.min_guests = 1
        else if (t.min_guests !== 1) return []
        for (const col of LIST_COLS) {
          const next = dropFromList(t[col], MIN_TWO)
          if (!same(next, t[col])) set[col] = next
        }
        return Object.keys(set).length > 0
          ? [{ id: t.id as string, before: t.min_guests, set }]
          : []
      })
      log(`${tiers.length} packages found, ${changes.length} to change`)
      for (const c of changes) log(' ', c.id, Object.keys(c.set).join(', '))
      if (dryRun) return 0
      for (const c of changes) {
        const values = Object.fromEntries(
          Object.entries(c.set).map(([k, v]) => [k, k === 'min_guests' ? v : sql.json(v as never)]),
        )
        await sql`update activity_tiers set ${sql(values)}, updated_at = now() where id = ${c.id}`
        await writeAudit({
          actor: SYSTEM,
          action: 'activity_tier.update',
          entityType: 'activity_tier',
          entityId: c.id,
          before: { min_guests: c.before },
          after: { ...c.set, source: 'data-job' },
        })
      }
      await sql`insert into site_settings (key, value)
                values (${MARKER}, ${sql.json({ doneAt: new Date().toISOString(), packages: changes.length })})`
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
    console.error('[water-sports-one] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
