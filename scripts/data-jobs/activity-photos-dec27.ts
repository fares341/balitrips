/**
 * One-time data job (owner, 27 Dec 2026 — «تعديل الصور»): better card photos
 * and galleries for four activities, from photos they already have.
 *
 * Each activity's gallery becomes the `after` list, in order; its first
 * photo is the hero (the card on every list and the page's first picture).
 * A photo left out stays in the media library (nothing is deleted). A phone
 * hero that is no longer in the gallery, or was the old hero, is cleared so
 * phones show the new hero too.
 *
 * Applied only while the gallery is still exactly `before` (as on the live
 * site on 27 Dec): one changed in Studio since is left alone and logged.
 * Runs once (marker row), advisory lock, one transaction, audit row per
 * activity, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/activity-photos-dec27.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'

const MARKER = 'datajob.activity-photos-2026-12-27'
const LOCK_KEY = 2026122701

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[activity-photos-dec27]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: activity photos 27 Dec',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const PHOTOS: Record<string, { why: string; before: string[]; after: string[] }> = {
  'karangasem-beach-horse-riding': {
    why: 'four near-identical beach shots and two of the same horse head: one of each kept, the arena and stable added to the front',
    before: [
      '87e8b1a2-0248-5ed2-af8e-9d28331ead84',
      '69a60406-91da-5e04-9b18-b11afe9109fb',
      '062cd83a-a577-54dd-90fe-ddbf2d2a9526',
      '9d12bf5c-8967-51c5-8d11-3b44748379bf',
      'bcc54e4b-8803-5bf0-af84-fa8a15e47ea0',
      'd5543c6c-7c5b-5d9b-a03f-2707c87c05ac',
      '1fdb4493-ff1a-5dfb-80f3-cb1e940d1c1a',
      '4cd053ad-13b0-546e-aca6-a9c651d5dd99',
      'd66fd9f0-79c8-53e0-88ca-a958091c9efa',
      '4582b5e0-895d-5c04-8924-949d418e467a',
    ],
    after: [
      '87e8b1a2-0248-5ed2-af8e-9d28331ead84',
      'd66fd9f0-79c8-53e0-88ca-a958091c9efa',
      'bcc54e4b-8803-5bf0-af84-fa8a15e47ea0',
      '4cd053ad-13b0-546e-aca6-a9c651d5dd99',
      '69a60406-91da-5e04-9b18-b11afe9109fb',
      'd5543c6c-7c5b-5d9b-a03f-2707c87c05ac',
      '4582b5e0-895d-5c04-8924-949d418e467a',
    ],
  },
  'taman-safari-bali': {
    why: 'the card showed the theatre stage: the safari bus with zebras leads, the elephant second',
    before: [
      'a9b3396c-7699-5a9b-9995-7e90d0dba97c',
      'b6d58c9d-0111-5ab9-828b-61b28e791b8b',
      '18f49a31-a94b-5cc1-93d3-c005d90d3a79',
      '04608478-f534-582d-be06-4d2fb48baee0',
      '55ed68a8-e9b9-5c99-a3c1-5aaa84d6362a',
      'd94bb3a7-ed7c-5b49-a7fb-50f489db42b0',
      '47197fa5-6b7d-5ec2-a5b3-8bc4b0fe8b8a',
    ],
    after: [
      '55ed68a8-e9b9-5c99-a3c1-5aaa84d6362a',
      'd94bb3a7-ed7c-5b49-a7fb-50f489db42b0',
      'b6d58c9d-0111-5ab9-828b-61b28e791b8b',
      '18f49a31-a94b-5cc1-93d3-c005d90d3a79',
      'a9b3396c-7699-5a9b-9995-7e90d0dba97c',
      '04608478-f534-582d-be06-4d2fb48baee0',
      '47197fa5-6b7d-5ec2-a5b3-8bc4b0fe8b8a',
    ],
  },
  'telaga-waja-river-rafting-bali': {
    why: 'the card looked like the Ayung rafting card: the white-water Telaga Waja raft leads',
    before: [
      '85ae8421-129a-565c-98a3-330a71ae5535',
      '0798b4ad-75ef-5e52-90fb-5a7a102c8b72',
      '34fe1ed5-9127-5c87-94fe-5cd8072173c6',
      'f9c40c8b-21c0-59b8-8cc8-05b071cbb84f',
      '1483c995-4c2d-53c2-a40f-786ce02c3f7c',
      '29814012-cb81-54bb-932f-f14ad1a40349',
      '548e6885-dc56-5c80-9e2b-a98216f5e51c',
    ],
    after: [
      '548e6885-dc56-5c80-9e2b-a98216f5e51c',
      '85ae8421-129a-565c-98a3-330a71ae5535',
      'f9c40c8b-21c0-59b8-8cc8-05b071cbb84f',
      '0798b4ad-75ef-5e52-90fb-5a7a102c8b72',
      '34fe1ed5-9127-5c87-94fe-5cd8072173c6',
      '1483c995-4c2d-53c2-a40f-786ce02c3f7c',
      '29814012-cb81-54bb-932f-f14ad1a40349',
    ],
  },
  'kuber-atv-ubud': {
    why: 'the card looked like the Bali Top ATV card: the canyon ride (the «extreme» part) leads',
    before: [
      '40e379b6-a80b-522a-86a8-619a8b077690',
      '43ca69aa-662e-5920-a59b-7dbceb591676',
      '72a2e8cc-b1a8-5796-9436-cba058df158d',
      '70cd03df-07a5-562e-a048-6f03e01253a3',
      'e1685e4b-4f30-5577-b1b2-df2af0cf3981',
      '1c49b41e-e3fb-5f21-9704-f2de128d8e3a',
      'e881daae-c396-5d9f-b7ac-290a8a3d9d05',
    ],
    after: [
      '1c49b41e-e3fb-5f21-9704-f2de128d8e3a',
      '40e379b6-a80b-522a-86a8-619a8b077690',
      'e1685e4b-4f30-5577-b1b2-df2af0cf3981',
      'e881daae-c396-5d9f-b7ac-290a8a3d9d05',
      '70cd03df-07a5-562e-a048-6f03e01253a3',
      '43ca69aa-662e-5920-a59b-7dbceb591676',
      '72a2e8cc-b1a8-5796-9436-cba058df158d',
    ],
  },
}

type Change = {
  slug: string
  id: string
  oldHero: string | null
  oldMobile: string | null
  after: string[]
  clearMobile: boolean
}

async function plan(sql: postgres.Sql): Promise<{ changes: Change[]; notes: string[] }> {
  const changes: Change[] = []
  const notes: string[] = []
  for (const [slug, spec] of Object.entries(PHOTOS)) {
    const [act] = await sql<{ id: string; hero: string | null; mobile: string | null }[]>`
      select id, hero_image_id as hero, mobile_hero_image_id as mobile
      from activities where slug = ${slug} and deleted_at is null limit 1`
    if (!act) {
      notes.push(`${slug}: not found`)
      continue
    }
    const rows = await sql<{ media: string }[]>`
      select media_id as media from activity_images where activity_id = ${act.id} order by sort_order, media_id`
    const now = rows.map((r) => r.media)
    if (now.join(',') !== spec.before.join(',')) {
      notes.push(`${slug}: gallery changed since 27 Dec — kept`)
      continue
    }
    const known = await sql<{ id: string }[]>`
      select id from media where id in ${sql(spec.after)} and deleted_at is null`
    if (known.length !== spec.after.length) {
      notes.push(`${slug}: a photo is missing from the library — kept`)
      continue
    }
    const clearMobile =
      act.mobile !== null && (act.mobile === act.hero || !spec.after.includes(act.mobile))
    changes.push({
      slug,
      id: act.id,
      oldHero: act.hero,
      oldMobile: act.mobile,
      after: spec.after,
      clearMobile,
    })
  }
  return { changes, notes }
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
      const { changes, notes } = await plan(sql)
      for (const c of changes)
        log(`${c.slug}: ${c.after.length} photos, hero ${c.after[0]?.slice(0, 8)}`)
      notes.forEach((n) => log(n))
      if (dryRun) return 0
      await sql.begin(async (tx) => {
        for (const c of changes) {
          await tx`delete from activity_images where activity_id = ${c.id}`
          for (const [index, media] of c.after.entries()) {
            await tx`insert into activity_images (activity_id, media_id, sort_order)
                     values (${c.id}, ${media}, ${index})`
          }
          await tx`update activities set hero_image_id = ${c.after[0] ?? null},
                   mobile_hero_image_id = case when ${c.clearMobile} then null else mobile_hero_image_id end,
                   updated_at = now() where id = ${c.id}`
        }
      })
      for (const c of changes) {
        await writeAudit({
          actor: SYSTEM,
          action: 'activity.update',
          entityType: 'activity',
          entityId: c.id,
          before: {
            heroImageId: c.oldHero,
            mobileHeroImageId: c.oldMobile,
            gallery: PHOTOS[c.slug]?.before,
          },
          after: {
            heroImageId: c.after[0],
            gallery: c.after,
            why: PHOTOS[c.slug]?.why,
            source: 'data-job',
          },
        })
      }
      const result = `${changes.length} activities; ${notes.join('; ') || 'all applied'}`
      await sql`insert into site_settings (key, value)
                values (${MARKER}, ${sql.json({ doneAt: new Date().toISOString(), result })})`
      log('done —', result)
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
    console.error('[activity-photos-dec27] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
