/**
 * One-time data job (owner, 23 Dec 2026 — «المهام الباقية على الموقع», tasks
 * 2 and 5):
 *
 *  - Nusa Penida luxury day: «قارب درجة أولى» instead of «يخت» in every shown
 *    text (name, lines, description, features, package, map pin) in Arabic,
 *    English and Indonesian. The address (slug) stays, so links keep working.
 *  - It joins «most requested» on the home page (show on home + most-popular
 *    badge) and moves to second place in the activities order, so it is in
 *    the first six.
 *  - Karangasem horse riding moves right under Sanur horse riding.
 *  - GWK «Statue summit tour»: an internal English note leaves its features.
 *  - Paintball «Gel Blaster 500»: an internal English note leaves its features.
 *  - Bali Zoo «Elephant Mud Fun»: the English height rule becomes a proper
 *    line in three languages, and the English name inside Arabic text becomes
 *    «مرح الفيلة في الطين».
 *
 * Each step finds its rows by slug and text and skips quietly when they are
 * not there or already changed. SAFETY: runs once (marker row), advisory lock,
 * one transaction, one audit row per changed row, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/site-tasks-dec2026.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { dropFromList, replaceInL, replaceInList, same, type Rules } from '@/lib/content/l-text'

const MARKER = 'datajob.site-tasks-2026-12-23'
const LOCK_KEY = 2026122303

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[site-tasks-dec2026]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: site tasks 23 Dec',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const ACTIVITY_TEXT = [
  'name',
  'area',
  'headline',
  'short_description',
  'description',
  'duration',
  'highlights',
  'included',
  'excluded',
  'important_notes',
  'faq',
  'meeting_point',
  'meeting_time_note',
  'what_to_bring',
  'suitable_for',
  'age_conditions',
  'cancellation_policy',
  'seo_title',
  'seo_description',
] as const
const TIER_TEXT = [
  'name',
  'tagline',
  'badge_label',
  'description',
  'duration',
  'features',
  'highlights',
  'details',
  'notes',
  'includes',
  'excludes',
] as const
const PLACE_TEXT = ['name', 'description', 'detailed_description', 'category', 'tags'] as const

/** «يخت» → «قارب درجة أولى» (owner via Mr. Saeed). Longest phrases first. */
const BOAT: Rules = {
  ar: [
    ['رحلة نوسا بينيدا الفاخرة باليخت', 'رحلة نوسا بينيدا الفاخرة بقارب الدرجة الأولى'],
    ['يخت جديد من الدرجة الأولى', 'قارب درجة أولى جديد'],
    ['يخت فاخر', 'قارب درجة أولى'],
    ['يخت جديد', 'قارب درجة أولى جديد'],
    ['أحدث يخت', 'أحدث قارب'],
    ['باليخت', 'بالقارب'],
    ['اليخت', 'القارب'],
    ['يخوت', 'قوارب'],
    ['يخت', 'قارب'],
  ],
  en: [
    ['Nusa Penida Luxury Yacht Day', 'Nusa Penida Luxury First-Class Boat Day'],
    ['first-class yacht', 'first-class boat'],
    ['Small-Group Yacht', 'Small-Group Boat'],
    ['New yacht', 'New first-class boat'],
    ['Yachts', 'Boats'],
    ['yachts', 'boats'],
    ['Yacht', 'Boat'],
    ['yacht', 'boat'],
  ],
  id: [
    ['Nusa Penida dengan Yacht Mewah', 'Nusa Penida dengan Kapal First Class'],
    ['yacht first class', 'kapal first class'],
    ['Yacht Grup Kecil', 'Kapal Grup Kecil'],
    ['Yacht baru', 'Kapal first class baru'],
    ['Yacht', 'Kapal'],
    ['yacht', 'kapal'],
  ],
}

const MUD_FUN: Rules = { ar: [['Elephant Mud Fun', 'مرح الفيلة في الطين']] }
const HEIGHT_RULE = {
  ar: 'حد أدنى للطول 120 سم بسعر البالغ، ولا يُسمح لمن هم أقل من 120 سم',
  en: 'Minimum height 120 cm at the adult price; under 120 cm not allowed',
  id: 'Tinggi minimal 120 cm dengan harga dewasa; di bawah 120 cm tidak diizinkan',
}

