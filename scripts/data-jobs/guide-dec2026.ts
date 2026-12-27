/**
 * One-time data job (owner, 24–26 Dec 2026: «تحميل الفعاليات اللي في الملف في
 * الموقع»): the site follows the approved price guide (30 activities).
 *
 *  1. Prices — 80 packages and 20 add-ons (`data/jobs/guide-2026-12/prices.json`,
 *     matched by id AND activity). A price that no longer reads what it did on
 *     26 Dec was edited in Studio since: it is left alone and logged.
 *  2. Nusa Penida: private car, per person, from two people.
 *  3. New packages on existing pages: jet ski tour, private boat on Telaga
 *     Waja, two balloon rides, two Kuber helicopter flights, three VW tours,
 *     two Bali Zoo packages, the 30-minute Sanur ride. The packages they
 *     replace become drafts (never deleted — orders keep pointing at them).
 *  4. Samabe: the beach dinner becomes an activity of its own.
 *  5. New activities: Bali Farm House, Waterbom, Alas Harum (photos beside the
 *     price file), with their map pins.
 *  6. Hidden until they have a supplier (owner, 24 Dec): Ulun Danu, GWK, AeroX,
 *     Island Golf — page kept, booking off, off every list and the map.
 *
 * SAFETY (same pattern as nusa-penida-luxury-split-dec2026.ts): runs once
 * (marker row), advisory lock, all database changes in one transaction, one
 * audit row, never fails the deploy. Photos are stored before the transaction
 * under stable ids, so a retry replaces them instead of adding copies.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/guide-dec2026.ts [--dry-run] [--strict]
 */

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import { ingestImage } from '@/app/(admin)/_lib/image/pipeline'
import type { AdminSession } from '@/app/(admin)/_lib/session'

