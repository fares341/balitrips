/**
 * One-time data job (owner, 3–4 Dec 2026): the Nusa Penida tour without cars
 * or a driver for now, and a price for one person.
 *
 *  - «موضوع السيارات شيله خالص … لسه هنضيف موضوع السائق»: the shared /
 *    private car versions become one package per tour (four, not six). The
 *    private-car copies of the west tours go back to draft (kept, not
 *    deleted, for when the driver service comes); every line about the car,
 *    the driver, fuel, parking and the hotel pick-up leaves the packages, the
 *    activity lists, the description and the meeting point.
 *  - «الفرد أغلى من الفردين … الفرد $50 ولو فردين ب86»: each package keeps
 *    its price for two and gets a price for one person (migration 0064), at
 *    the owner's ratio ($50 for $86.67, rounded to 5 SAR):
 *        west 325 → 187.50 · west + snorkeling 400 → 230
 *        east 440 → 255    · east & west 465 → 270   (SAR)
 *  - One booking holds 1 to 10 people (it was one couple): couples at the
 *    two-person price, the odd person at the single price.
 *  - The packages list their stops (the «features» chips), not «price for
 *    two» or «private car».
 *
 * Packages are found by their Arabic names as they were on 4 Dec. If one is
 * missing or its price is no longer the one above (the owner changed it in
 * the Studio meanwhile), nothing is written and no marker is set: the job
 * logs why and tries again on the next deploy, never overwriting his change.
 *
 * SAFETY (same pattern as recategorize-services.ts)
 *  - Runs once: a `site_settings` marker row; afterwards a logged no-op.
 *  - Advisory lock: one runner at a time; one transaction for every write.
 *  - Never fails the deploy (exit 0; `--strict` exits 1 for tests).
 *  - Runs before `next build` in start-production.sh, so the prerendered
 *    page already shows the result.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/nusa-penida-single-price.ts [--dry-run] [--strict] [--slug=…]
 */

import { and, eq, isNull } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { db } from '@/db'
import { activities, activityTiers, siteSettings } from '@/db/schema'

export const MARKER = 'datajob.nusa-penida-single-price-2026-12'
const LOCK_KEY = 2026120401

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const SLUG =
  argv.find((a) => a.startsWith('--slug='))?.slice('--slug='.length) ?? 'nusa-penida-island-tour'