type Sql = postgres.Sql
type Tx = postgres.TransactionSql
type Row = Record<string, unknown> & { id: string }
type Change = { table: string; id: string; label: string; before: Row; after: Row }

const COLUMNS: Record<string, readonly string[]> = {
  activities: ACTIVITY_TEXT,
  activity_tiers: TIER_TEXT,
  map_places: PLACE_TEXT,
}

/** Applies `edit` to the text columns of a row; returns the change or null. */
function diff(
  table: string,
  row: Row,
  label: string,
  edit: (column: string, value: unknown) => unknown,
): Change | null {
  const before: Row = { id: row.id }
  const after: Row = { id: row.id }
  for (const column of COLUMNS[table] ?? []) {
    if (!(column in row)) continue
    const next = edit(column, row[column])
    if (!same(next, row[column])) {
      before[column] = row[column]
      after[column] = next
    }
  }
  return Object.keys(after).length > 1 ? { table, id: row.id, label, before, after } : null
}

async function rowsOf(sql: Sql | Tx, table: string, column: string, value: string): Promise<Row[]> {
  return (await sql`select * from ${sql(table)} where ${sql(column)} = ${value}`) as unknown as Row[]
}

async function activityId(sql: Sql | Tx, slug: string): Promise<string | null> {
  const [row] = await sql<
    { id: string }[]
  >`select id from activities where slug = ${slug} and deleted_at is null limit 1`
  return row?.id ?? null
}

const nameOf = (row: Row) => {
  const name = row.name as { en?: string; ar?: string } | null
  return name?.en ?? name?.ar ?? row.id
}

async function collect(sql: Sql | Tx): Promise<{ changes: Change[]; notes: string[] }> {
  const changes: Change[] = []
  const notes: string[] = []
  const push = (change: Change | null) => {
    if (change) changes.push(change)
  }

  // 1 — luxury day: boat, not yacht
  const lux = await activityId(sql, 'nusa-penida-luxury-yacht')
  if (lux) {
    for (const row of await rowsOf(sql, 'activities', 'id', lux))
      push(diff('activities', row, 'luxury day', (_c, v) => replaceInL(v, BOAT)))
    for (const row of await rowsOf(sql, 'activity_tiers', 'activity_id', lux))
      push(
        diff('activity_tiers', row, `luxury day / ${nameOf(row)}`, (_c, v) => replaceInL(v, BOAT)),
      )
    for (const row of await rowsOf(sql, 'map_places', 'activity_id', lux))
      push(diff('map_places', row, 'luxury day pin', (_c, v) => replaceInL(v, BOAT)))
  } else notes.push('luxury day not found')

  // 2 — GWK statue summit tour: internal note out of features
  const gwk = await activityId(sql, 'gwk-cultural-park-bali')
  if (gwk) {
    for (const row of await rowsOf(sql, 'activity_tiers', 'activity_id', gwk))
      push(
        diff('activity_tiers', row, `GWK / ${nameOf(row)}`, (c, v) =>
          c === 'features' || c === 'includes' || c === 'highlights'
            ? dropFromList(v, /source value was approximate/i)
            : v,
        ),
      )
  } else notes.push('GWK not found')

  // 3 — paintball gel blaster: internal note out of features
  const paint = await activityId(sql, 'jimbaran-paintball-bali')
  if (paint) {
    for (const row of await rowsOf(sql, 'activity_tiers', 'activity_id', paint))
      push(
        diff('activity_tiers', row, `paintball / ${nameOf(row)}`, (c, v) =>
          c === 'features' || c === 'includes' || c === 'highlights'
            ? dropFromList(v, /activity-level safety inclusions/i)
            : v,
        ),
      )
  } else notes.push('paintball not found')

  // 4 — Bali Zoo: height rule in three languages, Arabic name of Mud Fun
  const zoo = await activityId(sql, 'bali-zoo')
  if (zoo) {
    for (const row of await rowsOf(sql, 'activities', 'id', zoo))
      push(diff('activities', row, 'Bali Zoo', (_c, v) => replaceInL(v, MUD_FUN)))
    for (const row of await rowsOf(sql, 'activity_tiers', 'activity_id', zoo))
      push(
        diff('activity_tiers', row, `Bali Zoo / ${nameOf(row)}`, (c, v) => {
          const named = replaceInL(v, MUD_FUN)
          return c === 'features' || c === 'notes' || c === 'highlights'
            ? replaceInList(named, /under 120 cm not permitted/i, HEIGHT_RULE)
            : named
        }),
      )
  } else notes.push('Bali Zoo not found')

  return { changes, notes }
}