export const MARKER = 'datajob.guide-2026-12'
const LOCK_KEY = 2026122601

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DATA = join(root, 'data/jobs/guide-2026-12')
const log = (...parts: unknown[]) => console.log('[guide-dec2026]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: price guide Dec 2026',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

type LText = { ar: string; en: string; id: string }
const L = (ar: string, en: string, id: string): LText => ({ ar, en, id })
type Sql = postgres.Sql
type Tx = postgres.TransactionSql

interface PriceRow {
  slug: string
  id: string
  name: string
  from: number
  to: number
  childFrom?: number | null
  childTo?: number | null
}
const PRICES = JSON.parse(readFileSync(join(DATA, 'prices.json'), 'utf8')) as {
  tiers: PriceRow[]
  addons: PriceRow[]
}

const PENIDA = 'nusa-penida-island-tour'
const SAMABE = 'samabe-romantic-dinner-bali'
const SAMABE_BEACH = 'samabe-private-beach-dinner'
const FARM = 'bali-farm-house'
const WATERBOM = 'waterbom-water-park-bali'
const ALAS = 'alas-harum-bali'
const HIDE = [
  'ulun-danu-beratan-bali',
  'gwk-cultural-park-bali',
  'aeroxspace-adventure-bali',
  'island-golf-canggu',
]

// --- Shared lines -----------------------------------------------------------

const HOTEL = L('النقل من الفندق', 'Hotel transfer', 'Antar-jemput hotel')
const PERSONAL = L('المصاريف الشخصية', 'Personal expenses', 'Pengeluaran pribadi')
const PRO_PHOTO = L('التصوير الاحترافي', 'Professional photography', 'Fotografi profesional')
const PRIVATE_CAR = L(
  'سيارة خاصة داخل الجزيرة',
  'Private car on the island',
  'Mobil pribadi di pulau',
)

interface NewTier {
  key: string
  name: LText
  price: number
  child?: number
  pricing: 'per_person' | 'per_group' | 'per_couple' | 'fixed'
  groupMax?: number
  min?: number
  max?: number
  popular?: boolean
  /** Shown before the packages already on the page. */
  first?: boolean
  features?: LText[]
  includes?: LText[]
  excludes?: LText[]
  notes?: LText[]
  duration?: LText
}

interface TierChange {
  slug: string
  /** Package ids that leave the page (status → draft). */
  draft?: string[]
  add: NewTier[]
}

const upTo = (n: number) => L(`حتى ${n} أشخاص`, `Up to ${n} people`, `Maksimal ${n} orang`)
const KUBER_NOTE = L(
  'نؤكد لك المسار والمدة قبل الرحلة',
  'We confirm the route and flight time before the trip',
  'Rute dan durasi dikonfirmasi sebelum penerbangan',
)
const HELI_IN = [
  L(
    'رحلة الهليكوبتر حسب المسار',
    'Helicopter flight on the chosen route',
    'Penerbangan helikopter sesuai rute',
  ),
  L('الطيار', 'Pilot', 'Pilot'),
  L(
    'تعليمات السلامة قبل الإقلاع',
    'Safety briefing before take-off',
    'Pengarahan keselamatan sebelum terbang',
  ),
]
const HELI_OUT = [
  HOTEL,
  PRO_PHOTO,
  L('المقعد الأمامي', 'Front seat', 'Kursi depan'),
  L('تجهيز المناسبات', 'Event set-up', 'Dekorasi acara'),
]
const BALLOON_IN = [
  L('جولة واحدة بالمنطاد', 'One balloon ride', 'Satu kali naik balon'),
  L(
    'جلسة تصوير وصورة مطبوعة',
    'Photo session and one printed photo',
    'Sesi foto dan satu foto cetak',
  ),
  L('التأمين من عمر 3 إلى 70 سنة', 'Insurance for ages 3 to 70', 'Asuransi usia 3–70 tahun'),
]
const BALLOON_OUT = [HOTEL, L('التصوير الإضافي', 'Extra photos', 'Foto tambahan'), PERSONAL]
const BALLOON_NOTES = [
  L(
    'الوزن الأقصى للشخصين معًا 150 كجم',
    'Maximum combined weight 150 kg for two people',
    'Berat maksimal dua orang 150 kg',
  ),
  L('الرحلة تعتمد على حالة الطقس', 'The ride depends on the weather', 'Tergantung cuaca'),
]
const VW_OUT = [
  L('مواقف السيارات وتذاكر الدخول', 'Parking and entry tickets', 'Parkir dan tiket masuk'),
  PERSONAL,
]
const VW_IN = [L('سائق', 'Driver', 'Sopir')]
const VW_IN_FULL = [L('سائق', 'Driver', 'Sopir'), L('الوقود', 'Fuel', 'Bahan bakar'), HOTEL]

const CHANGES: TierChange[] = [
  {
    slug: 'jet-ski-tanjung-benoa',
    add: [
      {
        key: 'private-tour-1h',
        name: L(
          'جولة جت سكي خاصة – ساعة',
          'Private jet ski tour – 1 hour',
          'Tur jet ski privat – 1 jam',
        ),
        price: 54600,
        pricing: 'fixed',
        // One jet ski: a guided ride carries one or two.
        max: 2,
        features: [
          L('ساعة كاملة', 'One full hour', 'Satu jam penuh'),
          L(
            'المسار يتأكد عند الحجز',
            'Route confirmed on booking',
            'Rute dikonfirmasi saat pemesanan',
          ),
        ],
        includes: [
          L('الجت سكي للمدة المحددة', 'Jet ski for the set time', 'Jet ski sesuai durasi'),
          L('معدات السلامة', 'Safety equipment', 'Perlengkapan keselamatan'),
        ],
        excludes: [
          HOTEL,
          L(
            'الصور والفيديو الاحترافي',
            'Professional photos and video',
            'Foto dan video profesional',
          ),
          PERSONAL,
        ],
        duration: L('ساعة', '1 hour', '1 jam'),
      },
    ],
  },
  {
    slug: 'telaga-waja-river-rafting-bali',
    add: [
      {
        key: 'private-boat',
        first: true,
        name: L('قارب تجديف خاص', 'Private rafting boat', 'Perahu arung jeram privat'),
        price: 7500,
        pricing: 'per_person',
        min: 2,
        max: 4,
        features: [
          L('من شخصين إلى 4 في القارب', '2 to 4 people per boat', '2–4 orang per perahu'),
          L(
            'من 09:00 وآخر رحلة 14:00',
            'From 09:00, last trip 14:00',
            'Mulai 09.00, terakhir 14.00',
          ),
        ],
        includes: [
          L(
            'تجديف بقارب خاص لمجموعتك',
            'Rafting in a private boat for your group',
            'Arung jeram dengan perahu privat',
          ),
        ],
        excludes: [
          L(
            'الغداء والحبل الطائر وجولة ATV',
            'Lunch, flying fox and ATV ride',
            'Makan siang, flying fox, dan ATV',
          ),
          HOTEL,
          PERSONAL,
        ],
      },
    ],
  },
  {
    slug: 'bali-zoo',
    add: [
      {
        key: 'admission-transfer-lunch',
        name: L(
          'الدخول + النقل والغداء',
          'Admission + transfer and lunch',
          'Tiket + antar-jemput dan makan siang',
        ),
        price: 18200,
        child: 12800,
        pricing: 'per_person',
        features: [
          L('النقل من الفندق والعودة', 'Return hotel transfer', 'Antar-jemput hotel'),
          L('الغداء', 'Lunch', 'Makan siang'),
          L(
            'كل ما في الدخول العام',
            'Everything in general admission',
            'Semua fasilitas tiket masuk',
          ),
        ],
        includes: [
          L('النقل من الفندق والعودة', 'Return hotel transfer', 'Antar-jemput hotel'),
          L('الغداء', 'Lunch', 'Makan siang'),
          L('دخول الحديقة', 'Zoo admission', 'Tiket masuk kebun binatang'),
        ],
        excludes: [PERSONAL],
        notes: [
          L(
            'النقل من كوتا وسيمينياك وجيمباران ونوسا دوا وسانور وأوبود',
            'Pick-up from Kuta, Seminyak, Jimbaran, Nusa Dua, Sanur and Ubud',
            'Penjemputan dari Kuta, Seminyak, Jimbaran, Nusa Dua, Sanur, dan Ubud',
          ),
        ],
      },
      {
        key: 'behind-the-scenes',
        name: L('خلف الكواليس', 'Behind the Scenes', 'Di Balik Layar'),
        price: 18600,
        child: 13200,
        pricing: 'per_person',
        features: [
          L(
            'جولة مع مرشد خلف الكواليس',
            'Guided behind-the-scenes tour',
            'Tur di balik layar dengan pemandu',
          ),
          L('وجبة خفيفة ومشروب', 'Snack and drink', 'Camilan dan minuman'),
          L('آخر دخول 15:00', 'Last entry 15:00', 'Masuk terakhir 15.00'),
        ],
        excludes: [HOTEL, PERSONAL],
      },
    ],
  },
  {
    slug: 'bali-balloon',
    draft: ['9f33d154', '27f882d6', 'd9958d8a', 'b4a7a6b5', '171fe060', 'e8f1cc29'],
    add: [
      {
        key: 'ride-only',
        name: L('ركوب المنطاد', 'Balloon ride', 'Naik balon udara'),
        price: 56200,
        pricing: 'per_couple',
        groupMax: 2,
        max: 2,
        features: [
          L('السعر لشخصين معًا', 'Price for two people', 'Harga untuk dua orang'),
          L('ارتفاع حتى 50 مترًا', 'Up to 50 metres high', 'Ketinggian hingga 50 meter'),
        ],
        includes: BALLOON_IN,
        excludes: BALLOON_OUT,
        notes: BALLOON_NOTES,
        duration: L('من 7 إلى 10 دقائق', '7 to 10 minutes', '7–10 menit'),
      },
      {
        key: 'sunset-tea',
        name: L(
          'المنطاد مع شاي الغروب',
          'Balloon ride with sunset tea',
          'Naik balon dan teh sore saat matahari terbenam',
        ),
        price: 77700,
        pricing: 'per_couple',
        groupMax: 2,
        max: 2,
        features: [
          L('السعر لشخصين معًا', 'Price for two people', 'Harga untuk dua orang'),
          L('من 17:30 إلى 19:00', 'From 17:30 to 19:00', 'Pukul 17.30–19.00'),
        ],
        includes: [
          ...BALLOON_IN,
          L('شاي العصر مع الغروب', 'Afternoon tea at sunset', 'Teh sore saat matahari terbenam'),
        ],
        excludes: BALLOON_OUT,
        notes: BALLOON_NOTES,
      },
    ],
  },
  {
    slug: 'fly-bali-helicopter-tour',
    // Shared, shared for two, family, private Bali discovery: no supplier yet.
    draft: ['31f21424', '880910e5', '3cfd2414', '4546aa5f'],
    add: [
      {
        key: 'kuber-heli-tour',
        name: L('جولة كوبر بالهليكوبتر', 'Kuber helicopter tour', 'Tur helikopter Kuber'),
        price: 640600,
        pricing: 'fixed',
        max: 4,
        features: [
          L('السعر للرحلة كاملة', 'Price for the whole flight', 'Harga per penerbangan'),
          upTo(4),
        ],
        includes: HELI_IN,
        excludes: HELI_OUT,
        notes: [KUBER_NOTE],
      },
      {
        key: 'kuber-heli-transfer',
        name: L(
          'التوصيل بالهليكوبتر – كوبر',
          'Helicopter transfer – Kuber',
          'Transfer helikopter – Kuber',
        ),
        price: 620700,
        pricing: 'fixed',
        max: 4,
        features: [
          L('السعر للرحلة كاملة', 'Price for the whole flight', 'Harga per penerbangan'),
          L(
            'نقطة الوصول تتأكد عند الحجز',
            'Landing point confirmed on booking',
            'Titik pendaratan dikonfirmasi saat pemesanan',
          ),
        ],
        includes: HELI_IN,
        excludes: HELI_OUT,
        notes: [KUBER_NOTE],
      },
    ],
  },
  {
    slug: 'classic-convertible-cars',
    draft: ['ffc8db2e'],
    add: [
      {
        key: 'vw-ubud-swing',
        name: L('جولة أوبود وأرجوحة بالي', 'Ubud and Bali Swing tour', 'Tur Ubud dan Bali Swing'),
        price: 20300,
        pricing: 'per_group',
        groupMax: 3,
        max: 3,
        features: [L('من 09:00 إلى 17:00', 'From 09:00 to 17:00', 'Pukul 09.00–17.00'), upTo(3)],
        includes: VW_IN,
        excludes: VW_OUT,
      },
      {
        key: 'vw-kintamani',
        name: L('جولة كينتاماني', 'Kintamani tour', 'Tur Kintamani'),
        price: 37500,
        pricing: 'per_group',
        groupMax: 3,
        max: 3,
        features: [
          L('إطلالة بينيلوكان', 'Penelokan viewpoint', 'Panorama Penelokan'),
          L('مزرعة قهوة', 'Coffee farm', 'Kebun kopi'),
          L('مدرجات تيجالالانج', 'Tegallalang rice terraces', 'Sawah terasering Tegallalang'),
          upTo(3),
        ],
        includes: VW_IN_FULL,
        excludes: VW_OUT,
      },
      {
        key: 'vw-bedugul',
        name: L('جولة بيدوغول', 'Bedugul tour', 'Tur Bedugul'),
        price: 43000,
        pricing: 'per_group',
        groupMax: 3,
        max: 3,
        features: [
          L('تامان أيون', 'Taman Ayun', 'Taman Ayun'),
          L('بحيرة براتان', 'Lake Beratan', 'Danau Beratan'),
          L('مزرعة قهوة', 'Coffee farm', 'Kebun kopi'),
          L('جاتيلويه', 'Jatiluwih', 'Jatiluwih'),
          upTo(3),
        ],
        includes: VW_IN_FULL,
        excludes: VW_OUT,
      },
    ],
  },
  {
    slug: 'sanur-horse-riding',
    draft: ['cb593fb9', '50091ab5'],
    add: [
      {
        key: 'beach-30-min',
        name: L('جولة خيل 30 دقيقة', '30-minute horse ride', 'Berkuda 30 menit'),
        price: 15900,
        pricing: 'per_person',
        features: [
          L(
            'على الرمل الأسود بمحاذاة البحر',
            'Along the sea on black sand',
            'Menyusuri laut di pasir hitam',
          ),
          L('من 08:00 إلى 18:00', 'From 08:00 to 18:00', 'Pukul 08.00–18.00'),
        ],
        includes: [
          L('معدات السلامة', 'Safety equipment', 'Perlengkapan keselamatan'),
          L('مرشد محترف', 'Professional guide', 'Pemandu profesional'),
          L('التأمين من عمر 7 سنوات', 'Insurance from age 7', 'Asuransi mulai usia 7 tahun'),
          L('مشروب ترحيبي', 'Welcome drink', 'Minuman selamat datang'),
        ],
        excludes: [HOTEL, PRO_PHOTO, PERSONAL],
        notes: [L('أقصى وزن 90 كجم', 'Maximum weight 90 kg', 'Berat maksimal 90 kg')],
        duration: L('30 دقيقة', '30 minutes', '30 menit'),
      },
    ],
  },
]

/** Texts and rules of existing pages that must match their new packages. */
const PATCH: Record<string, Record<string, unknown>> = {
  'bali-bird-park': { child_age_min: 2, child_age_max: 12 },
  'bali-zoo': { child_age_min: 2, child_age_max: 12 },
  'blangsingah-glass-bridge-bali': { child_age_min: 2, child_age_max: 12 },
  'taman-safari-bali': { child_age_min: 3, child_age_max: 12 },
  'bali-marine-safari': { child_age_min: 3, child_age_max: 12 },
  'trans-studio-bali': { child_age_min: 1, child_age_max: 7 },
  'devdan-show-bali': { child_age_min: 4, child_age_max: 12 },
  'jet-ski-tanjung-benoa': {
    duration: L(
      '15 دقيقة أو ساعة حسب الباقة',
      '15 minutes or 1 hour, by package',
      '15 menit atau 1 jam, sesuai paket',
    ),
  },
  'bali-balloon': {
    name: L('المنطاد الهوائي في أوبود', 'Hot Air Balloon in Ubud', 'Balon Udara di Ubud'),
    duration: L('من 7 إلى 10 دقائق', '7 to 10 minutes', '7–10 menit'),
    short_description: L(
      'ترتفع بالمنطاد فوق حقول الأرز في أوبود، مع جلسة تصوير وصورة مطبوعة.',
      'Rise over the rice fields of Ubud in a balloon, with a photo session and a printed photo.',
      'Naik balon di atas sawah Ubud, dengan sesi foto dan satu foto cetak.',
    ),
    description: L(
      'ترتفع بالمنطاد فوق حقول الأرز في أوبود، مع جلسة تصوير وصورة مطبوعة. اختر الركوب فقط أو مع شاي الغروب.',
      'Rise over the rice fields of Ubud in a balloon, with a photo session and a printed photo. Choose the ride only, or the ride with sunset tea.',
      'Naik balon di atas sawah Ubud, dengan sesi foto dan satu foto cetak. Pilih naik balon saja atau dengan teh sore saat matahari terbenam.',
    ),
    included: BALLOON_IN,
    excluded: BALLOON_OUT,
    important_notes: BALLOON_NOTES,
  },
  'classic-convertible-cars': {
    name: L('سيارة الفولكس الكلاسيكية المكشوفة', 'Classic Open-Top VW', 'VW Klasik Atap Terbuka'),
    area: L('أوبود وشمال بالي', 'Ubud and North Bali', 'Ubud dan Bali Utara'),
    duration: L('يوم كامل', 'Full day', 'Sehari penuh'),
    short_description: L(
      'جولة تصوير ومناظر بسيارة فولكس كلاسيكية مكشوفة مع سائق. السعر للسيارة وليس للشخص.',
      'A photo and scenery tour in a classic open-top VW with a driver. The price is per car, not per person.',
      'Tur foto dan pemandangan dengan VW klasik atap terbuka dan sopir. Harga per mobil, bukan per orang.',
    ),
    description: L(
      'جولة تصوير ومناظر بسيارة فولكس كلاسيكية مكشوفة مع سائق. اختر أوبود وأرجوحة بالي، أو كينتاماني، أو بيدوغول. السعر للسيارة وليس للشخص.',
      'A photo and scenery tour in a classic open-top VW with a driver. Choose Ubud and Bali Swing, Kintamani, or Bedugul. The price is per car, not per person.',
      'Tur foto dan pemandangan dengan VW klasik atap terbuka dan sopir. Pilih Ubud dan Bali Swing, Kintamani, atau Bedugul. Harga per mobil, bukan per orang.',
    ),
    excluded: VW_OUT,
    important_notes: [
      L('السيارة حتى 3 أشخاص', 'The car takes up to 3 people', 'Mobil untuk maksimal 3 orang'),
      L(
        'الحجز المؤكد لا يُلغى ولا يُسترد',
        'A confirmed booking cannot be cancelled or refunded',
        'Pemesanan terkonfirmasi tidak dapat dibatalkan atau dikembalikan',
      ),
    ],
  },
  'fly-bali-helicopter-tour': {
    name: L(
      'جولات الهليكوبتر فوق بالي',
      'Helicopter Tours over Bali',
      'Tur Helikopter di Atas Bali',
    ),
    area: L('أونغاسان وأوبود', 'Ungasan and Ubud', 'Ungasan dan Ubud'),
    important_notes: [
      L('مدة الرحلة تقريبية', 'Flight times are approximate', 'Durasi penerbangan perkiraan'),
      L(
        'المسار قد يتغير لأسباب السلامة',
        'The route may change for safety',
        'Rute dapat berubah demi keselamatan',
      ),
      L(
        'توزيع المقاعد حسب الوزن',
        'Seats are assigned by weight',
        'Tempat duduk diatur sesuai berat badan',
      ),
      L(
        'القرار النهائي بالإقلاع للطيار',
        'The pilot has the final say on take-off',
        'Keputusan akhir terbang ada pada pilot',
      ),
    ],
  },
  'sanur-horse-riding': {
    duration: L('30 دقيقة', '30 minutes', '30 menit'),
    area: L('شاطئ تانجتو – سانور', 'Tangtu Beach – Sanur', 'Pantai Tangtu – Sanur'),
    short_description: L(
      'جولة على ظهر الخيل على رمال شاطئ تانجتو السوداء مع مرشد ومعدات السلامة. مناسبة للمبتدئين.',
      'A horse ride on the black sand of Tangtu Beach with a guide and safety equipment. Good for beginners.',
      'Berkuda di pasir hitam Pantai Tangtu dengan pemandu dan perlengkapan keselamatan. Cocok untuk pemula.',
    ),
    description: L(
      'جولة على ظهر الخيل على رمال شاطئ تانجتو السوداء، امتداد شاطئ سانور، مع مرشد ومعدات السلامة. مناسبة للمبتدئين.',
      'A horse ride on the black sand of Tangtu Beach, next to Sanur, with a guide and safety equipment. Good for beginners.',
      'Berkuda di pasir hitam Pantai Tangtu, dekat Sanur, dengan pemandu dan perlengkapan keselamatan. Cocok untuk pemula.',
    ),
    important_notes: [
      L('أقصى وزن 90 كجم', 'Maximum weight 90 kg', 'Berat maksimal 90 kg'),
      L(
        'المدة تقريبية وتتأثر بالطقس',
        'The time is approximate and depends on the weather',
        'Durasi perkiraan dan tergantung cuaca',
      ),
    ],
  },
}

/** Existing library photos (ids on the live site) that replace a gallery. */
const GALLERY: Record<string, string[]> = {
  // The old one carried a restaurant and quad bikes.
  'sanur-horse-riding': [
    '0f16140a-0e33-5a06-94a3-e2d35b30d47d',
    '880b7e77-c78c-57a4-a0c1-0f4242fe48c9',
    'ea48f5a3-f0a3-56b6-be2b-e71f2e342b6f',
  ],
  [SAMABE]: [
    '75fbe899-b913-5609-ae48-148664aaf677',
    '5b4f59af-1811-5940-8923-95efb4c49d41',
    'e382d5cf-d581-5075-9ad1-8dee1ee660e1',
  ],
  [SAMABE_BEACH]: [
    '78b27f51-3630-530d-a4c5-dc852f3c9a72',
    'c2525f3d-1004-54e7-bb9e-15990611aa1a',
    'ccc776bc-9885-578e-9574-2e0307ab8a29',
  ],
}

const SAFARI_FEATURES: Record<string, LText[]> = (() => {
  const once = L('جولة سفاري مرة واحدة', 'One safari journey', 'Satu kali Safari Journey')
  const shows = L(
    'عروض النمور والفيلة والحيوانات',
    'Tiger, elephant and animal shows',
    'Pertunjukan harimau, gajah, dan satwa',
  )
  return {
    faa18f67: [
      once,
      shows,
      L(
        'عرض بالي أجونج، ما عدا الاثنين',
        'Bali Agung show, except Mondays',
        'Pertunjukan Bali Agung, kecuali Senin',
      ),
    ],
    feaf1b02: [
      L(
        'إفطار في مطعم Tsavo Lion',
        'Breakfast at Tsavo Lion restaurant',
        'Sarapan di restoran Tsavo Lion',
      ),
      once,
      shows,
    ],
    aeae12f3: [
      once,
      shows,
      L('غداء في مطعم Uma', 'Lunch at Uma restaurant', 'Makan siang di restoran Uma'),
    ],
    b00c666f: [
      once,
      shows,
      L(
        'غداء في مطعم Tsavo وهدية تذكارية',
        'Lunch at Tsavo restaurant and a souvenir',
        'Makan siang di restoran Tsavo dan suvenir',
      ),
    ],
    '654c9921': [
      L('من 18:00 إلى 21:00', 'From 18:00 to 21:00', 'Pukul 18.00–21.00'),
      L(
        'سفاري ليلية بالعربة ومشيًا',
        'Night safari by vehicle and on foot',
        'Safari malam dengan kendaraan dan jalan kaki',
      ),
      L(
        'عشاء وعرض أفريقي ومشروب ترحيبي',
        'Dinner, African show and welcome drink',
        'Makan malam, pertunjukan Afrika, dan minuman selamat datang',
      ),
    ],
    '9701c258': [
      L(
        'سفاري بلا حد مع مسار سريع',
        'Unlimited safari with fast lane',
        'Safari tanpa batas dengan jalur cepat',
      ),
      L(
        'نشاط مع الفيلة والألعاب المائية',
        'Elephant activity and water park',
        'Aktivitas gajah dan taman air',
      ),
      L(
        'صورة مع حيوان ومشروب ترحيبي',
        'Photo with an animal and welcome drink',
        'Foto dengan satwa dan minuman selamat datang',
      ),
    ],
  }
})()

// --- New activities ---------------------------------------------------------

interface NewAddon {
  name: LText
  price: number
  pricing: 'per_person' | 'per_qty'
  maxQty?: number
}
interface NewActivity {
  slug: string
  name: LText
  area: LText
  duration: LText
  headline: LText
  short: LText
  description: LText
  region: string
  categories: string[]
  zone: string
  lat: number
  lon: number
  childMin: number
  childMax: number
  minAdvanceDays: number
  included: LText[]
  excluded: LText[]
  notes: LText[]
  ages: LText[]
  highlights: LText[]
  meeting: LText
  tiers: NewTier[]
  addons?: NewAddon[]
  /** The new page goes right after this one in the list. */
  after: string
}

const FAM = L(
  'السعر لكبيرين وطفلين',
  'Price for 2 adults and 2 children',
  'Harga untuk 2 dewasa dan 2 anak',
)
const family = (
  key: string,
  ar: string,
  en: string,
  id: string,
  price: number,
  f: LText[],
): NewTier => ({
  key: `${key}-family`,
  name: L(`${ar} – عائلة`, `${en} – family`, `${id} – keluarga`),
  price,
  pricing: 'per_group',
  groupMax: 4,
  min: 4,
  max: 4,
  features: [FAM, ...f],
})
const farmTier = (
  key: string,
  ar: string,
  en: string,
  id: string,
  price: number,
  child: number,
  fam: number | null,
  f: LText[],
): NewTier[] => [
  { key, name: L(ar, en, id), price, child, pricing: 'per_person', features: f },
  ...(fam ? [family(key, ar, en, id, fam, f)] : []),
]
const ENTRY = L('دخول المزرعة', 'Farm admission', 'Tiket masuk')
const JUICE = L(
  'وجبة بيكنيك وعصير طازج',
  'Picnic box and fresh juice',
  'Kotak piknik dan jus segar',
)

const NEW: NewActivity[] = [
  {
    slug: FARM,
    after: 'bali-zoo',
    name: L('بالي فارم هاوس', 'Bali Farm House', 'Bali Farm House'),
    area: L('بيدوغول – شمال بالي', 'Bedugul – North Bali', 'Bedugul – Bali Utara'),
    duration: L('من ساعتين إلى نصف يوم', '2 hours to half a day', '2 jam hingga setengah hari'),
    headline: L(
      'أطعم الألباكا والحمير وسط مزرعة جبلية باردة',
      'Feed alpacas and donkeys on a cool mountain farm',
      'Beri makan alpaka dan keledai di peternakan pegunungan yang sejuk',
    ),
    short: L(
      'مزرعة جبلية بأجواء ريفية باردة، تطعم فيها الألباكا والحمير وتجلس في بيكنيك وسط الطبيعة. مناسبة للعائلات والأطفال.',
      'A cool mountain farm where you feed alpacas and donkeys and enjoy a picnic in nature. Great for families and children.',
      'Peternakan pegunungan yang sejuk untuk memberi makan alpaka dan keledai serta piknik di alam. Cocok untuk keluarga dan anak-anak.',
    ),
    description: L(
      'مزرعة جبلية بأجواء ريفية باردة قريبة من بيدوغول، تطعم فيها الألباكا والحمير وتجلس في بيكنيك وسط الطبيعة. اختر دخول المزرعة فقط، أو البيكنيك، أو وقتًا خاصًا مع الألباكا أو الحمير. مناسبة للعائلات والأطفال.\n\nالمزرعة مفتوحة يوميًا من 09:00 إلى 17:00، وآخر دخول 16:00.',
      'A cool mountain farm near Bedugul where you feed alpacas and donkeys and enjoy a picnic in nature. Choose admission only, a picnic, or time with the alpacas or donkeys. Great for families and children.\n\nOpen daily from 09:00 to 17:00, last entry 16:00.',
      'Peternakan pegunungan yang sejuk dekat Bedugul untuk memberi makan alpaka dan keledai serta piknik di alam. Pilih tiket masuk saja, piknik, atau waktu bersama alpaka atau keledai. Cocok untuk keluarga dan anak-anak.\n\nBuka setiap hari pukul 09.00–17.00, masuk terakhir 16.00.',
    ),
    region: 'north',
    categories: ['family', 'kids', 'nature'],
    zone: 'north',
    lat: -8.2443238,
    lon: 115.1497093,
    childMin: 2,
    childMax: 12,
    minAdvanceDays: 1,
    included: [
      ENTRY,
      L('ساحة الألعاب', 'Outdoor playground', 'Taman bermain'),
      L('التأمين', 'Insurance', 'Asuransi'),
    ],
    excluded: [
      L(
        'النقل من الفندق إلا في باقته',
        'Hotel transfer unless in the package',
        'Antar-jemput hotel kecuali dalam paketnya',
      ),
      PERSONAL,
    ],
    notes: [
      L('آخر دخول 16:00', 'Last entry 16:00', 'Masuk terakhir 16.00'),
      L(
        'إطعام الحيوانات يتأثر بالطقس',
        'Animal feeding depends on the weather',
        'Memberi makan satwa tergantung cuaca',
      ),
    ],
    ages: [
      L('أقل من سنتين مجانًا', 'Under 2 free', 'Di bawah 2 tahun gratis'),
      L('تذكرة الطفل من 2 إلى 12 سنة', 'Child ticket: 2 to 12 years', 'Tiket anak: 2–12 tahun'),
    ],
    highlights: [
      L('إطعام الألباكا والحمير', 'Feed alpacas and donkeys', 'Memberi makan alpaka dan keledai'),
      L('بيكنيك وسط الطبيعة', 'Picnic in nature', 'Piknik di alam'),
      L('جو جبلي بارد', 'Cool mountain air', 'Udara pegunungan yang sejuk'),
    ],
    meeting: L(
      'بالي فارم هاوس، بانكاساري',
      'Bali Farm House, Pancasari',
      'Bali Farm House, Pancasari',
    ),
    tiers: [
      ...farmTier('admission', 'دخول المزرعة', 'Farm admission', 'Tiket masuk', 3700, 3000, 12300, [
        L('ساحة ألعاب خارجية', 'Outdoor playground', 'Taman bermain'),
        L('رصيد طعام 25 ألف روبية', 'IDR 25,000 food credit', 'Kredit makanan Rp25.000'),
      ]),
      ...farmTier(
        'picnic',
        'بيكنيك في المزرعة',
        'Picnic at the farm',
        'Piknik di peternakan',
        7400,
        5500,
        22500,
        [ENTRY, JUICE, L('بساط البيكنيك', 'Picnic blanket', 'Alas piknik')],
      ),
      ...farmTier(
        'alpaca-and-me',
        'الألباكا وأنا',
        'Alpaca & Me',
        'Alpaca & Me',
        8700,
        6200,
        26700,
        [
          ENTRY,
          L(
            'ساعة إطعام ولقاء الألباكا',
            'One hour feeding and meeting the alpacas',
            'Satu jam memberi makan dan bertemu alpaka',
          ),
          L('مشروب وكيك', 'Drink and cake', 'Minuman dan kue'),
        ],
      ),
      ...farmTier(
        'picnic-donkeys',
        'بيكنيك مع الحمير',
        'Picnic with donkeys',
        'Piknik bersama keledai',
        10600,
        9300,
        36000,
        [
          L(
            'ساعة ونصف مع الحمير وإطعامها',
            '1.5 hours with the donkeys, with feeding',
            '1,5 jam bersama keledai dan memberi makan',
          ),
          L(
            'سلة بيكنيك وعصير طازج',
            'Picnic basket and fresh juice',
            'Keranjang piknik dan jus segar',
          ),
        ],
      ),
      ...farmTier(
        'brunch-alpaca',
        'برانش مع الألباكا',
        'Brunch with alpacas',
        'Brunch bersama alpaka',
        13700,
        9900,
        42800,
        [
          L(
            'ساعة ونصف مع الألباكا وإطعامها',
            '1.5 hours with the alpacas, with feeding',
            '1,5 jam bersama alpaka dan memberi makan',
          ),
          L('وجبة برانش في سلة', 'Brunch served in a basket', 'Brunch dalam keranjang'),
        ],
      ),
      ...farmTier(
        'brunch-transfer-beratan',
        'البرانش + النقل وبراتان',
        'Brunch + transfer and Beratan',
        'Brunch + antar-jemput dan Beratan',
        24700,
        20500,
        null,
        [
          L('النقل من الفندق والعودة', 'Return hotel transfer', 'Antar-jemput hotel'),
          L('برانش مع الألباكا', 'Brunch with alpacas', 'Brunch bersama alpaka'),
          L('دخول أولون دانو براتان', 'Ulun Danu Beratan entry', 'Tiket Ulun Danu Beratan'),
        ],
      ),
    ],
  },
  {
    slug: WATERBOM,
    after: 'trans-studio-bali',
    name: L('ووتربوم بالي', 'Waterbom Bali', 'Waterbom Bali'),
    area: L('كوتا – جنوب بالي', 'Kuta – South Bali', 'Kuta – Bali Selatan'),
    duration: L('يوم كامل، يفتح 09:00', 'Full day, opens 09:00', 'Sehari penuh, buka pukul 09.00'),
    headline: L(
      'أشهر حديقة مائية في بالي وسط حدائق استوائية',
      "Bali's best-known water park, set in tropical gardens",
      'Taman air paling terkenal di Bali di tengah taman tropis',
    ),
    short: L(
      'أشهر حديقة مائية في بالي، فيها منزلقات سريعة للكبار ونهر هادئ ومنطقة مخصصة للأطفال.',
      "Bali's best-known water park, with fast slides for adults, a lazy river and a children's area.",
      'Taman air paling terkenal di Bali, dengan seluncuran cepat, sungai santai, dan area anak.',
    ),
    description: L(
      'أشهر حديقة مائية في بالي وسط حدائق استوائية، فيها منزلقات سريعة للكبار ونهر هادئ ومنطقة مخصصة للأطفال. التذكرة ليوم كامل.',
      "Bali's best-known water park, set in tropical gardens, with fast slides for adults, a lazy river and a children's area. The ticket is for a full day.",
      'Taman air paling terkenal di Bali di tengah taman tropis, dengan seluncuran cepat, sungai santai, dan area anak. Tiket berlaku sehari penuh.',
    ),
    region: 'kuta',
    categories: ['family', 'kids', 'adv'],
    zone: 'kuta',
    lat: -8.7285815,
    lon: 115.1692888,
    childMin: 2,
    childMax: 11,
    minAdvanceDays: 2,
    included: [
      L('دخول الحديقة يومًا كاملًا', 'Full-day park entry', 'Tiket masuk sehari penuh'),
      L('المنزلقات والمسابح', 'Slides and pools', 'Seluncuran dan kolam'),
      L('النهر الهادئ', 'Lazy river', 'Sungai santai'),
      L('منطقة الأطفال', "Children's area", 'Area anak'),
    ],
    excluded: [
      L('الطعام والمشروبات', 'Food and drinks', 'Makanan dan minuman'),
      L('المناشف والخزائن', 'Towels and lockers', 'Handuk dan loker'),
      L('لعبة FlowRider', 'FlowRider', 'FlowRider'),
      HOTEL,
    ],
    notes: [
      L(
        'الحجز قبل الزيارة بيومين على الأقل',
        'Book at least two days before your visit',
        'Pesan minimal dua hari sebelumnya',
      ),
      L(
        'بعض المنزلقات لها حد أدنى للطول',
        'Some slides have a minimum height',
        'Beberapa seluncuran memiliki tinggi minimum',
      ),
      L(
        'ننصح بالوصول وقت الافتتاح',
        'We suggest arriving at opening time',
        'Disarankan datang saat buka',
      ),
      L(
        'ملابس السباحة مطلوبة على المنزلقات',
        'Swimwear is required on the slides',
        'Wajib memakai pakaian renang di seluncuran',
      ),
    ],
    ages: [
      L('أقل من سنتين مجانًا', 'Under 2 free', 'Di bawah 2 tahun gratis'),
      L('تذكرة الطفل من 2 إلى 11 سنة', 'Child ticket: 2 to 11 years', 'Tiket anak: 2–11 tahun'),
    ],
    highlights: [
      L('منزلقات سريعة للكبار', 'Fast slides for adults', 'Seluncuran cepat'),
      L('نهر هادئ', 'Lazy river', 'Sungai santai'),
      L('منطقة مخصصة للأطفال', "Dedicated children's area", 'Area khusus anak'),
    ],
    meeting: L(
      'بوابة ووتربوم بالي، كوتا',
      'Waterbom Bali entrance, Kuta',
      'Pintu masuk Waterbom Bali, Kuta',
    ),
    tiers: [
      {
        key: 'day-ticket',
        name: L('تذكرة يوم كامل', 'Full-day ticket', 'Tiket sehari penuh'),
        price: 15000,
        child: 11500,
        pricing: 'per_person',
        features: [L('يوم كامل', 'Full day', 'Sehari penuh')],
      },
      family('day-ticket', 'تذكرة يوم كامل', 'Full-day ticket', 'Tiket sehari penuh', 51500, [
        L('يوم كامل', 'Full day', 'Sehari penuh'),
      ]),
    ],
  },
  {
    slug: ALAS,
    after: 'buggy-adventure-ubud-bali',
    name: L(
      'ألاس هاروم – مراجيح وزيبلاين',
      'Alas Harum – Swings and Zipline',
      'Alas Harum – Ayunan dan Zipline',
    ),
    area: L('تيجالالانج – أوبود', 'Tegallalang – Ubud', 'Tegallalang – Ubud'),
    duration: L('من ساعتين إلى 3 ساعات', '2 to 3 hours', '2–3 jam'),
    headline: L(
      'مراجيح وزيبلاين فوق مدرجات الأرز',
      'Swings and a zipline over the rice terraces',
      'Ayunan dan zipline di atas sawah terasering',
    ),
    short: L(
      'مراجيح وزيبلاين فوق مدرجات الأرز. تدفع الدخولية، وتضيف الألعاب اللي تختارها وكل لعبة بسعرها.',
      'Swings and a zipline over the rice terraces. Pay the entry ticket, then add the rides you choose, each at its own price.',
      'Ayunan dan zipline di atas sawah terasering. Bayar tiket masuk, lalu tambahkan wahana pilihan Anda dengan harga masing-masing.',
    ),
    description: L(
      'مراجيح وزيبلاين فوق مدرجات الأرز في تيجالالانج. تذكرة الدخول تشمل الممرات ونقاط التصوير، وبعدها تضيف الألعاب التي تختارها من الإضافات، وكل لعبة بسعرها.\n\nالمكان مفتوح يوميًا من 07:00 إلى 19:00، ومن 07:00 إلى 10:00 المراجيح فقط.',
      'Swings and a zipline over the Tegallalang rice terraces. The entry ticket covers the walkways and photo spots; then add the rides you choose from the extras, each at its own price.\n\nOpen daily from 07:00 to 19:00. From 07:00 to 10:00 only the swings run.',
      'Ayunan dan zipline di atas sawah terasering Tegallalang. Tiket masuk mencakup jalur dan spot foto; lalu tambahkan wahana pilihan Anda dengan harga masing-masing.\n\nBuka setiap hari pukul 07.00–19.00. Pukul 07.00–10.00 hanya ayunan.',
    ),
    region: 'ubud',
    categories: ['adv', 'nature', 'photo'],
    // Tegallalang sits in the site's «north» car zone.
    zone: 'north',
    lat: -8.4397996,
    lon: 115.2807274,
    childMin: 3,
    childMax: 11,
    minAdvanceDays: 1,
    included: [
      L('دخول ليوم واحد', 'One-day entry', 'Tiket masuk satu hari'),
      L('الممرات ونقاط التصوير', 'Walkways and photo spots', 'Jalur dan spot foto'),
    ],
    excluded: [
      L(
        'الألعاب، تُضاف من الإضافات',
        'Rides, added from the extras',
        'Wahana, ditambahkan dari ekstra',
      ),
      L('دخول نادي Cretya Ubud', 'Cretya Ubud day club', 'Cretya Ubud day club'),
      HOTEL,
      L(
        'الطعام والمشروبات غير المذكورة',
        'Food and drinks not listed',
        'Makanan dan minuman yang tidak disebutkan',
      ),
    ],
    notes: [
      L(
        'تذكرة الدخول مطلوبة مع أي لعبة',
        'The entry ticket is required with any ride',
        'Tiket masuk wajib untuk setiap wahana',
      ),
      L(
        'الألعاب لا تناسب الحوامل وأقل من 7 سنوات',
        'Rides are not for pregnant women or children under 7',
        'Wahana tidak untuk ibu hamil dan anak di bawah 7 tahun',
      ),
      L(
        'من 07:00 إلى 10:00 المراجيح فقط',
        'From 07:00 to 10:00 only the swings run',
        'Pukul 07.00–10.00 hanya ayunan',
      ),
    ],
    ages: [L('الألعاب من عمر 7 سنوات', 'Rides from age 7', 'Wahana mulai usia 7 tahun')],
    highlights: [
      L(
        'مراجيح بارتفاع 15 و20 و25 مترًا',
        'Swings at 15, 20 and 25 metres',
        'Ayunan setinggi 15, 20, dan 25 meter',
      ),
      L('زيبلاين حوالي 300 متر', 'Zipline of about 300 metres', 'Zipline sekitar 300 meter'),
      L('إطلالة على مدرجات الأرز', 'Rice terrace views', 'Pemandangan sawah terasering'),
    ],
    meeting: L(
      'مدخل ألاس هاروم، تيجالالانج',
      'Alas Harum entrance, Tegallalang',
      'Pintu masuk Alas Harum, Tegallalang',
    ),
    tiers: [
      {
        key: 'entry',
        name: L('تذكرة الدخول', 'Entry ticket', 'Tiket masuk'),
        price: 1500,
        pricing: 'per_person',
        features: [
          L('دخول ليوم واحد', 'One-day entry', 'Tiket masuk satu hari'),
          L('ممرات ونقاط تصوير', 'Walkways and photo spots', 'Jalur dan spot foto'),
          L('أضف الألعاب من الإضافات', 'Add rides from the extras', 'Tambahkan wahana dari ekstra'),
        ],
      },
    ],
    addons: [
      {
        name: L(
          'السوينق الكبير (ارتفاع 25 مترًا، الوزن 35 – 150 كجم)',
          'Super Extreme Swing (25 m high, 35–150 kg)',
          'Super Extreme Swing (tinggi 25 m, 35–150 kg)',
        ),
        price: 4700,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'السوينق الفردي (ارتفاع 15 مترًا، الوزن 35 – 150 كجم)',
          'Single Swing (15 m high, 35–150 kg)',
          'Single Swing (tinggi 15 m, 35–150 kg)',
        ),
        price: 4700,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'السوينق لشخصين (ارتفاع 20 مترًا، حتى 250 كجم معًا)',
          'Couple Swing (20 m high, up to 250 kg together)',
          'Couple Swing (tinggi 20 m, maks. 250 kg berdua)',
        ),
        price: 7200,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'السرير المعلق (من شخصين إلى 4)',
          'Swing Bed (2 to 4 people)',
          'Swing Bed (2–4 orang)',
        ),
        price: 8400,
        pricing: 'per_qty',
        maxQty: 5,
      },
      {
        name: L(
          'الدراجة المعلقة (الطول من 165 سم، حتى 90 كجم)',
          'Sky Bike (from 165 cm, up to 90 kg)',
          'Sky Bike (tinggi min. 165 cm, maks. 90 kg)',
        ),
        price: 4700,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'الدراجة المعلقة لشخصين (الطول من 150 سم، حتى 150 كجم معًا)',
          'Couple Sky Bike (from 150 cm, up to 150 kg together)',
          'Couple Sky Bike (tinggi min. 150 cm, maks. 150 kg berdua)',
        ),
        price: 7200,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'الحبل الطائر زيبلاين (حوالي 300 متر، الطول من 150 سم، الوزن 35 – 90 كجم)',
          'Zipline (about 300 m, from 150 cm, 35–90 kg)',
          'Zipline (sekitar 300 m, tinggi min. 150 cm, 35–90 kg)',
        ),
        price: 7200,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L('جلسة تصوير', 'Photo booth', 'Photo booth'),
        price: 4500,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'تأجير فستان VIP للتصوير',
          'VIP dress rental for photos',
          'Sewa gaun VIP untuk foto',
        ),
        price: 3500,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L(
          'جلسة الشاي (شاي أو قهوة مع كيك)',
          'Tea time (tea or coffee with cake)',
          'Tea time (teh atau kopi dengan kue)',
        ),
        price: 5000,
        pricing: 'per_qty',
        maxQty: 10,
      },
      {
        name: L('طقم تذوق شاي وقهوة', 'Tea and coffee tasting set', 'Set cicip teh dan kopi'),
        price: 4000,
        pricing: 'per_qty',
        maxQty: 10,
      },
    ],
  },
]

