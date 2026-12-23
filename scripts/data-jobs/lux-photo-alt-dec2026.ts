/**
 * One-time data job (owner, 23 Dec 2026): the photos of the luxury Nusa Penida
 * day still described the boat as «يخت» in their alt text (read by screen
 * readers and search engines). Same wording as site-tasks-dec2026.ts:
 * «قارب درجة أولى», in Arabic, English and Indonesian.
 *
 * Touches the alt text of that activity's photos (gallery, hero and its
 * packages' pictures), and fixes «الدرجة الأولى – قارب درجة أولى» (said
 * first class twice) to «الدرجة الأولى – قارب فاخر» in the package text. Runs once (marker row), advisory lock, audit row per
 * photo, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/lux-photo-alt-dec2026.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { BOAT } from '@/lib/content/boat-wording'
import { replaceInL, same } from '@/lib/content/l-text'

const MARKER = 'datajob.lux-photo-alt-2026-12'
const LOCK_KEY = 2026122304
const SLUG = 'nusa-penida-luxury-yacht'

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[lux-photo-alt]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: luxury photo alt',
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
      const [act] = await sql<{ id: string; hero: string | null }[]>`
        select id, hero_image_id as hero from activities where slug = ${SLUG} and deleted_at is null`
      if (!act) {
        log(`${SLUG} not there yet — will retry next deploy`)
        return 0
      }
      const photos = await sql<{ id: string; alt: unknown }[]>`
        select m.id, m.alt from media m where m.id in (
          select media_id from activity_images where activity_id = ${act.id}
          union select ${act.hero}::uuid where ${act.hero}::uuid is not null
          union select image_id from activity_tiers where activity_id = ${act.id} and image_id is not null
          union select jsonb_array_elements_text(gallery_ids)::uuid from activity_tiers
            where activity_id = ${act.id} and jsonb_typeof(gallery_ids) = 'array')`
      const changes = photos
        .map((p) => ({ id: p.id, before: p.alt, after: replaceInL(p.alt, BOAT) }))
        .filter((c) => !same(c.before, c.after))
      const TIER_COLS = [
        'name',
        'tagline',
        'description',
        'features',
        'includes',
        'details',
        'notes',
      ] as const
      const tiers = await sql<Record<string, unknown>[]>`
        select id, ${sql(TIER_COLS as unknown as string[])} from activity_tiers where activity_id = ${act.id}`
      const tierChanges = tiers.flatMap((t) => {
        const set: Record<string, unknown> = {}
        for (const col of TIER_COLS) {
          const next = replaceInL(t[col], BOAT)
          if (!same(next, t[col])) set[col] = next
        }
        return Object.keys(set).length > 0 ? [{ id: t.id as string, set }] : []
      })
      log(
        `${photos.length} photos, ${changes.length} alt texts and ${tierChanges.length} packages to change`,
      )
      if (dryRun) return 0
      for (const t of tierChanges) {
        const json = Object.fromEntries(
          Object.entries(t.set).map(([k, v]) => [k, sql.json(v as never)]),
        )
        await sql`update activity_tiers set ${sql(json)}, updated_at = now() where id = ${t.id}`
        await writeAudit({
          actor: SYSTEM,
          action: 'activity_tier.update',
          entityType: 'activity_tier',
          entityId: t.id,
          before: null,
          after: { ...t.set, source: 'data-job' },
        })
      }
      for (const c of changes) {
        await sql`update media set alt = ${sql.json(c.after as never)} where id = ${c.id}`
        await writeAudit({
          actor: SYSTEM,
          action: 'media.update',
          entityType: 'media',
          entityId: c.id,
          before: { alt: c.before },
          after: { alt: c.after, source: 'data-job' },
        })
      }
      await sql`insert into site_settings (key, value)
                values (${MARKER}, ${sql.json({ doneAt: new Date().toISOString(), photos: changes.length, packages: tierChanges.length })})`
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
    console.error('[lux-photo-alt] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
