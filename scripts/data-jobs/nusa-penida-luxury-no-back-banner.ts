/**
 * One-time data job (owner, 23 Dec 2026): the luxury yacht day page does not
 * show a banner back to the ordinary Nusa Penida day. Only the ordinary page
 * keeps its banner to the luxury one.
 *
 * Clears `activities.promo_activity_id` on `nusa-penida-luxury-yacht` only
 * while it still points at `nusa-penida-island-tour` (a banner set later in
 * Studio is left alone). Runs once (marker row), advisory lock, audit row,
 * never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/nusa-penida-luxury-no-back-banner.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'

const MARKER = 'datajob.nusa-penida-luxury-no-back-banner-2026-12'
const LOCK_KEY = 2026122302
const LUXURY = 'nusa-penida-luxury-yacht'
const ORDINARY = 'nusa-penida-island-tour'

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[nusa-penida-luxury-no-back-banner]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: nusa penida luxury banner',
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
    if (!lock?.ok) {
      log('another run holds the lock — skipping')
      return 0
    }
    try {
      const [lux] = await sql<{ id: string; promo: string | null }[]>`
        select id, promo_activity_id as promo from activities where slug = ${LUXURY} limit 1`
      if (!lux) {
        log(`${LUXURY} not there yet — will retry next deploy`)
        return 0
      }
      const [ord] = await sql<
        { id: string }[]
      >`select id from activities where slug = ${ORDINARY} limit 1`
      const clears = ord !== undefined && lux.promo === ord.id
      const result = clears ? 'banner back to the ordinary day removed' : 'no back banner — kept'
      log(dryRun ? `would: ${result}` : result)
      if (dryRun) return 0
      if (clears) {
        await sql`update activities set promo_activity_id = null, updated_at = now()
                  where id = ${lux.id}`
        await writeAudit({
          actor: SYSTEM,
          action: 'activity.update',
          entityType: 'activity',
          entityId: lux.id,
          before: { promoActivityId: lux.promo },
          after: { promoActivityId: null, source: 'data-job' },
        })
      }
      await sql`insert into site_settings (key, value)
                values (${MARKER}, ${sql.json({ doneAt: new Date().toISOString(), result })})`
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
    console.error(
      '[nusa-penida-luxury-no-back-banner] FAILED:',
      error instanceof Error ? error.message : error,
    )
    process.exit(strict ? 1 : 0)
  })