// --- Steps ------------------------------------------------------------------

/** UUIDv5-shaped id from a name: re-runs replace the same media rows. */
function stableId(name: string): string {
  const hex = createHash('sha1').update(`bali-trips/data-job/${name}`).digest('hex')
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`
}

const photosOf = (slug: string) =>
  readdirSync(join(DATA, 'photos', slug))
    .filter((f) => /\.(webp|jpe?g|png)$/i.test(f))
    .sort()
    .map((file) => ({ file, id: stableId(`guide-2026-12/${slug}/${file}`) }))

async function storePhotos(sql: Sql): Promise<void> {
  for (const activity of NEW) {
    for (const { file, id } of photosOf(activity.slug)) {
      const r = await ingestImage({
        mediaId: id,
        bytes: new Uint8Array(readFileSync(join(DATA, 'photos', activity.slug, file))),
        declaredMime: null,
        declaredName: file,
      })
      await sql`insert into media (id, object_key, mime_type, width, height, bytes, alt)
        values (${id}, ${r.objectKey}, ${r.mimeType}, ${r.width}, ${r.height}, ${r.bytes},
                ${sql.json(activity.name as never)})
        on conflict (id) do update set object_key = excluded.object_key, mime_type = excluded.mime_type,
          width = excluded.width, height = excluded.height, bytes = excluded.bytes,
          deleted_at = null, updated_at = now()`
    }
  }
}

async function activityId(tx: Tx, slug: string): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    select id from activities where slug = ${slug} and deleted_at is null`
  return row?.id ?? null
}

