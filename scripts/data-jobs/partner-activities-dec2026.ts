/**
 * One-time data job (owner, 18 Dec 2026): two direct-partner activities.
 *
 *   1. «Blangsingah Glass Bridge» (already on the site) moves to the signed
 *      contract's published rate, which the contract does not let us go under
 *      or over: adult SAR 54, child 2–12 SAR 27, under 2 free, long dress
 *      rental SAR 43 an hour. What the ticket includes now follows the
 *      contract, and the partner's own photos replace the three stock ones.
 *   2. «Beach Horse Riding – Karangasem» (new, partner: Horse Bali): the
 *      1.5-hour beach ride at SAR 247 a person — the partner's published
 *      USD 65, which their agreement does not let us go under — with the
 *      photoshoot, the drone video and the return transfers as add-ons.
 *      Beach and stable photos only (no jungle ride is sold).
 *
 * Content comes from `data/jobs/partner-activities-2026-12/activities.xlsx`
 * through the Studio's own spreadsheet import, photos from the committed
 * files beside it through `ingestImage()` — the same two paths as
 * replace-activities.ts. Everything stays editable in Studio → Activities.
 *
 * SAFETY (same pattern as replace-activities.ts)
 *  - Runs once (marker row in `site_settings`), advisory lock, audit rows.
 *  - An empty cell in the sheet never clears a stored value, except the
 *    columns in `CLEAR` (the Glass Bridge has no free-cancellation window).
 *  - Nothing is deleted or archived. The new activity is only created when
 *    its slug is free; an archived activity with that slug is left alone and
 *    the job stops without a marker.
 *  - Photos are attached only when the activity does not already carry this
 *    job's set, so photos the owner uploads afterwards are never replaced.
 *  - The new activity is published at the end (the import creates drafts) only
 *    when Studio's own publish checklist passes; otherwise it stays a draft
 *    and the log says why.
 *  - Never fails the deploy: errors are logged and the process exits 0
 *    (`--strict` exits 1 instead, for tests).
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/partner-activities-dec2026.ts [--dry-run] [--strict]
 */

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { and, eq, isNull } from 'drizzle-orm'
import postgres from 'postgres'

import { translator } from '@/app/(admin)/_i18n'
import { writeAudit } from '@/app/(admin)/_lib/audit'
import { ingestImage } from '@/app/(admin)/_lib/image/pipeline'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { assertPublishable } from '@/app/(admin)/studio/activities/checklist'
import {
  applyPlan,
  archivedSlugs,
  issueText,
  loadContext,
  loadStored,
  planRows,
  previewPlan,
  readUpload,
} from '@/app/(admin)/studio/activity-import/sheet'
import { db } from '@/db'
import { activities, activityImages, media, siteSettings } from '@/db/schema'
import { isPublicStatus } from '@/lib/content/activity-status'

export const MARKER = 'datajob.partner-activities-2026-12'
export const GLASS_BRIDGE = 'blangsingah-glass-bridge-bali'
export const HORSE = 'karangasem-beach-horse-riding'
const SLUGS = [GLASS_BRIDGE, HORSE] as const
const LOCK_KEY = 2026121801

/** Columns where an empty cell means «clear», per slug. */
const CLEAR: Record<string, string[]> = { [GLASS_BRIDGE]: ['free_cancel_hours'] }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DATA = join(root, 'data/jobs/partner-activities-2026-12')
const dryRun = process.argv.includes('--dry-run')
const strict = process.argv.includes('--strict')

const t = translator('en')
const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: partner activities',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const log = (...parts: unknown[]) => console.log('[partner-activities]', ...parts)

/**
 * Indonesian for the new activity. The sheet only carries Arabic and English
 * (and the Indonesian name), so these are merged in after the import.
 */
const HORSE_ID = {
  area: 'Pantai Bugbug – Karangasem – Bali Timur',
  duration: '1 jam 30 menit',
  headline: 'Berkuda di pesisir Bali Timur saat matahari terbit atau terbenam',
  shortDescription:
    'Berkuda 1,5 jam di Pantai Bugbug, Karangasem, untuk semua tingkat, saat matahari terbit atau terbenam.',
  description:
    'Berkuda selama **1,5 jam** di Bali Timur untuk semua tingkat. Anda mulai di arena untuk mengenal kuda Anda, lalu menyusuri pantai dan kembali melewati padang rumput dan tebing Pantai Bugbug menuju kandang.\n\nTersedia saat **matahari terbit** pukul 06.00–07.30 atau **matahari terbenam** pukul 17.00–18.30, dan pada siang hari bila tersedia.',
  meetingPoint: 'Kandang Horse Bali dekat Pantai Bugbug, Karangasem',
} as const

