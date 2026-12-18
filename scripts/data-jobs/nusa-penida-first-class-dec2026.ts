/**
 * One-time data job (owner, 18 Dec 2026): the First Class Nusa Penida day —
 * the partner's newest yacht, max 14 guests — sold as a package INSIDE
 * «Nusa Penida Island Tour», not as an activity of its own.
 *
 * The package carries its own photos (`activity_tiers.gallery_ids`, migration
 * 0071): choosing it on the activity page swaps the page gallery for the
 * yacht's, next to its own price, duration, programme and inclusions.
 *
 *   SAR 682 a person until 31 Mar 2027 · SAR 749 from 1 Apr to 30 Sep 2027
 *   (the price list agreed with the partner + the owner's margin).
 *
 * Children pay the adult price until the partner confirms a child rate.
 * Everything is editable in Studio → Activities → packages; the photos are
 * ordinary media-library rows.
 *
 * SAFETY (same pattern as photographer-dec2026.ts): runs once (marker row),
 * advisory lock, audit row, never fails the deploy. A package with this key
 * already on the activity is left alone. If the activity is not there the job
 * stops without a marker and tries again on the next deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/nusa-penida-first-class-dec2026.ts [--dry-run] [--strict] [--slug=…]
 */

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { and, eq, isNull, max } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import { ingestImage } from '@/app/(admin)/_lib/image/pipeline'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, activityTiers, media, siteSettings, tierSeasonalPrices } from '@/db/schema'

export const MARKER = 'datajob.nusa-penida-first-class-2026-12'
export const TIER_KEY = 'first-class'
const LOCK_KEY = 2026121802

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const SLUG =
  argv.find((a) => a.startsWith('--slug='))?.slice('--slug='.length) ?? 'nusa-penida-island-tour'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PHOTOS = join(root, 'data/jobs/nusa-penida-first-class-2026-12/photos')