async function insertTier(tx: Tx, activity: string, t: NewTier, sort: number): Promise<void> {
  const j = (v: unknown) => (v === undefined ? null : tx.json(v as never))
  await tx`insert into activity_tiers
    (activity_id, key, name, price_minor, currency, pricing_mode, group_max, max_guests, min_guests,
     child_price_minor, includes, excludes, features, notes, duration, available, is_popular,
     sort_order, status, published_at)
    values (${activity}, ${t.key}, ${j(t.name)}, ${t.price}, 'SAR', ${t.pricing}, ${t.groupMax ?? null},
     ${t.max ?? null}, ${t.min ?? null}, ${t.child ?? null}, ${j(t.includes)}, ${j(t.excludes)},
     ${j(t.features)}, ${j(t.notes)}, ${j(t.duration)}, true, ${t.popular ?? false}, ${sort},
     'published', now())`
}

/** Gallery + hero, only with photos that exist in the library. */
async function setGallery(tx: Tx, activity: string, ids: string[]): Promise<number> {
  const found = await tx<{ id: string }[]>`
    select id from media where id in ${tx(ids)} and deleted_at is null`
  const have = ids.filter((id) => found.some((row) => row.id === id))
  if (have.length === 0) return 0
  await tx`delete from activity_images where activity_id = ${activity}`
  for (const [i, id] of have.entries()) {
    await tx`insert into activity_images (activity_id, media_id, sort_order) values (${activity}, ${id}, ${i})`
  }
  await tx`update activities set hero_image_id = ${have[0]!}, mobile_hero_image_id = null, updated_at = now()
           where id = ${activity}`
  return have.length
}

