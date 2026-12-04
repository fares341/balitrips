/**
 * One-time data job (owner, 4 Dec 2026): cars with a driver on the activity
 * page. Seeds what the owner sent («سواقين بالي» + the Alkhder price sheet):
 *
 *  - Alkhder day cars (10 hours), SAR, +10%: standard (Avanza / Xenia),
 *    Alphard 2020–2022, Alphard hybrid — by the sheet's areas;
 *  - Marvia classic car by the hour (2 / 4 / 8), IDR, +15%, overtime
 *    IDR 500,000 (per half hour; per hour on 8 hours);
 *  - the Hiace minibus (up to 11), «coming soon» until its price arrives;
 *  - Studio → Transport: on, IDR 4,800 per riyal (market ≈ 4,816);
 *  - each activity's transport zone, from its name and region, where none
 *    is set. Island trips (Nusa Penida, Gili…) get none: no car.
 *
 * Everything here is editable in Studio → Transport and on each activity.
 * A car already in the table (same key) is left alone.
 *
 * SAFETY (same pattern as whatsapp-number-dec2026.ts): runs once (marker
 * row), advisory lock, one transaction, audit rows, never fails the deploy,
 * runs before `next build` so the prerendered pages offer the cars.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/transport-dec2026.ts [--dry-run] [--strict]
 */

import { eq, isNull } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, regions, siteSettings, transportVehicles } from '@/db/schema'
import { DEFAULT_IDR_PER_SAR } from '@/lib/transport/price'

export const MARKER = 'datajob.transport-2026-12'
const LOCK_KEY = 2026120404

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[transport]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: transport',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

/** Riyals → halalas, the same price for several zones. */
const sar = (zones: Record<string, number>) =>
  Object.fromEntries(Object.entries(zones).map(([z, v]) => [z, { '0': v * 100 }]))
const day = (
  central: number,
  north: number,
  gitgit: number,
  twin: number,
  kinta: number,
  batur: number,
) =>
  sar({
    south: central,
    kuta: central,
    ubud: central,
    north,
    gitgit,
    twinlake: twin,
    kintamani: kinta,
    batur,
  })
/** Rupiah → minor, by hours. */
const idr = (h2: number, h4: number, h8: number) => ({
  '2': h2 * 100,
  '4': h4 * 100,
  '8': h8 * 100,
})
const c1 = idr(2_250_000, 3_150_000, 4_050_000)
const c3 = idr(2_475_000, 3_375_000, 4_275_000)
const c4 = idr(2_700_000, 3_825_000, 4_725_000)

const CARS = [
  {
    key: 'standard',
    name: {
      ar: 'عادية — أفانزا / زينيا',
      en: 'Standard — Avanza / Xenia',
      id: 'Standar — Avanza / Xenia',
    },
    imageUrl: '/transport/standard.webp',
    capacity: 5,
    pricing: 'day',
    status: 'active',
    costCurrency: 'SAR',
    markupPct: 10,
    costs: day(125, 150, 188, 175, 156, 175),
    overtimeCostMinor: null,
    sortOrder: 0,
  },
  {
    key: 'alphard',
    name: { ar: 'ألفارد 2020–2022', en: 'Alphard 2020–2022', id: 'Alphard 2020–2022' },
    imageUrl: '/transport/alphard.webp',
    capacity: 6,
    pricing: 'day',
    status: 'active',
    costCurrency: 'SAR',
    markupPct: 10,
    costs: day(675, 675, 750, 750, 725, 725),
    overtimeCostMinor: null,
    sortOrder: 1,
  },
  {
    key: 'alphard-hybrid',
    name: { ar: 'ألفارد هايبرد الجديدة', en: 'New Alphard hybrid', id: 'Alphard hybrid baru' },
    imageUrl: '/transport/alphard-hybrid.webp',
    capacity: 6,
    pricing: 'day',
    status: 'active',
    costCurrency: 'SAR',
    markupPct: 10,
    costs: day(950, 950, 1075, 1075, 1025, 1025),
    overtimeCostMinor: null,
    sortOrder: 2,
  },
  {
    key: 'classic',
    name: {
      ar: 'كلاسيكية للتصوير — مارفيا',
      en: 'Classic car — Marvia',
      id: 'Mobil klasik — Marvia',
    },
    imageUrl: '/transport/classic.webp',
    capacity: 2,
    pricing: 'hours',
    status: 'active',
    costCurrency: 'IDR',
    markupPct: 15,
    costs: {
      south: c1,
      kuta: c1,
      ubud: c3,
      north: c4,
      gitgit: c4,
      twinlake: c4,
      kintamani: c4,
      batur: c4,
    },
    overtimeCostMinor: 500_000 * 100,
    sortOrder: 3,
  },
  {
    key: 'hiace',
    name: { ar: 'هايس — ميني باص', en: 'Hiace minibus', id: 'Hiace minibus' },
    imageUrl: '/transport/hiace.webp',
    capacity: 11,
    pricing: 'day',
    status: 'soon',
    costCurrency: 'SAR',
    markupPct: 10,
    costs: {},
    overtimeCostMinor: null,
    sortOrder: 4,
  },
] as const

