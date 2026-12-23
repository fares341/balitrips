/**
 * One-time data job (owner, 23 Dec 2026): the First Class yacht day leaves
 * «Nusa Penida Island Tour» and becomes an activity of its own, «Nusa Penida
 * Luxury Yacht Day». The ordinary page keeps its ordinary packages and shows
 * a banner to the new page above them (`activities.promo_activity_id`,
 * migration 0072).
 *
 * What it does, in one transaction:
 *  - a new activity, cloned from the Nusa Penida one (categories, region,
 *    tags, operator, booking rules, policies, FAQ) and filled from the yacht
 *    package: name, lines, description, inclusions, notes, duration, 08:30
 *    start, 14 guests, the yacht photos as its gallery and hero;
 *  - the yacht package copied onto it, with its seasonal price and its
 *    supplier offers (the activity's own offers when the package has none);
 *  - its map pin, cloned from the Nusa Penida pin;
 *  - the yacht package on the old page turned to draft — never deleted, so
 *    carts and orders that point at it stay intact;
 *  - the old page's banner pointed at the new one, and the new page's back.
 *
 * Rating and reviews stay with the old page. Everything is editable in Studio
 * afterwards (the banner: Activities → Nusa Penida → «Banner to another
 * activity»).
 *
 * SAFETY (same pattern as nusa-penida-first-class-dec2026.ts): runs once
 * (marker row), advisory lock, audit row, never fails the deploy. If the new
 * slug exists the job only records the marker. If the old activity or the
 * yacht package is not there yet it stops without a marker and tries again
 * on the next deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/nusa-penida-luxury-split-dec2026.ts [--dry-run] [--strict] [--slug=…]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'

export const MARKER = 'datajob.nusa-penida-luxury-split-2026-12'
export const NEW_SLUG = 'nusa-penida-luxury-yacht'
const TIER_KEY = 'first-class'
const LOCK_KEY = 2026122301

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const SLUG =
  argv.find((a) => a.startsWith('--slug='))?.slice('--slug='.length) ?? 'nusa-penida-island-tour'

const log = (...parts: unknown[]) => console.log('[nusa-penida-luxury-split]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: nusa penida luxury split',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const L = (ar: string, en: string, id: string) => ({ ar, en, id })

const NAME = L(
  'رحلة نوسا بينيدا الفاخرة باليخت',
  'Nusa Penida Luxury Yacht Day',
  'Nusa Penida dengan Yacht Mewah',
)
const AREA = L('نوسا بينيدا – بالي', 'Nusa Penida – Bali', 'Nusa Penida – Bali')
const MEETING = L(
  'صالة الاستقبال في سيرانغان، دينباسار',
  'The departure lounge in Serangan, Denpasar',
  'Lounge keberangkatan di Serangan, Denpasar',
)
const MEETING_TIME = L(
  'الوصول وتسجيل الحضور الساعة 08:30',
  'Arrive and check in at 08:30',
  'Datang dan check-in pukul 08.30',
)

type Sql = postgres.Sql

async function markerExists(sql: Sql): Promise<boolean> {
  const rows = await sql`select 1 from site_settings where key = ${MARKER}`
  return rows.length > 0
}

async function run(sql: Sql): Promise<{ result: string; id: string | null }> {
  const [old] = await sql<{ id: string; sort_order: number }[]>`
    select id, sort_order from activities where slug = ${SLUG} and deleted_at is null limit 1`
  if (!old) throw new Error(`activity ${SLUG} not found — will retry next deploy`)
  const [already] = await sql<{ id: string }[]>`select id from activities where slug = ${NEW_SLUG}`
  if (already) return { result: `activity ${NEW_SLUG} already exists — kept`, id: null }
  const [tier] = await sql<
    {
      id: string
      tagline: unknown
      description: unknown
      features: unknown
      includes: unknown
      excludes: unknown
      notes: unknown
      duration: unknown
      image_id: string | null
      gallery_ids: string[] | null
      price_minor: number | null
      max_guests: number | null
    }[]
  >`select id, tagline, description, features, includes, excludes, notes, duration,
           image_id, gallery_ids, price_minor, max_guests
      from activity_tiers where activity_id = ${old.id} and key = ${TIER_KEY} limit 1`
  if (!tier) throw new Error(`package ${TIER_KEY} not on ${SLUG} — will retry next deploy`)
  const gallery = (tier.gallery_ids ?? []).filter((id) => typeof id === 'string')
  const summary = `${NEW_SLUG} from ${SLUG}/${TIER_KEY}: ${gallery.length} photos, SAR ${(tier.price_minor ?? 0) / 100}`
  if (dryRun) return { result: `would create: ${summary}`, id: null }

  // The package's «Price per person» chip is not a highlight of the day.
  const features = Array.isArray(tier.features) ? (tier.features as { en?: string }[]) : []
  const highlights = features.filter((f) => !/price/i.test(f.en ?? ''))
  // The first note is the meeting point, now a field of its own.
  const notes = Array.isArray(tier.notes) ? (tier.notes as { en?: string }[]) : []
  const importantNotes = notes.filter((n) => !/^meeting point/i.test(n.en ?? ''))

  const overrides = {
    slug: NEW_SLUG,
    legacy_id: null,
    name: NAME,
    area: AREA,
    headline: tier.tagline,
    short_description: tier.tagline,
    description: tier.description,
    duration: tier.duration,
    included: tier.includes,
    excluded: tier.excludes,
    highlights,
    important_notes: importantNotes,
    meeting_point: MEETING,
    meeting_time_note: MEETING_TIME,
    meeting_lat: null,
    meeting_lng: null,
    meeting_map_url: null,
    time_slots: ['08:30'],
    max_guests: tier.max_guests ?? 14,
    min_guests: 1,
    price_minor: tier.price_minor,
    hero_image_id: tier.image_id ?? gallery[0] ?? null,
    mobile_hero_image_id: null,
    video_url: null,
    rating: null,
    review_count: 0,
    is_featured: false,
    is_most_popular: false,
    show_on_home: false,
    // Its banner points back at the ordinary day.
    promo_activity_id: old.id,
    sort_order: old.sort_order + 1,
  }

  return await sql.begin(async (tx) => {
    const [made] = await tx<{ id: string }[]>`
      insert into activities
      select (jsonb_populate_record(
        null::activities,
        to_jsonb(a) || ${tx.json(overrides as never)}::jsonb
          || jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'updated_at', now(),
                                'published_at', now())
      )).*
      from activities a where a.id = ${old.id}
      returning id`
    if (!made) throw new Error('activity insert returned no row')
    const newId = made.id

    await tx`insert into activity_categories (activity_id, category_id)
             select ${newId}, category_id from activity_categories where activity_id = ${old.id}
             on conflict do nothing`
    await tx`insert into activity_tags (activity_id, tag_id)
             select ${newId}, tag_id from activity_tags where activity_id = ${old.id}
             on conflict do nothing`
    await tx`insert into activity_operators
             select (jsonb_populate_record(null::activity_operators,
                     to_jsonb(o) || jsonb_build_object('activity_id', ${newId}::uuid))).*
             from activity_operators o where o.activity_id = ${old.id}
             on conflict do nothing`
    for (const [index, mediaId] of gallery.entries()) {
      await tx`insert into activity_images (activity_id, media_id, sort_order)
               values (${newId}, ${mediaId}, ${index}) on conflict do nothing`
    }

    const [newTier] = await tx<{ id: string }[]>`
      insert into activity_tiers
      select (jsonb_populate_record(null::activity_tiers,
              to_jsonb(t) || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${newId}::uuid,
                                                'sort_order', 0, 'is_popular', true,
                                                'created_at', now(), 'updated_at', now()))).*
      from activity_tiers t where t.id = ${tier.id}
      returning id`
    if (!newTier) throw new Error('package insert returned no row')
    await tx`insert into tier_seasonal_prices
             select (jsonb_populate_record(null::tier_seasonal_prices,
                     to_jsonb(s) || jsonb_build_object('id', gen_random_uuid(), 'tier_id', ${newTier.id}::uuid))).*
             from tier_seasonal_prices s where s.tier_id = ${tier.id}`

    const own = await tx`select 1 from activity_supplier_offers where tier_id = ${tier.id}`
    if (own.length > 0) {
      await tx`insert into activity_supplier_offers
               select (jsonb_populate_record(null::activity_supplier_offers,
                       to_jsonb(o) || jsonb_build_object('id', gen_random_uuid(),
                         'activity_id', ${newId}::uuid, 'tier_id', ${newTier.id}::uuid))).*
               from activity_supplier_offers o where o.tier_id = ${tier.id}`
    } else {
      await tx`insert into activity_supplier_offers
               select (jsonb_populate_record(null::activity_supplier_offers,
                       to_jsonb(o) || jsonb_build_object('id', gen_random_uuid(),
                         'activity_id', ${newId}::uuid))).*
               from activity_supplier_offers o
               where o.activity_id = ${old.id} and o.tier_id is null`
    }

    const pins = await tx<{ id: string }[]>`
      select id from map_places where activity_id = ${old.id} and deleted_at is null
      order by created_at limit 1`
    if (pins[0]) {
      await tx`insert into map_places
               select (jsonb_populate_record(null::map_places,
                       to_jsonb(p) || ${tx.json({ slug: NEW_SLUG, name: NAME } as never)}::jsonb
                       || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${newId}::uuid,
                                             'created_at', now(), 'updated_at', now()))).*
               from map_places p where p.id = ${pins[0].id}
               on conflict (slug) do nothing`
    }

    await tx`update activity_tiers set status = 'draft', updated_at = now() where id = ${tier.id}`
    await tx`update activities set promo_activity_id = ${newId}, updated_at = now()
             where id = ${old.id}`
    return { result: `created: ${summary}`, id: newId }
  })
}

async function main(): Promise<number> {
  const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1 })
  try {
    if (await markerExists(sql)) {
      log(`already done (${MARKER}) — nothing to do`)
      return 0
    }
    const [lock] = await sql<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_KEY}) as ok`
    if (!lock?.ok) {
      log('another run holds the lock — skipping')
      return 0
    }
    try {
      if (await markerExists(sql)) return 0
      const { result, id } = await run(sql)
      log(result)
      if (dryRun) return 0
      if (id !== null) {
        await writeAudit({
          actor: SYSTEM,
          action: 'activity.create',
          entityType: 'activity',
          entityId: id,
          before: null,
          after: { slug: NEW_SLUG, from: `${SLUG}/${TIER_KEY}`, result, source: 'data-job' },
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
      '[nusa-penida-luxury-split] FAILED:',
      error instanceof Error ? error.message : error,
    )
    process.exit(strict ? 1 : 0)
  })