/** The «from» price: the cheapest package that can be booked. */
async function refreshFrom(tx: Tx, activity: string): Promise<void> {
  await tx`update activities a set updated_at = now(), price_minor = coalesce((
      select min(price_minor) from activity_tiers t
      where t.activity_id = a.id and t.status = 'published' and t.deleted_at is null
        and t.available and t.price_minor > 0), a.price_minor)
    where a.id = ${activity}`
}

async function applyPrices(tx: Tx, report: string[]): Promise<Set<string>> {
  const touched = new Set<string>()
  let done = 0
  for (const row of PRICES.tiers) {
    const [t] = await tx<{ activity_id: string; price_minor: number; child: number | null }[]>`
      select t.activity_id, t.price_minor::int, t.child_price_minor::int as child
      from activity_tiers t join activities a on a.id = t.activity_id
      where t.id = ${row.id} and a.slug = ${row.slug} and t.deleted_at is null`
    if (!t) {
      report.push(`missing package: ${row.slug} / ${row.name}`)
      continue
    }
    if (t.price_minor !== row.from || (t.child ?? null) !== (row.childFrom ?? null)) {
      report.push(`edited since, left alone: ${row.slug} / ${row.name} (${t.price_minor / 100})`)
      continue
    }
    await tx`update activity_tiers set price_minor = ${row.to}, child_price_minor = ${row.childTo ?? null},
             compare_at_price_minor = null, updated_at = now() where id = ${row.id}`
    touched.add(t.activity_id)
    done += 1
  }
  for (const row of PRICES.addons) {
    const res = await tx`update activity_addons x set price_minor = ${row.to}, updated_at = now()
      from activities a where a.id = x.activity_id and a.slug = ${row.slug} and x.id = ${row.id}
        and x.price_minor = ${row.from} and x.deleted_at is null`
    if (res.count === 0) report.push(`add-on left alone: ${row.slug} / ${row.name}`)
    else done += 1
  }
  log(`prices: ${done} of ${PRICES.tiers.length + PRICES.addons.length} set`)
  return touched
}