const log = (...parts: unknown[]) => console.log('[nusa-penida-first-class]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: nusa penida first class',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

const L = (ar: string, en: string, id: string) => ({ ar, en, id })

const PRICE_MINOR = 68200
const SEASON = { from: '2027-04-01', to: '2027-09-30', priceMinor: 74900, label: 'Apr–Sep 2027' }

const NAME = L(
  'الدرجة الأولى – يخت فاخر بمجموعة صغيرة',
  'First Class – Small-Group Yacht',
  'First Class – Yacht Grup Kecil',
)

const CONTENT = {
  tagline: L(
    'أحدث يخت في الأسطول وبرنامج أهدأ، بحد أقصى 14 ضيفًا',
    'The newest yacht in the fleet and an easier pace, 14 guests at most',
    'Yacht terbaru di armada dengan tempo lebih santai, maksimal 14 tamu',
  ),
  badgeLabel: L('الدرجة الأولى', 'First Class', 'First Class'),
  duration: L(
    'حوالي 10 ساعات، من 08:30 إلى 18:30',
    'About 10 hours, 08:30 to 18:30',
    'Sekitar 10 jam, 08.30–18.30',
  ),
  description: L(
    'يوم كامل في نوسا بينيدا على يخت جديد من الدرجة الأولى مع مجموعة صغيرة لا تتجاوز 14 ضيفًا. نفس المحطات المميزة، لكن براحة أعلى ووتيرة أهدأ: سنوركلينج في موقعين، غداء في نادٍ شاطئي، إطلالة كيلينغكينغ بالسيارة، ثم السباحة مع أسماك المانتا قبل العودة وقت الغروب.',
    'A full day in Nusa Penida on a new first-class yacht with a small group of 14 guests at most. The same highlights at an easier pace and with more comfort: snorkelling at two spots, lunch at a beach club, the Kelingking viewpoint by car, then swimming with manta rays before cruising back around sunset.',
    'Sehari penuh di Nusa Penida dengan yacht first class baru bersama grup kecil, maksimal 14 tamu. Sorotan yang sama dengan tempo lebih santai dan lebih nyaman: snorkeling di dua titik, makan siang di beach club, tebing Kelingking dengan mobil, lalu berenang bersama pari manta sebelum kembali menjelang matahari terbenam.',
  ),
  features: [
    L('السعر للشخص', 'Price per person', 'Harga per orang'),
    L('يخت جديد', 'New yacht', 'Yacht baru'),
    L('14 ضيفًا كحد أقصى', '14 guests max', 'Maks. 14 tamu'),
    L('مصوّر مرافق', 'Photographer on board', 'Fotografer ikut serta'),
  ],
  includes: [
    L(
      'رحلة باليخت ذهابًا وعودة من سيرانغان',
      'Return yacht trip from Serangan',
      'Perjalanan yacht pulang-pergi dari Serangan',
    ),
    L(
      'سنوركلينج في موقعين مع المعدات',
      'Snorkelling at two spots, equipment included',
      'Snorkeling di dua titik, termasuk peralatan',
    ),
    L('السباحة مع أسماك المانتا', 'Swimming with manta rays', 'Berenang bersama pari manta'),
    L(
      'غداء في نادٍ شاطئي في نوسا بينيدا',
      'Lunch at a beach club in Nusa Penida',
      'Makan siang di beach club di Nusa Penida',
    ),
    L(
      'جولة بالسيارة إلى إطلالة كيلينغكينغ',
      'Car tour to the Kelingking viewpoint',
      'Tur mobil ke tebing Kelingking',
    ),
    L(
      'مصوّر محترف يرافق الرحلة',
      'A professional photographer on the trip',
      'Fotografer profesional selama perjalanan',
    ),
    L(
      'تذاكر الدخول والمناشف ومياه الشرب والتأمين',
      'Entrance tickets, towels, drinking water and insurance',
      'Tiket masuk, handuk, air minum, dan asuransi',
    ),
    L(
      'صالة استقبال قبل الانطلاق مع دُش بعد العودة',
      'Departure lounge, with showers on return',
      'Lounge keberangkatan, dengan shower saat kembali',
    ),
  ],
  excludes: [
    L(
      'النقل من الفندق إلى سيرانغان والعودة',
      'Transfer between your hotel and Serangan',
      'Transfer antara hotel dan Serangan',
    ),
    L('المصاريف الشخصية', 'Personal expenses', 'Pengeluaran pribadi'),
  ],
  details: [
    L(
      '08:30 الوصول وتسجيل الحضور في صالة الاستقبال في سيرانغان',
      '08:30 Check-in at the departure lounge in Serangan',
      '08.30 Check-in di lounge keberangkatan di Serangan',
    ),
    L('09:00 الانطلاق من الرصيف', '09:00 Departure from the pier', '09.00 Berangkat dari dermaga'),
    L(
      '09:30 سنوركلينج في موقعين',
      '09:30 Snorkelling at two spots',
      '09.30 Snorkeling di dua titik',
    ),
    L(
      '12:30 غداء في النادي الشاطئي',
      '12:30 Lunch at the beach club',
      '12.30 Makan siang di beach club',
    ),
    L(
      '14:00 إطلالة كيلينغكينغ بالسيارة',
      '14:00 Kelingking viewpoint by car',
      '14.00 Tebing Kelingking dengan mobil',
    ),
    L(
      '16:30 السباحة مع أسماك المانتا',
      '16:30 Swimming with manta rays',
      '16.30 Berenang bersama pari manta',
    ),
    L(
      '17:30 توقف للتصوير وقت الغروب',
      '17:30 Golden-hour photo stop',
      '17.30 Berhenti untuk foto saat senja',
    ),
    L('18:30 العودة إلى سيرانغان', '18:30 Back in Serangan', '18.30 Kembali di Serangan'),
  ],
  notes: [
    L(
      'نقطة اللقاء: صالة الاستقبال في سيرانغان، دينباسار، الساعة 08:30',
      'Meeting point: the departure lounge in Serangan, Denpasar, at 08:30',
      'Titik temu: lounge keberangkatan di Serangan, Denpasar, pukul 08.30',
    ),
    L(
      'عند الإلغاء بسبب الطقس يُعاد المبلغ كاملًا أو يُغيَّر الموعد مجانًا',
      'If the trip is cancelled because of the weather you get a full refund or a free change of date',
      'Jika perjalanan dibatalkan karena cuaca, dana dikembalikan penuh atau tanggal diganti gratis',
    ),
    L(
      'السعر من 1 أبريل إلى 30 سبتمبر 2027: 749 ريالًا للشخص',
      'From 1 April to 30 September 2027 the price is SAR 749 a person',
      'Dari 1 April sampai 30 September 2027 harganya SAR 749 per orang',
    ),
  ],
}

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

async function run(): Promise<string> {
  const [activity] = await db
    .select({ id: activities.id, currency: activities.currency })
    .from(activities)
    .where(and(eq(activities.slug, SLUG), isNull(activities.deletedAt)))
    .limit(1)
  if (!activity) throw new Error(`activity ${SLUG} not found — will retry next deploy`)
  if (activity.currency !== 'SAR') {
    throw new Error(`activity ${SLUG} is priced in ${activity.currency}, not SAR — nothing added`)
  }
  const existing = await db
    .select({ id: activityTiers.id })
    .from(activityTiers)
    .where(and(eq(activityTiers.activityId, activity.id), eq(activityTiers.key, TIER_KEY)))
  if (existing.length > 0) return `package ${TIER_KEY} already on ${SLUG} — kept`

  const files = readdirSync(PHOTOS)
    .filter((f) => /\.(webp|jpe?g|png)$/i.test(f))
    .sort()
  const summary = `package ${TIER_KEY} on ${SLUG}: SAR ${PRICE_MINOR / 100} a person, ${files.length} photos`
  if (dryRun) return `would add: ${summary}`

  const ids: string[] = []
  for (const file of files) {
    const mediaId = stableId(`${SLUG}/${TIER_KEY}/${file}`)
    const result = await ingestImage({
      mediaId,
      bytes: new Uint8Array(readFileSync(join(PHOTOS, file))),
      declaredMime: null,
      declaredName: file,
    })
    const values = {
      objectKey: result.objectKey,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      bytes: result.bytes,
      alt: NAME,
      credit: 'Bali Trips',
    }
    await db
      .insert(media)
      .values({ id: mediaId, ...values })
      .onConflictDoUpdate({
        target: media.id,
        set: { ...values, deletedAt: null, updatedAt: new Date() },
      })
    ids.push(mediaId)
  }

  await db.transaction(async (tx) => {
    const [last] = await tx
      .select({ value: max(activityTiers.sortOrder) })
      .from(activityTiers)
      .where(eq(activityTiers.activityId, activity.id))
    const [tier] = await tx
      .insert(activityTiers)
      .values({
        activityId: activity.id,
        key: TIER_KEY,
        name: NAME,
        ...CONTENT,
        badgeColor: 'ink',
        priceMinor: PRICE_MINOR,
        currency: 'SAR',
        pricingMode: 'per_person',
        maxGuests: 14,
        minGuests: 1,
        imageId: ids[0] ?? null,
        galleryIds: ids,
        status: 'published',
        sortOrder: (last?.value ?? 0) + 1,
      })
      .returning({ id: activityTiers.id })
    if (!tier) throw new Error('insert returned no row')
    await tx.insert(tierSeasonalPrices).values({
      tierId: tier.id,
      fromDate: SEASON.from,
      toDate: SEASON.to,
      priceMinor: SEASON.priceMinor,
      label: SEASON.label,
    })
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'activity.update',
        entityType: 'activity',
        entityId: activity.id,
        before: null,
        after: {
          addedPackage: TIER_KEY,
          priceMinor: PRICE_MINOR,
          season: SEASON,
          gallery: ids,
          source: 'data-job',
        },
      },
      tx,
    )
  })
  return `added: ${summary}`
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
    console.error(
      '[nusa-penida-first-class] FAILED:',
      error instanceof Error ? error.message : error,
    )
    process.exit(strict ? 1 : 0)
  })