/** New order: luxury day second, Karangasem horses right under Sanur horses. */
async function reorder(sql: Sql | Tx): Promise<{ ids: string[]; note: string } | null> {
  const rows = await sql<{ id: string; slug: string; show_on_home: boolean }[]>`
    select id, slug, show_on_home from activities where deleted_at is null
    order by sort_order, created_at, id`
  const list = rows.map((r) => r.slug)
  const move = (slug: string, at: (l: string[]) => number) => {
    const from = list.indexOf(slug)
    if (from < 0) return false
    list.splice(from, 1)
    const to = at(list)
    if (to < 0) {
      list.splice(from, 0, slug)
      return false
    }
    list.splice(to, 0, slug)
    return true
  }
  const firstHome = rows.find((r) => r.show_on_home && r.slug !== 'nusa-penida-luxury-yacht')?.slug
  const a = move('nusa-penida-luxury-yacht', (l) => (firstHome ? l.indexOf(firstHome) + 1 : 1))
  const b = move('karangasem-beach-horse-riding', (l) => {
    const i = l.indexOf('sanur-horse-riding')
    return i < 0 ? -1 : i + 1
  })
  if (!a && !b) return null
  const bySlug = new Map(rows.map((r) => [r.slug, r.id]))
  return {
    ids: list.map((slug) => bySlug.get(slug) as string),
    note: `order: luxury after ${firstHome ?? '—'} (${a}), Karangasem under Sanur (${b})`,
  }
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
      const { changes, notes } = await collect(sql)
      const order = await reorder(sql)
      for (const c of changes)
        log(
          `${c.label}: ${Object.keys(c.after)
            .filter((k) => k !== 'id')
            .join(', ')}`,
        )
      notes.forEach((n) => log(n))
      if (order) log(order.note)
      if (dryRun) return 0

      await sql.begin(async (tx) => {
        for (const c of changes) {
          const set = Object.fromEntries(
            Object.entries(c.after)
              .filter(([k]) => k !== 'id')
              .map(([k, v]) => [k, tx.json(v as never)]),
          )
          await tx`update ${tx(c.table)} set ${tx(set)} where id = ${c.id}`
          await writeAudit({
            actor: SYSTEM,
            action:
              c.table === 'activities'
                ? 'activity.update'
                : c.table === 'activity_tiers'
                  ? 'activity_tier.update'
                  : 'map_place.update',
            entityType:
              c.table === 'activities'
                ? 'activity'
                : c.table === 'activity_tiers'
                  ? 'activity_tier'
                  : 'map_place',
            entityId: c.id,
            before: c.before,
            after: { ...c.after, source: 'data-job' },
          })
        }
        const lux = await activityId(tx, 'nusa-penida-luxury-yacht')
        if (lux) {
          await tx`update activities set show_on_home = true, is_most_popular = true, updated_at = now()
                   where id = ${lux} and (show_on_home is not true or is_most_popular is not true)`
        }
        if (order) {
          for (const [index, id] of order.ids.entries()) {
            await tx`update activities set sort_order = ${index} where id = ${id} and sort_order <> ${index}`
          }
        }
      })
      const result = `${changes.length} rows edited; ${order?.note ?? 'order unchanged'}; ${notes.join('; ') || 'all found'}`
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
    console.error('[site-tasks-dec2026] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