async function penida(tx: Tx): Promise<void> {
  const id = await activityId(tx, PENIDA)
  if (!id) return
  const tiers = await tx<
    { id: string; includes: LText[] | null; excludes: LText[] | null; price_minor: number }[]
  >`
    select id, includes, excludes, price_minor::int from activity_tiers
    where activity_id = ${id} and status = 'published' and deleted_at is null and pricing_mode = 'per_couple'`
  for (const t of tiers) {
    const snorkel = t.id.startsWith('c6fdb76c')
    const inc = [PRIVATE_CAR, ...(snorkel ? [HOTEL] : []), ...(t.includes ?? [])]
    const exc = [...(snorkel ? [] : [HOTEL]), ...(t.excludes ?? [])]
    await tx`update activity_tiers set pricing_mode = 'per_person', group_max = null, single_price_minor = null,
        min_guests = 2, includes = ${tx.json(inc as never)}, excludes = ${tx.json(exc as never)},
        updated_at = now() where id = ${t.id}`
  }
  const [a] = await tx<
    { included: LText[] | null; excluded: LText[] | null; important_notes: LText[] | null }[]
  >`
    select included, excluded, important_notes from activities where id = ${id}`
  const notes = [
    L(
      'السعر للشخص بسيارة خاصة لمجموعتك وأقل حجز شخصين',
      'Price per person in a private car for your group, from two people',
      'Harga per orang dengan mobil pribadi untuk grup Anda, minimal dua orang',
    ),
    ...(a?.important_notes ?? []).filter((n) => !/السعر للشخص الواحد/.test(n.ar)),
  ]
  await tx`update activities set
      included = ${tx.json([PRIVATE_CAR, ...(a?.included ?? [])] as never)},
      excluded = ${tx.json([L('النقل من الفندق إلا في باقة السنوركلينج', 'Hotel transfer, except in the snorkelling package', 'Antar-jemput hotel, kecuali paket snorkeling'), ...(a?.excluded ?? [])] as never)},
      important_notes = ${tx.json(notes as never)}, updated_at = now() where id = ${id}`
  log(`${PENIDA}: ${tiers.length} packages now per person, private car, from 2 people`)
}