const log = (...parts: unknown[]) => console.log('[nusa-penida-single-price]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: Nusa Penida single price',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

type L = { ar: string; en: string; id: string }
const L = (ar: string, en: string, id: string): L => ({ ar, en, id })

/** Lines about the car, the driver and the hotel pick-up (matched on Arabic). */
const DROP = new Set([
  'الاستقبال من الفندق والعودة',
  'سيارة داخل نوسا بينيدا',
  'سائق يتحدث الإنجليزية ويقوم بدور المرشد',
  'الوقود',
  'مواقف السيارات',
  'سيارة خاصة',
])

/**
 * People one booking may hold now that the odd person has a price (it was 2:
 * one couple). The approved page (v4) sold 1 to 10.
 */
const MAX_PARTY = 10

const W = [
  L('أنجل بيلابونج', "Angel's Billabong", "Angel's Billabong"),
  L('الشاطئ المكسور', 'Broken Beach', 'Broken Beach'),
  L('كيلينغكينغ', 'Kelingking', 'Kelingking'),
]

interface Plan {
  /** Arabic name on 4 Dec 2026. */
  was: string
  /** Price for two then, SAR minor units (the guard). */
  price: number
  /** null = back to draft (the private-car copy of a west tour). */
  keep: null | {
    name: L
    singlePriceMinor: number
    stops: L[]
    sortOrder: number
    popular: boolean
  }
}

const PLAN: Plan[] = [
  {
    was: 'غرب نوسا بينيدا – سيارة مشتركة',
    price: 32500,
    keep: {
      name: L('جولة غرب نوسا بينيدا', 'West Nusa Penida Tour', 'Tur Nusa Penida Barat'),
      singlePriceMinor: 18750,
      stops: [...W, L('كريستال باي', 'Crystal Bay', 'Crystal Bay')],
      sortOrder: 0,
      popular: true,
    },
  },
  { was: 'غرب نوسا بينيدا – سيارة خاصة', price: 42500, keep: null },
  {
    was: 'الغرب + السنوركلينج – سيارة مشتركة',
    price: 40000,
    keep: {
      name: L(
        'الغرب + السنوركلينج',
        'West Nusa Penida + Snorkeling',
        'Nusa Penida Barat + Snorkeling',
      ),
      singlePriceMinor: 23000,
      stops: [
        ...W,
        L('خليج مانتا', 'Manta Bay', 'Teluk Manta'),
        L('خليج غامات', 'Gamat Bay', 'Teluk Gamat'),
        L('كريستال باي', 'Crystal Bay', 'Crystal Bay'),
      ],
      sortOrder: 1,
      popular: false,
    },
  },
  { was: 'الغرب + السنوركلينج – سيارة خاصة', price: 47500, keep: null },
  {
    was: 'شرق نوسا بينيدا – سيارة خاصة',
    price: 44000,
    keep: {
      name: L('جولة شرق نوسا بينيدا', 'East Nusa Penida Tour', 'Tur Nusa Penida Timur'),
      singlePriceMinor: 25500,
      stops: [
        L('راجا ليما', 'Raja Lima', 'Raja Lima'),
        L('تلال تيليتابيز', 'Teletubbies Hill', 'Bukit Teletubbies'),
        L('بيت الشجرة', 'Tree House', 'Rumah Pohon'),
        L('شاطئ أتوه', 'Atuh Beach', 'Pantai Atuh'),
        L('شاطئ دايموند', 'Diamond Beach', 'Pantai Diamond'),
      ],
      sortOrder: 2,
      popular: false,
    },
  },
  {
    was: 'الشرق والغرب – سيارة خاصة',
    price: 46500,
    keep: {
      name: L('الشرق والغرب في يوم واحد', 'East & West in One Day', 'Timur & Barat dalam Sehari'),
      singlePriceMinor: 27000,
      stops: [
        ...W,
        L('بيت الشجرة', 'Tree House', 'Rumah Pohon'),
        L('شاطئ أتوه', 'Atuh Beach', 'Pantai Atuh'),
        L('شاطئ دايموند', 'Diamond Beach', 'Pantai Diamond'),
      ],
      sortOrder: 3,
      popular: false,
    },
  },
]

const SHORT = L(
  'رحلة يوم كامل إلى نوسا بينيدا بالقارب السريع لأجمل إطلالات الجزيرة وشواطئها؛ اختر جولة الغرب أو الشرق أو الاثنين معًا أو الغرب مع السنوركلينج.',
  "A full day on Nusa Penida by fast boat for the island's best viewpoints and beaches: choose the west, the east, both, or the west with snorkeling.",
  'Sehari penuh di Nusa Penida dengan fast boat ke panorama dan pantai terbaik pulau ini: pilih barat, timur, keduanya, atau barat dengan snorkeling.',
)

const DESCRIPTION = L(
  [
    'رحلة يوم كامل بالقارب السريع إلى نوسا بينيدا لأجمل إطلالات الجزيرة وشواطئها، والعودة حوالي 05:00 مساءً.',
    '',
    '### الباقات',
    '- **غرب نوسا بينيدا:** أنجل بيلابونج، الشاطئ المكسور، كيلينغكينغ، كريستال باي.',
    '- **الغرب + السنوركلينج:** أنجل بيلابونج، الشاطئ المكسور، كيلينغكينغ، والسنوركلينج في خليج مانتا وخليج غامات وكريستال باي.',
    '- **شرق نوسا بينيدا:** راجا ليما، تلال تيليتابيز، بيت الشجرة، شاطئ أتوه، شاطئ دايموند.',
    '- **الشرق والغرب:** أنجل بيلابونج، الشاطئ المكسور، كيلينغكينغ، بيت الشجرة، أتوه، دايموند.',
    '',
    'السعر للشخص الواحد، ولشخصين سعر أوفر، والأطفال أقل من 3 سنوات مجانًا.',
  ].join('\n'),
  [
    'A full day by fast boat to Nusa Penida for the island’s best viewpoints and beaches, back around 5:00 pm.',
    '',
    '### Packages',
    "- **West Nusa Penida:** Angel's Billabong, Broken Beach, Kelingking, Crystal Bay.",
    "- **West + snorkeling:** Angel's Billabong, Broken Beach, Kelingking, and snorkeling at Manta Bay, Gamat Bay and Crystal Bay.",
    '- **East Nusa Penida:** Raja Lima, Teletubbies Hill, Tree House, Atuh Beach, Diamond Beach.',
    "- **East & West:** Angel's Billabong, Broken Beach, Kelingking, Tree House, Atuh, Diamond.",
    '',
    'There is a price for one person, and two people pay less each. Children under 3 go free.',
  ].join('\n'),
  [
    'Sehari penuh dengan fast boat ke Nusa Penida untuk panorama dan pantai terbaik pulau ini, kembali sekitar pukul 17.00.',
    '',
    '### Paket',
    "- **Nusa Penida Barat:** Angel's Billabong, Broken Beach, Kelingking, Crystal Bay.",
    "- **Barat + snorkeling:** Angel's Billabong, Broken Beach, Kelingking, dan snorkeling di Teluk Manta, Teluk Gamat, dan Crystal Bay.",
    '- **Nusa Penida Timur:** Raja Lima, Bukit Teletubbies, Rumah Pohon, Pantai Atuh, Pantai Diamond.',
    "- **Timur & Barat:** Angel's Billabong, Broken Beach, Kelingking, Rumah Pohon, Atuh, Diamond.",
    '',
    'Ada harga untuk satu orang, dan dua orang lebih hemat per orang. Anak di bawah 3 tahun gratis.',
  ].join('\n'),
)

const PRICE_NOTE = L(
  'السعر للشخص الواحد، ولشخصين سعر أوفر',
  'One person has their own price; two people pay less each',
  'Ada harga untuk satu orang; dua orang lebih hemat per orang',
)

const MEETING = L(
  'ميناء القارب السريع — نرسل لك التفاصيل بعد تأكيد الحجز',
  'The fast-boat harbour — we send you the details once your booking is confirmed',
  'Pelabuhan fast boat — detailnya kami kirim setelah pemesanan dikonfirmasi',
)

type Line = Record<string, unknown> & { ar?: unknown }
const ar = (line: unknown) =>
  typeof line === 'object' && line !== null ? String((line as Line).ar ?? '').trim() : ''

/** A localized list without the car / driver / hotel lines. */
function withoutCar<T>(lines: T[] | null): T[] | null {
  return lines === null ? null : lines.filter((line) => !DROP.has(ar(line)))
}

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

/** Writes everything, or nothing (returns why not). */
async function run(): Promise<{ ok: true; changed: string[] } | { ok: false; why: string }> {
  const [activity] = await db
    .select()
    .from(activities)
    .where(and(eq(activities.slug, SLUG), isNull(activities.deletedAt)))
    .limit(1)
  if (!activity) return { ok: false, why: `no activity «${SLUG}»` }

  const tiers = await db
    .select()
    .from(activityTiers)
    .where(and(eq(activityTiers.activityId, activity.id), isNull(activityTiers.deletedAt)))

  const found = PLAN.map((step) => ({
    step,
    tier: tiers.find((tier) => ar(tier.name) === step.was) ?? null,
  }))
  const missing = found.filter((f) => f.tier === null).map((f) => f.step.was)
  if (missing.length > 0) return { ok: false, why: `package not found: ${missing.join(' | ')}` }
  const moved = found.filter(
    (f) => f.tier !== null && (f.tier.priceMinor !== f.step.price || f.tier.currency !== 'SAR'),
  )
  if (moved.length > 0) {
    return {
      ok: false,
      why: `price changed since 4 Dec: ${moved.map((f) => `${f.step.was} = ${f.tier?.priceMinor} ${f.tier?.currency}`).join(' | ')}`,
    }
  }

  const changed: string[] = []
  for (const { step, tier } of found) {
    if (!tier) continue
    changed.push(
      step.keep
        ? `${step.was} → ${step.keep.name.ar} (2: ${step.price / 100}, 1: ${step.keep.singlePriceMinor / 100} SAR)`
        : `${step.was} → draft`,
    )
  }
  changed.push(`${SLUG}: car / driver / hotel lines removed; description, meeting point, notes`)
  if (dryRun) return { ok: true, changed }

  await db.transaction(async (tx) => {
    for (const { step, tier } of found) {
      if (!tier) continue
      if (step.keep === null) {
        await tx
          .update(activityTiers)
          .set({ status: 'draft', isPopular: false, updatedAt: new Date() })
          .where(eq(activityTiers.id, tier.id))
        await writeAudit(
          {
            actor: SYSTEM,
            action: 'activity_tier.update',
            entityType: 'activity_tier',
            entityId: tier.id,
            before: { status: tier.status },
            after: { status: 'draft', reason: 'cars off the Nusa Penida page (owner, Dec 2026)' },
          },
          tx,
        )
        continue
      }
      const after = {
        name: step.keep.name,
        singlePriceMinor: step.keep.singlePriceMinor,
        features: step.keep.stops,
        includes: withoutCar(tier.includes),
        isPopular: step.keep.popular,
        sortOrder: step.keep.sortOrder,
        minGuests: 1,
        maxGuests: MAX_PARTY,
      }
      await tx
        .update(activityTiers)
        .set({ ...after, updatedAt: new Date() })
        .where(eq(activityTiers.id, tier.id))
      await writeAudit(
        {
          actor: SYSTEM,
          action: 'activity_tier.update',
          entityType: 'activity_tier',
          entityId: tier.id,
          before: {
            name: tier.name,
            singlePriceMinor: tier.singlePriceMinor,
            features: tier.features,
            includes: tier.includes,
            isPopular: tier.isPopular,
            sortOrder: tier.sortOrder,
            minGuests: tier.minGuests,
            maxGuests: tier.maxGuests,
          },
          after,
        },
        tx,
      )
    }

    const notes = (activity.importantNotes ?? []).map((line) =>
      ar(line) === 'جميع الأسعار لشخصين' ? { ...(line as object), ...PRICE_NOTE } : line,
    )
    const after = {
      included: withoutCar(activity.included),
      importantNotes: notes,
      shortDescription: SHORT,
      description: DESCRIPTION,
      meetingPoint: MEETING,
      meetingTimeNote: null,
      minGuests: 1,
    }
    await tx
      .update(activities)
      .set({ ...after, updatedAt: new Date() } as Partial<typeof activities.$inferInsert>)
      .where(eq(activities.id, activity.id))
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'activity.update',
        entityType: 'activity',
        entityId: activity.id,
        before: {
          included: activity.included,
          importantNotes: activity.importantNotes,
          shortDescription: activity.shortDescription,
          description: activity.description,
          meetingPoint: activity.meetingPoint,
          meetingTimeNote: activity.meetingTimeNote,
          minGuests: activity.minGuests,
        },
        after,
      },
      tx,
    )
  })
  return { ok: true, changed }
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
    const result = await run()
    if (!result.ok) {
      log(`not applied: ${result.why} — retried on the next deploy`)
      return strict ? 1 : 0
    }
    for (const line of result.changed) log(`${dryRun ? 'would change' : 'changed'}: ${line}`)
    if (dryRun) return 0
    await db
      .insert(siteSettings)
      .values({ key: MARKER, value: { doneAt: new Date().toISOString(), changed: result.changed } })
    log('done')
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
      '[nusa-penida-single-price] FAILED:',
      error instanceof Error ? error.message : error,
    )
    process.exit(strict ? 1 : 0)
  })