/** An activity's zone from its slug, then its region; null = no car (islands). */
export function zoneFor(slug: string, region: string | null): string | null {
  const s = slug.toLowerCase()
  const has = (...words: string[]) => words.some((w) => s.includes(w))
  if (has('nusa-penida', 'penida', 'lembongan', 'ceningan', 'gili', 'lombok', 'menjangan'))
    return null
  if (has('batur')) return 'batur'
  if (has('kintamani')) return 'kintamani'
  if (has('gitgit', 'git-git', 'aling')) return 'gitgit'
  if (has('buyan', 'tamblingan', 'twin-lake', 'banyumala')) return 'twinlake'
  if (
    has(
      'bedugul',
      'ulun-danu',
      'tegalalang',
      'karangasem',
      'padang-bai',
      'lempuyang',
      'sekumpul',
      'tirta-gangga',
      'amed',
    )
  )
    return 'north'
  if (
    has(
      'uluwatu',
      'nusa-dua',
      'jimbaran',
      'tanjung',
      'benoa',
      'samabe',
      'pandawa',
      'melasti',
      'padang-padang',
    )
  )
    return 'south'
  if (has('kuta', 'seminyak', 'legian', 'sanur', 'denpasar', 'waterbom')) return 'kuta'
  if (has('ubud', 'canggu', 'tanah-lot', 'tabanan', 'gianyar', 'mas-')) return 'ubud'
  switch (region) {
    case 'south':
      return 'south'
    case 'central':
      return 'ubud'
    case 'east':
    case 'north':
    case 'west':
      return 'north'
    default:
      return null
  }
}

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

async function run(): Promise<string> {
  const existing = new Set(
    (await db.select({ key: transportVehicles.key }).from(transportVehicles)).map((r) => r.key),
  )
  const newCars = CARS.filter((c) => !existing.has(c.key))
  const acts = await db
    .select({ id: activities.id, slug: activities.slug, region: regions.key })
    .from(activities)
    .leftJoin(regions, eq(regions.id, activities.regionId))
    .where(isNull(activities.transportZone))
  const zoned = acts
    .map((a) => ({ ...a, zone: zoneFor(a.slug, a.region) }))
    .filter((a): a is typeof a & { zone: string } => a.zone !== null)
  const [setting] = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, 'transport'))
  const summary =
    `cars +${newCars.length} (${newCars.map((c) => c.key).join(', ') || '—'}); ` +
    `zones ${zoned.length}/${acts.length} (${zoned.map((a) => `${a.slug}=${a.zone}`).join(', ') || '—'}); ` +
    `setting ${setting ? 'kept' : `new (IDR ${DEFAULT_IDR_PER_SAR}/SAR)`}`
  if (dryRun) return `would: ${summary}`

  await db.transaction(async (tx) => {
    for (const car of newCars) {
      const [row] = await tx
        .insert(transportVehicles)
        .values({ ...car, name: { ...car.name }, costs: JSON.parse(JSON.stringify(car.costs)) })
        .onConflictDoNothing({ target: transportVehicles.key })
        .returning({ id: transportVehicles.id })
      if (row) {
        await writeAudit(
          {
            actor: SYSTEM,
            action: 'transport.create',
            entityType: 'transport_vehicle',
            entityId: row.id,
            before: null,
            after: { key: car.key },
          },
          tx,
        )
      }
    }
    for (const a of zoned) {
      await tx.update(activities).set({ transportZone: a.zone }).where(eq(activities.id, a.id))
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'activity.update',
          entityType: 'activity',
          entityId: a.id,
          before: { transportZone: null },
          after: { transportZone: a.zone },
        },
        tx,
      )
    }
    if (!setting) {
      await tx
        .insert(siteSettings)
        .values({ key: 'transport', value: { enabled: true, idrPerSar: DEFAULT_IDR_PER_SAR } })
        .onConflictDoNothing({ target: siteSettings.key })
    }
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
      console.error('[transport] FAILED:', error instanceof Error ? error.message : error)
      process.exit(strict ? 1 : 0)
    })
}