/** The beach dinner leaves the Samabe page for one of its own. */
async function samabe(tx: Tx): Promise<string | null> {
  const old = await activityId(tx, SAMABE)
  if (!old) return null
  const [beach] = await tx<{ id: string }[]>`
    select id from activity_tiers where activity_id = ${old} and id::text like '079fe9e1%' and status = 'published'`
  const [guest] = await tx<{ id: string }[]>`
    select id from activity_addons where activity_id = ${old} and id::text like '500cbfcf%' and deleted_at is null`
  if (!beach) return null
  const name = L(
    'العشاء الخاص على شاطئ سامابي',
    'Private Beach Dinner at Samabe',
    'Makan Malam Privat di Pantai Samabe',
  )
  const short = L(
    'عشاء خاص لكم وحدكم في جلسة على رمل الشاطئ في سامابي بنوسا دوا، مناسب لشهر العسل وذكرى الزواج.',
    'A dinner just for the two of you on the sand at Samabe, Nusa Dua. Made for honeymoons and anniversaries.',
    'Makan malam khusus untuk Anda berdua di atas pasir di Samabe, Nusa Dua. Cocok untuk bulan madu dan hari jadi.',
  )
  const over = {
    slug: SAMABE_BEACH,
    legacy_id: null,
    name,
    headline: short,
    short_description: short,
    description: short,
    highlights: null,
    seo_title: null,
    seo_description: null,
    og_image_id: null,
    canonical_url: null,
    related_ids: null,
    rating: null,
    review_count: 0,
    is_featured: false,
    is_most_popular: false,
    show_on_home: false,
    video_url: null,
    mobile_hero_image_id: null,
  }
  const [made] = await tx<{ id: string }[]>`
    insert into activities select (jsonb_populate_record(null::activities, to_jsonb(a)
      || ${tx.json(over as never)}::jsonb
      || jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'updated_at', now(), 'published_at', now()))).*
    from activities a where a.id = ${old} returning id`
  const id = made!.id
  for (const table of ['activity_categories', 'activity_tags', 'activity_operators']) {
    await tx`insert into ${tx(table)} select (jsonb_populate_record(null::${tx(table)},
      to_jsonb(x) || jsonb_build_object('activity_id', ${id}::uuid))).* from ${tx(table)} x
      where x.activity_id = ${old} on conflict do nothing`
  }
  const [tier] = await tx<{ id: string }[]>`
    insert into activity_tiers select (jsonb_populate_record(null::activity_tiers, to_jsonb(t)
      || ${tx.json({ image_id: null, gallery_ids: null, sort_order: 0 } as never)}::jsonb
      || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${id}::uuid, 'created_at', now(), 'updated_at', now()))).*
    from activity_tiers t where t.id = ${beach.id} returning id`
  await tx`insert into activity_supplier_offers select (jsonb_populate_record(null::activity_supplier_offers,
      to_jsonb(o) || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${id}::uuid,
        'tier_id', case when o.tier_id is null then null else ${tier!.id}::uuid end))).*
    from activity_supplier_offers o where o.activity_id = ${old} and (o.tier_id is null or o.tier_id = ${beach.id})`
  if (guest) {
    await tx`insert into activity_addons select (jsonb_populate_record(null::activity_addons, to_jsonb(x)
        || ${tx.json({ name: L('ضيف إضافي', 'Extra guest', 'Tamu tambahan'), only_packages: null } as never)}::jsonb
        || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${id}::uuid))).*
      from activity_addons x where x.id = ${guest.id}`
    await tx`update activity_addons set deleted_at = now(), updated_at = now() where id = ${guest.id}`
  }
  await tx`insert into map_places select (jsonb_populate_record(null::map_places, to_jsonb(p)
      || ${tx.json({ slug: SAMABE_BEACH, name } as never)}::jsonb
      || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${id}::uuid,
           'hero_image_id', ${GALLERY[SAMABE_BEACH]![0]!}::uuid, 'created_at', now(), 'updated_at', now()))).*
    from map_places p where p.activity_id = ${old} and p.deleted_at is null
      and exists (select 1 from media where id = ${GALLERY[SAMABE_BEACH]![0]!}) limit 1
    on conflict (slug) do nothing`
  await tx`update activity_tiers set status = 'draft', updated_at = now() where id = ${beach.id}`
  const cave = L('عشاء كهف سامابي', 'Samabe Cave Dinner', 'Makan Malam di Gua Samabe')
  const caveText = L(
    'عشاء رومانسي داخل كهف طبيعي مفتوح على البحر في سامابي بنوسا دوا، بطاولة منفصلة لكل حجز.',
    'A romantic dinner in a natural cave open to the sea at Samabe, Nusa Dua, with a separate table for each booking.',
    'Makan malam romantis di gua alami yang menghadap laut di Samabe, Nusa Dua, dengan meja terpisah untuk setiap pemesanan.',
  )
  await tx`update activities set name = ${tx.json(cave as never)}, short_description = ${tx.json(caveText as never)},
      headline = ${tx.json(caveText as never)}, description = ${tx.json(caveText as never)},
      highlights = null, updated_at = now() where id = ${old}`
  await tx`update map_places set name = ${tx.json(cave as never)}, updated_at = now() where activity_id = ${old}`
  await tx`update activity_tiers set image_id = null, updated_at = now() where activity_id = ${old} and status = 'published'`
  return id
}