/** UUIDv5-shaped id from a name: re-runs replace the same media rows. */
function stableId(name: string): string {
  const hex = createHash('sha1').update(`bali-trips/data-job/${name}`).digest('hex')
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`
}

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

async function liveActivity(slug: string) {
  const [row] = await db
    .select()
    .from(activities)
    .where(and(eq(activities.slug, slug), isNull(activities.deletedAt)))
    .limit(1)
  return row ?? null
}

/** Step 1: the Studio spreadsheet import. */
async function importSheet(): Promise<void> {
  const bytes = new Uint8Array(readFileSync(join(DATA, 'activities.xlsx')))
  const { rows, issues } = await readUpload('activities.xlsx', bytes)
  if (issues.length > 0) throw new Error(`sheet unreadable: ${JSON.stringify(issues)}`)

  for (const row of rows) {
    const slug = (row.cells.activity_slug ?? '').trim().toLowerCase()
    if (row.sheet === 'activities') {
      // Photos are attached by this job from committed files, not by URL.
      delete row.cells.hero_image_url
      delete row.cells.gallery_urls
    }
    // Empty cell = keep what is stored (see SAFETY).
    const keep = ['activity_slug', 'package_key']
    const clear = row.sheet === 'activities' ? (CLEAR[slug] ?? []) : []
    const columns = row.columns.filter(
      (key) => keep.includes(key) || (row.cells[key] ?? '').trim() !== '',
    )
    row.columns = [...new Set([...columns, ...clear])]
    for (const key of clear) row.cells[key] = ''
  }

  const slugs = [
    ...new Set(rows.map((row) => (row.cells.activity_slug ?? '').trim().toLowerCase())),
  ]
  const unexpected = slugs.filter((slug) => !(SLUGS as readonly string[]).includes(slug))
  if (unexpected.length > 0) throw new Error(`sheet has unexpected slugs: ${unexpected.join(', ')}`)

  const archived = await archivedSlugs(slugs)
  const ctx = await loadContext()
  const stored = await loadStored(ctx, { slugs })
  const blockedByArchive = [...archived].filter((slug) => !stored.has(slug))
  if (blockedByArchive.length > 0) {
    throw new Error(
      `an archived activity holds ${blockedByArchive.join(', ')} — restore or rename it in Studio first`,
    )
  }

  const existing = new Map(
    [...stored].map(([slug, item]) => [slug, { currency: item.row.currency }]),
  )
  const plan = planRows(rows, ctx.lookups, existing)
  const { preview, blocking } = previewPlan(plan, stored, new Set(), SYSTEM, t)
  for (const item of preview.items) {
    log(
      `sheet: ${item.slug} → ${item.kind}${item.changes.length ? ` (${item.changes.join('; ')})` : ''}`,
    )
  }
  if (blocking.length > 0) {
    throw new Error(
      `sheet has blocking issues: ${blocking.map((i) => issueText(i, t)).join(' | ')}`,
    )
  }
  if (dryRun) return
  const result = await applyPlan(plan, ctx, SYSTEM, t, new Map())
  log(`sheet applied: created ${result.created}, updated ${result.updated}`)
  for (const warning of result.warnings) log(`  warning: ${warning}`)
}

/** Step 2: Indonesian for the new activity, only where nothing is stored. */
async function fillIndonesian(): Promise<void> {
  const row = await liveActivity(HORSE)
  if (!row) return
  const set: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(HORSE_ID)) {
    const current = (row as unknown as Record<string, { id?: string } | null>)[field]
    if (current && !(current.id ?? '').trim()) set[field] = { ...current, id: value }
  }
  if (Object.keys(set).length === 0) return
  log(`indonesian: ${HORSE} ← ${Object.keys(set).join(', ')}`)
  if (dryRun) return
  await db.transaction(async (tx) => {
    await tx
      .update(activities)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(activities.id, row.id))
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'activity.update',
        entityType: 'activity',
        entityId: row.id,
        before: Object.fromEntries(
          Object.keys(set).map((k) => [k, (row as Record<string, unknown>)[k]]),
        ),
        after: { ...set, source: 'data-job' },
      },
      tx,
    )
  })
}

/** Step 3: committed photos → media library → hero + gallery. */
async function attachPhotos(): Promise<void> {
  for (const slug of SLUGS) {
    const dir = join(DATA, 'photos', slug)
    const files = readdirSync(dir)
      .filter((f) => /\.(webp|jpe?g|png)$/i.test(f))
      .sort()
    const row = await liveActivity(slug)
    if (!row) {
      log(`photos: ${slug} not found${dryRun ? ' (dry run)' : ''} — skipped`)
      continue
    }
    const ids = files.map((file) => stableId(`${slug}/${file}`))
    const gallery = await db
      .select({ mediaId: activityImages.mediaId })
      .from(activityImages)
      .innerJoin(media, eq(media.id, activityImages.mediaId))
      .where(and(eq(activityImages.activityId, row.id), isNull(media.deletedAt)))
    if (gallery.some((g) => ids.includes(g.mediaId))) {
      log(`photos: ${slug} already carries this set — kept as is`)
      continue
    }
    log(`photos: ${slug} has ${gallery.length} gallery photos → attaching ${files.length}`)
    if (dryRun) continue
    for (const [index, file] of files.entries()) {
      const mediaId = ids[index]!
      const result = await ingestImage({
        mediaId,
        bytes: new Uint8Array(readFileSync(join(dir, file))),
        declaredMime: file.endsWith('.webp') ? 'image/webp' : null,
        declaredName: file,
      })
      const values = {
        objectKey: result.objectKey,
        mimeType: result.mimeType,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
        alt: row.name,
        credit: 'Bali Trips',
      }
      await db
        .insert(media)
        .values({ id: mediaId, ...values })
        .onConflictDoUpdate({
          target: media.id,
          set: { ...values, deletedAt: null, updatedAt: new Date() },
        })
    }
    await db.transaction(async (tx) => {
      await tx.delete(activityImages).where(eq(activityImages.activityId, row.id))
      await tx
        .insert(activityImages)
        .values(ids.map((mediaId, index) => ({ activityId: row.id, mediaId, sortOrder: index })))
      await tx
        .update(activities)
        .set({ heroImageId: ids[0] ?? null, updatedAt: new Date() })
        .where(eq(activities.id, row.id))
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'activity.update',
          entityType: 'activity',
          entityId: row.id,
          before: { heroImageId: row.heroImageId, gallery: gallery.map((g) => g.mediaId) },
          after: { heroImageId: ids[0] ?? null, gallery: ids, source: 'data-job' },
        },
        tx,
      )
    })
  }
}

/**
 * Step 4: the import creates new activities as drafts awaiting review. The
 * owner asked for this one live, with prices from the signed agreement, so it
 * is published here — through the same checklist as Studio's «publish».
 */
async function publishNew(): Promise<void> {
  const row = await liveActivity(HORSE)
  if (!row || isPublicStatus(row.status)) return
  log(`publishing ${HORSE} (was ${row.status})`)
  if (dryRun) return
  try {
    await db.transaction(async (tx) => {
      await tx.update(activities).set({ needsReview: false }).where(eq(activities.id, row.id))
      await assertPublishable(tx, row.id, t)
      await tx
        .update(activities)
        .set({ status: 'published', publishedAt: row.publishedAt ?? new Date() })
        .where(eq(activities.id, row.id))
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'activity.publish',
          entityType: 'activity',
          entityId: row.id,
          before: { status: row.status, needsReview: row.needsReview },
          after: { status: 'published', needsReview: false, source: 'data-job' },
        },
        tx,
      )
    })
  } catch (error) {
    log(`  left as a draft: ${error instanceof Error ? error.message : String(error)}`)
  }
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
    log(dryRun ? 'DRY RUN — nothing is written' : 'starting')
    await importSheet()
    await fillIndonesian()
    await attachPhotos()
    await publishNew()
    if (dryRun) return 0
    const done = []
    for (const slug of SLUGS) {
      const row = await liveActivity(slug)
      if (!row) throw new Error(`${slug} is missing after the import — will retry next deploy`)
      done.push({ slug, status: row.status, priceMinor: row.priceMinor })
    }
    await db.insert(siteSettings).values({
      key: MARKER,
      value: { doneAt: new Date().toISOString(), activities: done },
    })
    log(`done: ${done.map((d) => `${d.slug} (${d.status})`).join(', ')}`)
    return 0
  } finally {
    await lockConn`select pg_advisory_unlock(${LOCK_KEY})`
    await lockConn.end()
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('[partner-activities] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