async function createActivity(tx: Tx, a: NewActivity): Promise<string> {
  const j = (v: unknown) => tx.json(v as never)
  const [region] = await tx<{ id: string }[]>`select id from regions where key = ${a.region}`
  const cats = await tx<
    { id: string; key: string }[]
  >`select id, key from categories where key in ${tx(a.categories)}`
  const primary = cats.find((c) => c.key === a.categories[0])
  if (!region || !primary) throw new Error(`${a.slug}: region or category not found`)
  const [near] = await tx<
    { sort_order: number }[]
  >`select sort_order from activities where slug = ${a.after}`
  const [made] = await tx<{ id: string }[]>`
    insert into activities (slug, name, area, duration, headline, short_description, description, region_id,
      primary_category_id, price_minor, currency, included, excluded, important_notes, age_conditions, highlights,
      meeting_point, meeting_lat, meeting_lng, transport_zone, child_age_min, child_age_max, min_advance_days,
      lead_time_hours, max_guests, min_guests, sort_order, status, published_at)
    values (${a.slug}, ${j(a.name)}, ${j(a.area)}, ${j(a.duration)}, ${j(a.headline)}, ${j(a.short)},
      ${j(a.description)}, ${region.id}, ${primary.id}, ${a.tiers[0]!.price}, 'SAR', ${j(a.included)},
      ${j(a.excluded)}, ${j(a.notes)}, ${j(a.ages)}, ${j(a.highlights)}, ${j(a.meeting)}, ${a.lat}, ${a.lon},
      ${a.zone}, ${a.childMin}, ${a.childMax}, ${a.minAdvanceDays}, ${a.minAdvanceDays * 24}, 20, 1,
      ${(near?.sort_order ?? 100) + 1}, 'published', now()) returning id`
  const id = made!.id
  for (const c of cats) {
    await tx`insert into activity_categories (activity_id, category_id) values (${id}, ${c.id}) on conflict do nothing`
  }
  for (const [i, t] of a.tiers.entries()) {
    await insertTier(tx, id, { includes: a.included, excludes: a.excluded, ...t }, i)
  }
  for (const [i, x] of (a.addons ?? []).entries()) {
    await tx`insert into activity_addons (activity_id, name, price_minor, currency, pricing, max_qty, sort_order)
      values (${id}, ${j(x.name)}, ${x.price}, 'SAR', ${x.pricing}, ${x.maxQty ?? null}, ${i})`
  }
  const photos = photosOf(a.slug).map((p) => p.id)
  await setGallery(tx, id, photos)
  // The pin looks and behaves like the other activities' pins.
  await tx`insert into map_places select (jsonb_populate_record(null::map_places, to_jsonb(p)
      || ${j({
        slug: a.slug,
        legacy_id: null,
        name: a.name,
        description: a.short,
        detailed_description: null,
        lat: a.lat,
        lon: a.lon,
        tags: null,
        opening_hours: null,
        rating: null,
        videos: null,
        internal_notes: null,
        gallery_image_ids: null,
        sub_category_ids: null,
        duration_minutes: null,
        google_place_id: null,
        google_match_status: 'none',
        google_match_score: null,
        google_checked_at: null,
        free_photos_checked_at: null,
        google_maps_cid: null,
        traveler_types: null,
      })}::jsonb
      || jsonb_build_object('id', gen_random_uuid(), 'activity_id', ${id}::uuid, 'region_id', ${region.id}::uuid,
           'hero_image_id', (select id from media where id = ${photos[0] ?? null}::uuid), 'created_at', now(), 'updated_at', now()))).*
    from map_places p join activities a2 on a2.id = p.activity_id
    where a2.slug = 'bali-zoo' and p.deleted_at is null limit 1
    on conflict (slug) do nothing`
  return id
}

async function run(sql: Sql): Promise<string[]> {
  const report: string[] = []
  const slugs = [SAMABE_BEACH, ...NEW.map((a) => a.slug)]
  const taken = await sql<
    { slug: string }[]
  >`select slug from activities where slug in ${sql(slugs)}`
  if (taken.length > 0) throw new Error(`already there: ${taken.map((t) => t.slug).join(', ')}`)
  const [any] = await sql`select 1 from activities where slug = ${PENIDA} and deleted_at is null`
  if (!any) throw new Error(`${PENIDA} not found — will retry next deploy`)
  if (!dryRun) await storePhotos(sql)

  await sql.begin(async (tx) => {
    const touched = await applyPrices(tx, report)
    await penida(tx)

    for (const change of CHANGES) {
      const id = await activityId(tx, change.slug)
      if (!id) {
        report.push(`missing activity: ${change.slug}`)
        continue
      }
      for (const prefix of change.draft ?? []) {
        const res =
          await tx`update activity_tiers set status = 'draft', is_popular = false, updated_at = now()
          where activity_id = ${id} and id::text like ${prefix + '%'}`
        if (res.count !== 1) report.push(`package not found: ${change.slug} / ${prefix}`)
      }
      const [last] = await tx<{ n: number }[]>`
        select coalesce(max(sort_order), -1)::int as n from activity_tiers where activity_id = ${id}`
      for (const [i, t] of change.add.entries())
        await insertTier(tx, id, t, t.first ? -1 : last!.n + 1 + i)
      touched.add(id)
    }
    // Private flights: one helicopter carries four.
    await tx`update activity_tiers t set max_guests = 4, group_max = case when pricing_mode = 'per_group' then 4 else group_max end,
        updated_at = now() from activities a
      where a.id = t.activity_id and a.slug = 'fly-bali-helicopter-tour'
        and (t.id::text like '54520496%' or t.id::text like '5243eb81%')`
    // Water sports packages A, B and C are sold from two people.
    await tx`update activity_tiers t set min_guests = 2, updated_at = now() from activities a
      where a.id = t.activity_id and a.slug = 'tanjung-benoa-water-sports'
        and (t.id::text like '7e3372bd%' or t.id::text like 'dd8f225d%' or t.id::text like 'd61590aa%')`
    // The glass-bottom boat was listed twice; the per-boat line stays.
    await tx`update activity_addons x set deleted_at = now(), updated_at = now() from activities a
      where a.id = x.activity_id and a.slug = 'tanjung-benoa-water-sports' and x.id::text like 'e00b7811%'`
    for (const [prefix, features] of Object.entries(SAFARI_FEATURES)) {
      await tx`update activity_tiers t set features = ${tx.json(features as never)}, updated_at = now()
        from activities a where a.id = t.activity_id and a.slug = 'taman-safari-bali' and t.id::text like ${prefix + '%'}`
    }
    for (const [slug, patch] of Object.entries(PATCH)) {
      await tx`update activities a set (${tx(Object.keys(patch))}) = (
          select ${tx(Object.keys(patch))} from jsonb_populate_record(null::activities, ${tx.json(patch as never)}::jsonb)),
          updated_at = now() where a.slug = ${slug} and a.deleted_at is null`
    }
    const beach = await samabe(tx)
    if (beach) touched.add(beach)
    for (const [slug, ids] of Object.entries(GALLERY)) {
      const id = await activityId(tx, slug)
      if (id && (await setGallery(tx, id, ids)) < ids.length)
        report.push(`${slug}: some photos not in the library`)
    }
    for (const a of NEW) touched.add(await createActivity(tx, a))
    const old = await activityId(tx, SAMABE)
    if (old) touched.add(old)
    for (const id of touched) await refreshFrom(tx, id)

    for (const slug of HIDE) {
      const id = await activityId(tx, slug)
      if (!id) {
        report.push(`missing activity: ${slug}`)
        continue
      }
      await tx`update activities set status = 'hidden', is_most_popular = false, show_on_home = false, updated_at = now() where id = ${id}`
      await tx`update activity_tiers set available = false, updated_at = now() where activity_id = ${id}`
      await tx`update map_places set is_hidden = true, updated_at = now() where activity_id = ${id}`
    }
    if (dryRun) throw new DryRun()
  })
  return report
}

class DryRun extends Error {}

async function main(): Promise<number> {
  const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1 })
  const marker = async () =>
    (await sql`select 1 from site_settings where key = ${MARKER}`).length > 0
  try {
    if (await marker()) {
      log(`already done (${MARKER}) — nothing to do`)
      return 0
    }
    const [lock] = await sql<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_KEY}) as ok`
    if (!lock?.ok) {
      log('another run holds the lock — skipping')
      return 0
    }
    try {
      const report = await run(sql)
      for (const line of report) log(`  ${line}`)
      await writeAudit({
        actor: SYSTEM,
        action: 'activity.update',
        entityType: 'activity',
        entityId: null,
        before: null,
        after: { source: 'data-job', job: MARKER, left: report },
      })
      await sql`insert into site_settings (key, value)
                values (${MARKER}, ${sql.json({ doneAt: new Date().toISOString(), left: report })})`
      log('done')
      return 0
    } catch (error) {
      if (error instanceof DryRun) {
        log('DRY RUN — everything above was rolled back')
        return 0
      }
      throw error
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
    console.error('[guide-dec2026] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
