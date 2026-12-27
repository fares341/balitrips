/**
 * Read-side content queries.
 *
 * Every function here answers one page's question and returns a DTO from
 * `./types.ts`. Three rules hold without exception:
 *
 *  1. **Only live rows.** `status = 'published'` AND `deleted_at IS NULL`, on
 *     every table that carries them, in every query — including the joined
 *     side. An unpublished activity must not surface as day 3 of a published
 *     itinerary, and a soft-deleted one must not surface at all.
 *  2. **No implicit fallbacks.** A missing slug returns `null` and the page
 *     calls `notFound()`. The prototype's `findActivity(id) || ACTIVITIES[0]`
 *     returned 200 with the wrong record for every bad URL, which is duplicate
 *     content at best and a wrong booking at worst.
 *  3. **No request-scoped state.** Nothing reads cookies or headers, so pages
 *     built on these queries stay statically renderable and cacheable at the
 *     edge. Entitlement filtering happens above this layer, in
 *     `@/lib/entitlements`.
 *
 * Related rows are fetched as a second keyed query rather than a wide join, so
 * a three-category activity is one row rather than three, and the caller never
 * has to de-duplicate.
 */

import { normaliseTierPrices } from '@/lib/itineraries/tiers'
import { normaliseAreas } from '@/lib/itineraries/areas'
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm'

import { alias } from 'drizzle-orm/pg-core'

import { db } from '@/db'
import {
  activities,
  activityCategories,
  activityImages,
  activityTags,
  activityTiers,
  articleCategories,
  articles,
  categories,
  driverVehicles,
  itineraries,
  itineraryDays,
  itineraryPackageLinks,
  itineraryRegions,
  landmarks,
  mapPlaces,
  mapPlaceExtraCategories,
  mapPlaceSubcategories,
  media,
  packageActivities,
  packageRegions,
  packages,
  placeTags,
  regions,
  reviews,
  tags,
} from '@/db/schema'
import { isIconName, type IconName } from '@/components/ui/icon'
import { fallbackLocale, type Locale } from '@/i18n/config'
import type { VehicleClass } from '@/lib/booking-rules'
import type {
  ActivityDetail,
  ActivitySummary,
  ArticleCategoryDto,
  ArticleDetail,
  ArticleSummary,
  CategoryDto,
  CategoryRef,
  DriverVehicleDto,
  FaqEntry,
  ItineraryDayDto,
  ItineraryDetail,
  ItinerarySummary,
  LandmarkDto,
  ListActivitiesOptions,
  ListArticlesOptions,
  ListLandmarksOptions,
  LocalizedText,
  MediaDto,
  PackageDetail,
  PackageSummary,
  PricingMode,
  RegionDto,
  RegionRef,
  ReviewDto,
  SearchHit,
} from './types'
import { entityHref } from './types'
import { placeAccess, type FullMapPlace } from '@/lib/entitlements/redaction'
import type { MapTaxonomy } from '@/lib/search/query'
import {
  buildSrcSet,
  derivativeKey,
  fallbackRung,
  isExternalKey,
  isUnoptimised,
  rungsFor,
} from '@/lib/media/ladder'
import { loadActivityAddons } from '@/lib/booking/addons'
import { loadTierIncluded } from '@/lib/booking/included'
import { loadSeasons } from '@/lib/booking/extras'
import { tierPricing } from '@/lib/booking/price'
import {
  activityStatus,
  activityVisibility,
  LISTED_STATUSES,
  PAGE_STATUSES,
} from './activity-status'
import { resolveChildAges } from './child-ages'
import { fromPrice, type FromPriceTier } from './from-price'
import { parseVideoUrl } from './video'
import { imageFileKey } from './image-dedupe'
import { googlePhotosEnabled } from '@/lib/google-places/config'
import { googleCapReached } from '@/lib/google-places/usage'
import { isUsableMatch, resolvePlaceImages, type OwnImage } from '@/lib/google-places/photo-urls'
import { directionsUrl } from '@/lib/map/directions'
import { widelySharedMediaIds } from '@/lib/map/shared-media'
import { unlessShared } from '@/lib/map/shared-media-rule'

// ---------------------------------------------------------------------------
// Shared predicates
// ---------------------------------------------------------------------------

const PUBLISHED = 'published'

/**
 * Activities in lists, search, "similar" and day plans: published, plus the
 * ones marked unavailable (shown, not bookable). Hidden ones open by link only
 * (`PAGE_ACTIVITY`). See `./activity-status`.
 */
const LIVE_ACTIVITY = and(
  inArray(activities.status, [...LISTED_STATUSES]),
  isNull(activities.deletedAt),
)
const PAGE_ACTIVITY = and(
  inArray(activities.status, [...PAGE_STATUSES]),
  isNull(activities.deletedAt),
)
const LIVE_ITINERARY = and(eq(itineraries.status, PUBLISHED), isNull(itineraries.deletedAt))
const LIVE_PACKAGE = and(eq(packages.status, PUBLISHED), isNull(packages.deletedAt))
const LIVE_LANDMARK = and(eq(landmarks.status, PUBLISHED), isNull(landmarks.deletedAt))
const LIVE_ARTICLE = and(eq(articles.status, PUBLISHED), isNull(articles.deletedAt))
// `is_hidden` يخفي المكان عن الخريطة والبحث دون إلغاء نشره (مغلق مؤقتاً مثلاً).
const LIVE_PLACE = and(
  eq(mapPlaces.status, PUBLISHED),
  isNull(mapPlaces.deletedAt),
  eq(mapPlaces.isHidden, false),
)
/** المنطقة العامة التي يقع فيها الحي (Kuta ← جنوب بالي). */
const parentRegion = alias(regions, 'parent_region')

function isUuidLike(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)
}

/** روابط فيديو https فقط من مصادر تُضمَّن (YouTube/Vimeo) أو ملف mp4/webm. */
function isSafeVideoUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  // فيديو مرفوع من لوحة التحكم في التطوير المحلي (بلا تخزين خارجي).
  if (/^\/media\/videos\/[\w/-]+\.(mp4|webm)$/i.test(value)) return true
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return false
    return (
      /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/.test(url.hostname) ||
      /\.(mp4|webm)$/i.test(url.pathname)
    )
  } catch {
    return false
  }
}

const LIVE_REVIEW = and(eq(reviews.isPublished, true), isNull(reviews.deletedAt))

/** Default page size for the catalogue lists. */
const DEFAULT_LIMIT = 60
const SEARCH_LIMIT = 12

// ---------------------------------------------------------------------------
// Row → DTO mapping
// ---------------------------------------------------------------------------

type MediaRow = typeof media.$inferSelect
type RegionRow = typeof regions.$inferSelect
type ActivityRow = typeof activities.$inferSelect

/**
 * Public CDN base for the images bucket.
 *
 * Read once at module scope. When it is unset — local development against a
 * seeded database with no Spaces credentials — object keys resolve to
 * same-origin paths so `next dev` can serve them out of `public/`.
 */
const CDN_BASE = (process.env.NEXT_PUBLIC_CDN_URL ?? '').replace(/\/+$/, '')

/**
 * A free photo (#51 «Find free photos»: `media.source` is set) rather than our
 * own upload. Read defensively so this works before and after migration 0041.
 */
function isFreePhoto(row: MediaRow | null | undefined): boolean {
  const source = (row as { source?: unknown } | null | undefined)?.source
  return typeof source === 'string' && source !== ''
}

export function mediaUrl(objectKey: string): string {
  // Hotlinked photo (Unsplash): the URL itself, never through our CDN.
  if (isExternalKey(objectKey)) return objectKey
  const key = objectKey.replace(/^\/+/, '')
  return CDN_BASE === '' ? `/${key}` : `${CDN_BASE}/${key}`
}

export function toMedia(row: MediaRow | null | undefined): MediaDto | null {
  // A soft-deleted image is treated as no image rather than a dead URL: the
  // FK is nullable and `<Photo>` already renders a neutral placeholder.
  if (!row || row.deletedAt !== null) return null

  /**
   * Serve a ladder rung, not the original.
   *
   * The originals are what the photographer shot -- 3840px, 1-1.6 MB each.
   * Pointing `url` at them made the home page 95 MB across 36 images, which
   * on a mobile connection is not a slow page but an unreachable one. Every
   * rung was already being generated on upload and none was ever requested.
   *
   * 1280 rather than the widest rung, because this is the single URL used by
   * anything that ignores srcset -- crawlers, mail clients, older browsers --
   * and it is wide enough for a full-bleed hero on a laptop at about a tenth
   * the bytes.
   *
   * WebP for the fallback: every browser released since 2020 supports it, and
   * the ladder holds no JPEG rungs, so the only other option is the original.
   *
   * An object stored without a ladder (uploaded while the sharp encoder was
   * missing) has no rungs at all, so it keeps the original and emits no
   * srcset. Requesting a width that was never written is a 404.
   */
  const optimised = !isUnoptimised(row.objectKey)

  return {
    id: row.id,
    url: optimised
      ? mediaUrl(derivativeKey(row.id, fallbackRung(row.width), 'webp'))
      : mediaUrl(row.objectKey),
    srcSetAvif: optimised ? buildSrcSet(row.id, row.width, 'avif', mediaUrl) : null,
    srcSetWebp: optimised ? buildSrcSet(row.id, row.width, 'webp', mediaUrl) : null,
    alt: row.alt,
    width: row.width,
    height: row.height,
    blurhash: row.blurhash,
    credit: row.credit,
  }
}

/**
 * A ladder rung at least `minWidth` wide (WebP), for places that take one URL
 * rather than a srcset. Falls back to the stored object when it has no ladder.
 * Final QA, Nov 2026: home guide cards and Studio-picked slot images pointed at
 * `original.jpg` (1–1.6 MB each, ~5 MB of the home page) while 50–200 KB rungs
 * already existed.
 */
export function ladderUrl(
  row: { id: string; objectKey: string; width: number },
  minWidth: number,
): string {
  if (isUnoptimised(row.objectKey)) return mediaUrl(row.objectKey)
  const rungs = rungsFor(row.width)
  const rung =
    rungs.find((w) => w >= minWidth) ?? rungs[rungs.length - 1] ?? fallbackRung(row.width)
  return mediaUrl(derivativeKey(row.id, rung, 'webp'))
}

/** The smallest ladder rung at least 320px wide: a card thumbnail, not a hero. */
export function thumbUrl(row: MediaRow | null | undefined): string | null {
  if (!row || row.deletedAt !== null) return null
  if (isUnoptimised(row.objectKey)) return mediaUrl(row.objectKey)
  const rungs = rungsFor(row.width)
  const rung = rungs.find((w) => w >= 320) ?? rungs[rungs.length - 1] ?? fallbackRung(row.width)
  return mediaUrl(derivativeKey(row.id, rung, 'webp'))
}

function toRegionRef(row: RegionRow | null | undefined): RegionRef | null {
  if (!row) return null
  return { id: row.id, key: row.key, label: row.label }
}

/**
 * A stored list, without the lines switched off in the Studio (`hidden`).
 * Other per-line fields (`pkg`, the package a line belongs to) are kept.
 */
function toLocalizedList<T extends LocalizedText>(value: T[] | null | undefined): T[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (line) =>
      typeof line === 'object' && line !== null && (line as { hidden?: unknown }).hidden !== true,
  )
}

function toFaq(value: FaqEntry[] | null | undefined): FaqEntry[] {
  return toLocalizedList(value as (FaqEntry & LocalizedText)[] | null | undefined) as FaqEntry[]
}

function toIconNames(value: string[] | null | undefined): IconName[] {
  if (!Array.isArray(value)) return []
  return value.filter(isIconName)
}

function toPricingMode(value: string): PricingMode {
  return value === 'per_guest' ? 'per_guest' : 'flat'
}

const VEHICLE_CLASSES = new Set<string>(['sedan', 'suv', 'van'])

function isVehicleClass(value: string): value is VehicleClass {
  return VEHICLE_CLASSES.has(value)
}

function toActivitySummary(
  row: ActivityRow,
  region: RegionRow | null,
  hero: MediaRow | null,
  cats: CategoryRef[],
  tiers: readonly FromPriceTier[],
): ActivitySummary {
  // The owner's main category leads (card chip, breadcrumbs); the rest follow.
  const primary = row.primaryCategoryId
  const ordered =
    primary === null
      ? cats
      : [...cats.filter((c) => c.id === primary), ...cats.filter((c) => c.id !== primary)]
  // The «from» price and its unit come from the packages (see from-price.ts);
  // an activity with nothing to sell has none, and its price reads as 0.
  const from = fromPrice({ priceMinor: row.priceMinor ?? 0, currency: row.currency }, tiers)
  return {
    id: row.id,
    slug: row.slug,
    href: entityHref('activity', row.slug),
    name: row.name,
    area: row.area,
    duration: row.duration,
    region: toRegionRef(region),
    categories: ordered,
    priceMinor: from?.priceMinor ?? 0,
    currency: row.currency,
    from,
    rating: row.rating,
    reviewCount: row.reviewCount,
    hero: toMedia(hero),
    blurb: row.description,
    shortDescription: row.shortDescription,
    mostPopular: row.isMostPopular,
    // Booking switched off, or nothing to sell: both read «not available now».
    unavailable: activityStatus(row.status) === 'unavailable' || from === null,
  }
}

// ---------------------------------------------------------------------------
// SQL helpers
// ---------------------------------------------------------------------------

/**
 * A localized jsonb field resolved to text, inside SQL.
 *
 * Mirrors `pick()` from `./localize.ts`: requested locale, then English, then
 * the row's stable key. Used for ORDER BY and for ILIKE matching so the
 * database sorts and filters on the same string the page renders.
 *
 * The `::text` cast is load-bearing — `->>` is overloaded on `text` and
 * `integer`, and an untyped bind parameter leaves Postgres unable to pick.
 */
function localizedText(
  column: SQL | unknown,
  locale: Locale,
  fallback: SQL | unknown,
): SQL<string> {
  return sql<string>`coalesce(nullif(${column} ->> ${locale}::text, ''), nullif(${column} ->> ${fallbackLocale}::text, ''), ${fallback})`
}

/** Case-insensitive contains, against the requested locale and English. */
function matchesLocalized(column: SQL | unknown, locale: Locale, needle: string): SQL {
  const pattern = `%${escapeLike(needle)}%`
  return sql`((${column} ->> ${locale}::text) ilike ${pattern} escape '\\' or (${column} ->> ${fallbackLocale}::text) ilike ${pattern} escape '\\')`
}

/**
 * Neutralise LIKE wildcards in user input.
 *
 * Without this a search for "%" matches the entire catalogue and a search for
 * "100%_" degrades into a table scan with a meaningless result.
 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

function clampLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) return fallback
  if (!Number.isFinite(limit) || limit <= 0) return fallback
  return Math.min(Math.floor(limit), 200)
}

function clampOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset) || offset <= 0) return 0
  return Math.floor(offset)
}

/** `null` when the caller passed nothing or the design's "all" sentinel. */
function normalizeKey(key: string | null | undefined): string | null {
  if (key === undefined || key === null) return null
  const trimmed = key.trim()
  if (trimmed === '' || trimmed === 'all') return null
  return trimmed
}

function normalizeQuery(q: string | null | undefined): string | null {
  if (!q) return null
  const trimmed = q.trim()
  return trimmed === '' ? null : trimmed
}

/** Restore the caller's ordering after an `inArray` fetch, which has none. */
function orderByIds<T>(
  items: readonly T[],
  ids: readonly string[],
  idOf: (item: T) => string,
): T[] {
  const byId = new Map(items.map((item) => [idOf(item), item]))
  const out: T[] = []
  for (const id of ids) {
    const found = byId.get(id)
    if (found !== undefined) out.push(found)
  }
  return out
}

// ---------------------------------------------------------------------------
// Keyed sub-fetches
// ---------------------------------------------------------------------------

async function categoriesByActivity(
  activityIds: readonly string[],
): Promise<Map<string, CategoryRef[]>> {
  const out = new Map<string, CategoryRef[]>()
  if (activityIds.length === 0) return out

  const rows = await db
    .select({
      activityId: activityCategories.activityId,
      id: categories.id,
      key: categories.key,
      label: categories.label,
      icon: categories.icon,
      sortOrder: categories.sortOrder,
    })
    .from(activityCategories)
    .innerJoin(categories, eq(categories.id, activityCategories.categoryId))
    .where(inArray(activityCategories.activityId, [...activityIds]))
    .orderBy(asc(categories.sortOrder), asc(categories.key))

  for (const row of rows) {
    const list = out.get(row.activityId) ?? []
    list.push({
      id: row.id,
      key: row.key,
      label: row.label,
      icon: row.icon !== null && isIconName(row.icon) ? row.icon : null,
    })
    out.set(row.activityId, list)
  }
  return out
}

type TierRow = typeof activityTiers.$inferSelect

function toFromTier(tier: TierRow): FromPriceTier {
  return {
    key: tier.key,
    nameEn: tier.name?.en ?? null,
    priceMinor: tier.priceMinor ?? 0,
    currency: tier.currency,
    pricing: tierPricing(tier.pricingMode),
    singlePriceMinor: tier.singlePriceMinor,
    groupMax: tier.groupMax,
    available: tier.available,
    isPopular: tier.isPopular,
    sortOrder: tier.sortOrder,
  }
}

/** Published packages of each activity, as the «from» price reads them. */
async function fromTiersByActivity(
  activityIds: readonly string[],
): Promise<Map<string, FromPriceTier[]>> {
  const out = new Map<string, FromPriceTier[]>()
  if (activityIds.length === 0) return out
  const rows = await db
    .select()
    .from(activityTiers)
    .where(
      and(
        inArray(activityTiers.activityId, [...activityIds]),
        eq(activityTiers.status, 'published'),
        isNull(activityTiers.deletedAt),
      ),
    )
    .orderBy(asc(activityTiers.sortOrder), asc(activityTiers.priceMinor))
  for (const row of rows) {
    const list = out.get(row.activityId) ?? []
    list.push(toFromTier(row))
    out.set(row.activityId, list)
  }
  return out
}

async function regionsByOwner(
  kind: 'itinerary' | 'package',
  ownerIds: readonly string[],
): Promise<Map<string, RegionRef[]>> {
  const out = new Map<string, RegionRef[]>()
  if (ownerIds.length === 0) return out

  const rows =
    kind === 'itinerary'
      ? await db
          .select({
            ownerId: itineraryRegions.itineraryId,
            id: regions.id,
            key: regions.key,
            label: regions.label,
            sortOrder: regions.sortOrder,
          })
          .from(itineraryRegions)
          .innerJoin(regions, eq(regions.id, itineraryRegions.regionId))
          .where(inArray(itineraryRegions.itineraryId, [...ownerIds]))
          .orderBy(asc(regions.sortOrder), asc(regions.key))
      : await db
          .select({
            ownerId: packageRegions.packageId,
            id: regions.id,
            key: regions.key,
            label: regions.label,
            sortOrder: regions.sortOrder,
          })
          .from(packageRegions)
          .innerJoin(regions, eq(regions.id, packageRegions.regionId))
          .where(inArray(packageRegions.packageId, [...ownerIds]))
          .orderBy(asc(regions.sortOrder), asc(regions.key))

  for (const row of rows) {
    const list = out.get(row.ownerId) ?? []
    list.push({ id: row.id, key: row.key, label: row.label })
    out.set(row.ownerId, list)
  }
  return out
}

/**
 * Load full activity summaries for an arbitrary id set.
 *
 * Shared by the itinerary day plan, the package contents and
 * `similarActivities`, so all three enforce the same published filter and
 * return the same shape a listing page renders.
 */
async function activitySummariesByIds(
  ids: readonly string[],
): Promise<Map<string, ActivitySummary>> {
  const out = new Map<string, ActivitySummary>()
  if (ids.length === 0) return out

  const rows = await db
    .select({ activity: activities, region: regions, hero: media })
    .from(activities)
    .leftJoin(regions, eq(regions.id, activities.regionId))
    .leftJoin(media, eq(media.id, activities.heroImageId))
    .where(and(LIVE_ACTIVITY, inArray(activities.id, [...ids])))

  const [cats, tiers] = await Promise.all([
    categoriesByActivity(rows.map((r) => r.activity.id)),
    fromTiersByActivity(rows.map((r) => r.activity.id)),
  ])

  for (const row of rows) {
    out.set(
      row.activity.id,
      toActivitySummary(
        row.activity,
        row.region,
        row.hero,
        cats.get(row.activity.id) ?? [],
        tiers.get(row.activity.id) ?? [],
      ),
    )
  }
  return out
}

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

/**
 * المناطق المفعّلة فقط — المعطّلة من لوحة التحكم لا تظهر للزوار.
 * افتراضياً المناطق العامة وحدها (تبويبات الرئيسية، استكشف)؛ `includeAreas`
 * يضيف الأحياء (Kuta، Seminyak…) لنموذج الطلب المخصص.
 */
export async function listRegions(options: { includeAreas?: boolean } = {}): Promise<RegionDto[]> {
  const rows = await db
    .select()
    .from(regions)
    .where(
      options.includeAreas === true
        ? eq(regions.status, 'active')
        : and(eq(regions.status, 'active'), isNull(regions.parentId)),
    )
    .orderBy(asc(regions.sortOrder), asc(regions.key))

  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    sortOrder: row.sortOrder,
  }))
}

/** Each area's broad region (`ubud` → `central`); a broad region maps to itself. */
export async function regionParentKeys(): Promise<Map<string, string>> {
  const rows = await db
    .select({ key: regions.key, parentKey: parentRegion.key })
    .from(regions)
    .leftJoin(parentRegion, eq(parentRegion.id, regions.parentId))
  return new Map(rows.map((row) => [row.key, row.parentKey ?? row.key]))
}

export async function listCategories(): Promise<CategoryDto[]> {
  const rows = await db
    .select()
    .from(categories)
    .orderBy(asc(categories.sortOrder), asc(categories.key))

  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    icon: row.icon !== null && isIconName(row.icon) ? row.icon : null,
    sortOrder: row.sortOrder,
  }))
}

export async function listArticleCategories(): Promise<ArticleCategoryDto[]> {
  const rows = await db
    .select()
    .from(articleCategories)
    .orderBy(asc(articleCategories.sortOrder), asc(articleCategories.key))

  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    sortOrder: row.sortOrder,
  }))
}

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

export async function listActivities(
  options: ListActivitiesOptions = {},
): Promise<ActivitySummary[]> {
  const locale = options.locale ?? fallbackLocale
  const categoryKey = normalizeKey(options.categoryKey)
  const limit = clampLimit(options.limit, DEFAULT_LIMIT)
  const offset = clampOffset(options.offset)

  const filters: (SQL | undefined)[] = [LIVE_ACTIVITY]

  if (categoryKey !== null) {
    // EXISTS rather than a join: an activity in three categories must still
    // come back as one row, and the join would silently triple it.
    filters.push(
      sql`exists (
        select 1 from ${activityCategories}
        inner join ${categories} on ${categories.id} = ${activityCategories.categoryId}
        where ${activityCategories.activityId} = ${activities.id}
          and ${categories.key} = ${categoryKey}
      )`,
    )
  }

  /**
   * Sort order.
   *
   * 'region' orders by the *translated* label with the region key as the
   * final tiebreak — the handoff sorted by the raw English key, so the
   * Arabic and Indonesian catalogues came back in an order that matched
   * neither their alphabet nor any label on the page.
   */
  const nameOrder = localizedText(activities.name, locale, activities.slug)
  const order: SQL[] = (() => {
    switch (options.sort) {
      case 'top':
        return [
          sql`${activities.rating} desc nulls last`,
          sql`${activities.reviewCount} desc`,
          asc(nameOrder),
        ]
      case 'price':
        return [asc(activities.priceMinor), asc(nameOrder)]
      case 'region':
        return [
          asc(localizedText(regions.label, locale, regions.key)),
          asc(activities.sortOrder),
          asc(nameOrder),
        ]
      default:
        // The owner's order, with "featured" activities first.
        return [
          desc(activities.isFeatured),
          asc(activities.sortOrder),
          sql`${activities.rating} desc nulls last`,
          asc(nameOrder),
        ]
    }
  })()

  const rows = await db
    .select({ activity: activities, region: regions, hero: media })
    .from(activities)
    .leftJoin(regions, eq(regions.id, activities.regionId))
    .leftJoin(media, eq(media.id, activities.heroImageId))
    .where(and(...filters))
    .orderBy(...order)
    .limit(limit)
    .offset(offset)

  const [cats, tiers] = await Promise.all([
    categoriesByActivity(rows.map((r) => r.activity.id)),
    fromTiersByActivity(rows.map((r) => r.activity.id)),
  ])

  return rows.map((row) =>
    toActivitySummary(
      row.activity,
      row.region,
      row.hero,
      cats.get(row.activity.id) ?? [],
      tiers.get(row.activity.id) ?? [],
    ),
  )
}

/**
 * Approximate location of an activity: its region's centre, or the parent
 * region's. Never a map place's exact coordinates — those are gated.
 */
async function regionCenter(
  region: RegionRow | null,
): Promise<{ lat: number; lon: number } | null> {
  if (!region) return null
  if (region.centerLat !== null && region.centerLon !== null) {
    return { lat: region.centerLat, lon: region.centerLon }
  }
  if (region.parentId === null) return null
  const [parent] = await db
    .select({ lat: regions.centerLat, lon: regions.centerLon })
    .from(regions)
    .where(eq(regions.id, region.parentId))
    .limit(1)
  return parent && parent.lat !== null && parent.lon !== null
    ? { lat: parent.lat, lon: parent.lon }
    : null
}

export async function getActivityBySlug(
  slug: string,
  options: { includeDraft?: boolean } = {},
): Promise<ActivityDetail | null> {
  // Staff preview (v2): any status that is not deleted; never bookable then.
  const scope = options.includeDraft === true ? isNull(activities.deletedAt) : PAGE_ACTIVITY
  const rows = await db
    .select({ activity: activities, region: regions, hero: media })
    .from(activities)
    .leftJoin(regions, eq(regions.id, activities.regionId))
    .leftJoin(media, eq(media.id, activities.heroImageId))
    .where(and(scope, eq(activities.slug, slug)))
    .limit(1)

  const row = rows[0]
  if (!row) return null

  const [cats, gallery, tierRows, addonRows, tagRows, mobileHero] = await Promise.all([
    categoriesByActivity([row.activity.id]),
    db
      .select({ image: media })
      .from(activityImages)
      .innerJoin(media, eq(media.id, activityImages.mediaId))
      .where(and(eq(activityImages.activityId, row.activity.id), isNull(media.deletedAt)))
      .orderBy(asc(activityImages.sortOrder)),
    /**
     * Published tiers only, in the owner's order (dragged in the Studio);
     * the price breaks a tie, so rows never ordered keep reading as a ladder.
     */
    db
      .select()
      .from(activityTiers)
      .where(
        and(
          eq(activityTiers.activityId, row.activity.id),
          eq(activityTiers.status, 'published'),
          isNull(activityTiers.deletedAt),
        ),
      )
      .orderBy(asc(activityTiers.sortOrder), asc(activityTiers.priceMinor)),
    loadActivityAddons([row.activity.id]),
    db
      .select({ id: tags.id, key: tags.key, label: tags.label })
      .from(activityTags)
      .innerJoin(tags, and(eq(tags.id, activityTags.tagId), eq(tags.status, 'active')))
      .where(eq(activityTags.activityId, row.activity.id))
      .orderBy(asc(tags.sortOrder), asc(tags.key)),
    row.activity.mobileHeroImageId === null
      ? Promise.resolve(null)
      : db
          .select()
          .from(media)
          .where(eq(media.id, row.activity.mobileHeroImageId))
          .limit(1)
          .then((found) => found[0] ?? null),
  ])

  // Activities the packages include: only ones that can be booked are sold.
  const includedByTier = await loadTierIncluded(tierRows.map((tier) => tier.id))
  const seasonsByTier = await loadSeasons(tierRows.map((tier) => tier.id))
  const includedIds = [...new Set([...includedByTier.values()].flat().map((e) => e.activityId))]
  const includedRows =
    includedIds.length === 0
      ? []
      : await db
          .select({
            id: activities.id,
            slug: activities.slug,
            name: activities.name,
            duration: activities.duration,
            timeSlots: activities.timeSlots,
            status: activities.status,
          })
          .from(activities)
          .where(and(inArray(activities.id, includedIds), isNull(activities.deletedAt)))
  const includedById = new Map(
    includedRows
      .filter((included) => activityVisibility(included.status).bookable)
      .map((included) => [included.id, included]),
  )
  const addonImageIds = [
    ...new Set(
      (addonRows.get(row.activity.id) ?? [])
        .map((addon) => addon.imageId)
        .filter((id): id is string => id !== null),
    ),
  ]
  // Package pictures and the share picture (v2).
  const extraImageIds = [
    ...new Set(
      [
        ...tierRows.map((tier) => tier.imageId),
        ...tierRows.flatMap((tier) => (Array.isArray(tier.galleryIds) ? tier.galleryIds : [])),
        row.activity.ogImageId,
      ].filter((id): id is string => id !== null),
    ),
  ]
  const extraImages =
    extraImageIds.length === 0
      ? new Map<string, MediaDto>()
      : new Map(
          (
            await db
              .select()
              .from(media)
              .where(and(inArray(media.id, extraImageIds), isNull(media.deletedAt)))
          )
            .map((image) => toMedia(image))
            .filter((image): image is MediaDto => image !== null)
            .map((image) => [image.id, image]),
        )
  const addonImages =
    addonImageIds.length === 0
      ? new Map<string, MediaDto>()
      : new Map(
          (await db.select().from(media).where(inArray(media.id, addonImageIds)))
            .map((image) => toMedia(image))
            .filter((image): image is MediaDto => image !== null)
            .map((image) => [image.id, image]),
        )

  const summary = toActivitySummary(
    row.activity,
    row.region,
    row.hero,
    cats.get(row.activity.id) ?? [],
    tierRows.map(toFromTier),
  )

  const galleryDtos = gallery.map((g) => toMedia(g.image)).filter((m): m is MediaDto => m !== null)

  const a = row.activity
  const visibility = activityVisibility(a.status)
  // Only a live activity other than this one gets a banner.
  const promo =
    a.promoActivityId !== null && a.promoActivityId !== a.id
      ? ((await activitySummariesByIds([a.promoActivityId])).get(a.promoActivityId) ?? null)
      : null
  return {
    ...summary,
    status: activityStatus(a.status),
    // Nothing to sell (no priced, available package and no base price):
    // the page shows the «ask us» panel instead of a 0 total and a live
    // «Book now» button.
    bookable: visibility.bookable && summary.from !== null,
    description: a.description,
    headline: a.headline,
    highlights: toLocalizedList(a.highlights),
    suitableFor: toLocalizedList(a.suitableFor),
    importantNotes: toLocalizedList(a.importantNotes),
    whatToBring: toLocalizedList(a.whatToBring),
    ageConditions: toLocalizedList(a.ageConditions),
    meeting: {
      address: a.meetingPoint,
      lat: a.meetingLat,
      lng: a.meetingLng,
      mapUrl: googleMapsUrl(a.meetingMapUrl, a.meetingLat, a.meetingLng, a.meetingPoint),
      timeNote: a.meetingTimeNote,
    },
    instantConfirmation: a.instantConfirmation,
    freeCancellationHours:
      a.freeCancellationHours !== null && a.freeCancellationHours > 0
        ? a.freeCancellationHours
        : null,
    minGuests: Math.max(1, a.minGuests),
    transportZone: a.transportZone ?? null,
    // Default band 3–11 (infants under 3 free, 12+ adult) unless set per activity.
    childAges: {
      ...resolveChildAges(a.childAgeMin, a.childAgeMax),
      // False = the site-wide default band, not one the owner set for this
      // activity: the page then names no ages (its own typed rules do).
      explicit: a.childAgeMin !== null || a.childAgeMax !== null,
    },
    mobileHero: toMedia(mobileHero),
    promo,
    video: parseVideoUrl(a.videoUrl),
    tags: tagRows,
    included: toLocalizedList(row.activity.included),
    excluded: toLocalizedList(row.activity.excluded),
    faq: toFaq(row.activity.faq),
    cancellationPolicy: row.activity.cancellationPolicy,
    timeSlots: Array.isArray(row.activity.timeSlots) ? row.activity.timeSlots : [],
    leadTimeHours: row.activity.leadTimeHours,
    minAdvanceDays: row.activity.minAdvanceDays,
    bookingCutoff: row.activity.bookingCutoff,
    maxGuests: row.activity.maxGuests,
    multiDay: row.activity.multiDay,
    location: await regionCenter(row.region),
    addons: (addonRows.get(row.activity.id) ?? []).map((addon) => ({
      id: addon.id,
      name: addon.name,
      description: addon.description,
      priceMinor: addon.priceMinor,
      currency: addon.currency,
      pricing: addon.pricing,
      maxQty: addon.maxQty,
      onlyPackages: [...addon.onlyPackages],
      requiresAddonId: addon.requiresAddonId,
      available: addon.available,
      required: addon.required === true,
      image: addon.imageId === null ? null : (addonImages.get(addon.imageId) ?? null),
      unitLabel: addon.unitLabel,
      priceTiers: [...(addon.priceTiers ?? [])],
      incompatibleWith: [...(addon.incompatibleWith ?? [])],
    })),
    tiers: tierRows.map((tier) => ({
      id: tier.id,
      key: tier.key,
      name: tier.name,
      tagline: tier.tagline,
      priceMinor: tier.priceMinor,
      currency: tier.currency,
      pricing: tierPricing(tier.pricingMode),
      groupMax: tier.groupMax,
      maxGuests: tier.maxGuests,
      minGuests: tier.minGuests,
      isPopular: tier.isPopular,
      includedActivities: (includedByTier.get(tier.id) ?? []).flatMap((entry) => {
        const included = includedById.get(entry.activityId)
        if (!included) return []
        return [
          {
            id: included.id,
            slug: included.slug,
            href: entityHref('activity', included.slug),
            name: included.name,
            duration: included.duration,
            timeSlots: Array.isArray(included.timeSlots) ? included.timeSlots : [],
            timing: entry.timing,
          },
        ]
      }),
      includes: toLocalizedList(tier.includes),
      excludes: toLocalizedList(tier.excludes),
      includesAddons: Array.isArray(tier.includesAddons) ? tier.includesAddons : [],
      available: tier.available,
      features: toLocalizedList(tier.features),
      highlights: toLocalizedList(tier.highlights),
      details: toLocalizedList(tier.details),
      notes: toLocalizedList(tier.notes),
      childPriceMinor: tier.childPriceMinor,
      singlePriceMinor: tier.singlePriceMinor,
      seasons: seasonsByTier.get(tier.id) ?? [],
      compareAtPriceMinor:
        tier.compareAtPriceMinor !== null && tier.compareAtPriceMinor > tier.priceMinor
          ? tier.compareAtPriceMinor
          : null,
      badgeLabel: tier.badgeLabel,
      badgeColor: tier.badgeColor,
      image: tier.imageId === null ? null : (extraImages.get(tier.imageId) ?? null),
      gallery: (Array.isArray(tier.galleryIds) ? tier.galleryIds : [])
        .map((id) => extraImages.get(id))
        .filter((image): image is MediaDto => image !== undefined),
      duration: tier.duration,
      description: tier.description,
    })),
    seoTitle: a.seoTitle,
    seoDescription: a.seoDescription,
    ogImage: a.ogImageId === null ? null : (extraImages.get(a.ogImageId) ?? null),
    canonicalUrl: a.canonicalUrl,
    relatedIds: Array.isArray(a.relatedIds) ? a.relatedIds : [],
    // The hero leads the gallery when it is not already one of the images.
    gallery:
      summary.hero && !galleryDtos.some((g) => g.id === summary.hero?.id)
        ? [summary.hero, ...galleryDtos]
        : galleryDtos,
  }
}

/**
 * A Google Maps link for the meeting point: the owner's own link when it is a
 * Google Maps URL, else one built from the position, else from the address.
 */
function googleMapsUrl(
  link: string | null,
  lat: number | null,
  lng: number | null,
  address: LocalizedText | null,
): string | null {
  if (link) {
    try {
      const url = new URL(link)
      const host = url.hostname.toLowerCase()
      if (
        url.protocol === 'https:' &&
        (host === 'maps.app.goo.gl' || host === 'goo.gl' || /(^|\.)google\.[a-z.]+$/.test(host))
      ) {
        return url.toString()
      }
    } catch {
      // not a URL: fall through
    }
  }
  if (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
  }
  const text = address ? (address.en || address.id || address.ar || '').trim() : ''
  return text === ''
    ? null
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}`
}

/**
 * Where an activity that was folded into another one now lives: the slug of
 * the activity it became a package of, or null. Old links keep working.
 */
export async function mergedActivitySlug(slug: string): Promise<string | null> {
  const target = alias(activities, 'merged_target')
  const rows = await db
    .select({ slug: target.slug })
    .from(activities)
    .innerJoin(target, eq(target.id, activities.mergedIntoId))
    .where(
      and(
        eq(activities.slug, slug),
        inArray(target.status, [...PAGE_STATUSES]),
        isNull(target.deletedAt),
      ),
    )
    .limit(1)
  return rows[0]?.slug ?? null
}

/** Every activity whose page opens (listed or link-only), for prerendering. */
export async function listActivityPageSlugs(): Promise<string[]> {
  const rows = await db
    .select({ slug: activities.slug })
    .from(activities)
    .where(PAGE_ACTIVITY)
    .orderBy(asc(activities.sortOrder), asc(activities.slug))
  return rows.map((row) => row.slug)
}

/**
 * The home page's "don't miss" activities: the ones the owner ticked "show on
 * home" (published only), in their order; topped up with the best-rated
 * published activities when fewer are ticked than the section shows.
 */
export async function listHomeActivities(options: {
  limit: number
  locale?: Locale
  exclude?: (activity: ActivitySummary) => boolean
}): Promise<ActivitySummary[]> {
  const locale = options.locale ?? fallbackLocale
  const limit = clampLimit(options.limit, 6)
  const nameOrder = localizedText(activities.name, locale, activities.slug)
  const rows = await db
    .select({ activity: activities, region: regions, hero: media })
    .from(activities)
    .leftJoin(regions, eq(regions.id, activities.regionId))
    .leftJoin(media, eq(media.id, activities.heroImageId))
    .where(
      and(
        eq(activities.status, PUBLISHED),
        isNull(activities.deletedAt),
        eq(activities.showOnHome, true),
      ),
    )
    .orderBy(asc(activities.sortOrder), asc(nameOrder))
    .limit(limit * 2)
  const [cats, tiers] = await Promise.all([
    categoriesByActivity(rows.map((r) => r.activity.id)),
    fromTiersByActivity(rows.map((r) => r.activity.id)),
  ])
  const picked = rows
    .map((r) =>
      toActivitySummary(
        r.activity,
        r.region,
        r.hero,
        cats.get(r.activity.id) ?? [],
        tiers.get(r.activity.id) ?? [],
      ),
    )
    .filter((activity) => !(options.exclude?.(activity) ?? false))
    .slice(0, limit)
  if (picked.length >= limit) return picked

  const top = await listActivities({ sort: 'top', limit: limit * 3, locale })
  const seen = new Set(picked.map((activity) => activity.id))
  for (const activity of top) {
    if (picked.length >= limit) break
    if (seen.has(activity.id) || activity.unavailable === true) continue
    if (options.exclude?.(activity) ?? false) continue
    picked.push(activity)
  }
  return picked
}

/**
 * Activities sharing a category with the given one, most-overlapping first.
 *
 * The handoff took the first three matches in array order, so the "similar"
 * rail was identical for every activity in a large category.
 */
export async function similarActivities(activityId: string, n = 3): Promise<ActivitySummary[]> {
  const limit = clampLimit(n, 3)

  const own = await db
    .select({ categoryId: activityCategories.categoryId })
    .from(activityCategories)
    .where(eq(activityCategories.activityId, activityId))

  const categoryIds = own.map((row) => row.categoryId)
  if (categoryIds.length === 0) return []

  const ranked = await db
    .select({
      id: activityCategories.activityId,
      overlap: sql<number>`count(*)::int`,
      rating: sql<number | null>`max(${activities.rating})`,
    })
    .from(activityCategories)
    .innerJoin(activities, eq(activities.id, activityCategories.activityId))
    .where(
      and(
        LIVE_ACTIVITY,
        ne(activityCategories.activityId, activityId),
        inArray(activityCategories.categoryId, categoryIds),
      ),
    )
    .groupBy(activityCategories.activityId)
    .orderBy(sql`count(*) desc`, sql`max(${activities.rating}) desc nulls last`)
    .limit(limit)

  const ids = ranked.map((row) => row.id)
  const summaries = await activitySummariesByIds(ids)
  return orderByIds([...summaries.values()], ids, (item) => item.id)
}

/**
 * «Similar activities you may like» (v2): the ones picked by hand in the
 * Studio first, in their order (listed ones only), then the automatic
 * matches by category, without repeats.
 */
export async function relatedActivities(
  activityId: string,
  pickedIds: readonly string[],
  n = 8,
): Promise<ActivitySummary[]> {
  const limit = clampLimit(n, 8)
  const wanted = [...new Set(pickedIds.filter((id) => id !== activityId))].slice(0, limit)
  const picked =
    wanted.length === 0 ? new Map<string, ActivitySummary>() : await activitySummariesByIds(wanted)
  const out = orderByIds([...picked.values()], wanted, (item) => item.id)
  if (out.length >= limit) return out
  const seen = new Set(out.map((item) => item.id))
  for (const item of await similarActivities(activityId, limit)) {
    if (out.length >= limit) break
    if (!seen.has(item.id)) out.push(item)
  }
  return out
}

// ---------------------------------------------------------------------------
// Itineraries
// ---------------------------------------------------------------------------

async function toItinerarySummaries(
  rows: readonly { itinerary: typeof itineraries.$inferSelect; hero: MediaRow | null }[],
): Promise<ItinerarySummary[]> {
  const regionMap = await regionsByOwner(
    'itinerary',
    rows.map((r) => r.itinerary.id),
  )

  return rows.map(({ itinerary, hero }) => ({
    id: itinerary.id,
    slug: itinerary.slug,
    href: entityHref('itinerary', itinerary.slug),
    name: itinerary.name,
    blurb: itinerary.blurb,
    days: itinerary.days,
    spots: itinerary.spots,
    tripType: itinerary.tripType,
    audience: toLocalizedList(itinerary.audience),
    regions: regionMap.get(itinerary.id) ?? [],
    areaKeys: normaliseAreas(itinerary.areas).items.map((item) => item.key),
    priceMinor: itinerary.priceMinor,
    currency: itinerary.currency,
    version: itinerary.version,
    hero: toMedia(hero),
    tierPrices: normaliseTierPrices(itinerary.tierPrices),
    includesMap: itinerary.includesMap,
  }))
}

export async function listItineraries(): Promise<ItinerarySummary[]> {
  const rows = await db
    .select({ itinerary: itineraries, hero: media })
    .from(itineraries)
    .leftJoin(media, eq(media.id, itineraries.heroImageId))
    .where(LIVE_ITINERARY)
    .orderBy(asc(itineraries.days), asc(itineraries.priceMinor))

  return toItinerarySummaries(rows)
}

export async function getItineraryBySlug(slug: string): Promise<ItineraryDetail | null> {
  const rows = await db
    .select({ itinerary: itineraries, hero: media })
    .from(itineraries)
    .leftJoin(media, eq(media.id, itineraries.heroImageId))
    .where(and(LIVE_ITINERARY, eq(itineraries.slug, slug)))
    .limit(1)

  const row = rows[0]
  if (!row) return null

  const summaries = await toItinerarySummaries([row])
  const summary = summaries[0]
  if (!summary) return null

  const dayRows = await db
    .select({
      id: itineraryDays.id,
      dayNumber: itineraryDays.dayNumber,
      isFreeDay: itineraryDays.isFreeDay,
      title: itineraryDays.title,
      description: itineraryDays.description,
      activityId: itineraryDays.activityId,
      bookable: itineraryDays.bookable,
    })
    .from(itineraryDays)
    .where(eq(itineraryDays.itineraryId, row.itinerary.id))
    .orderBy(asc(itineraryDays.dayNumber))

  const activityIds = dayRows.map((day) => day.activityId).filter((id): id is string => id !== null)

  const activityMap = await activitySummariesByIds(activityIds)

  const dayPlans: ItineraryDayDto[] = dayRows.map((day) => ({
    id: day.id,
    dayNumber: day.dayNumber,
    isFreeDay: day.isFreeDay,
    title: day.title,
    description: day.description,
    // Null when the day is editorially free, or when its activity was
    // unpublished after the plan was authored. Either way the page renders
    // the day's own copy rather than inventing "Free day to explore & relax".
    activity: day.activityId === null ? null : (activityMap.get(day.activityId) ?? null),
    bookable: day.bookable,
  }))

  const galleryIds = (row.itinerary.galleryImageIds ?? []).filter((id) => typeof id === 'string')
  const galleryRows =
    galleryIds.length === 0
      ? []
      : await db.select().from(media).where(inArray(media.id, galleryIds))
  const galleryById = new Map(galleryRows.map((item) => [item.id, item]))
  const gallery = galleryIds
    .map((id) => toMedia(galleryById.get(id)))
    .filter((item): item is NonNullable<typeof item> => item !== null)

  return {
    ...summary,
    dayPlans,
    detailedDescription: row.itinerary.detailedDescription ?? null,
    gallery,
    includesMap: row.itinerary.includesMap,
    isVip: row.itinerary.isVip,
    saleDigital: row.itinerary.saleDigital,
    saleWithActivities: row.itinerary.saleWithActivities,
    saleWithPackages: row.itinerary.saleWithPackages,
    saleCustomRequest: row.itinerary.saleCustomRequest,
    mapAccess: row.itinerary.mapAccess,
    vipPlanId: row.itinerary.vipPlanId,
  }
}

export async function itinerariesWithActivity(activityId: string): Promise<ItinerarySummary[]> {
  const rows = await db
    .selectDistinctOn([itineraries.id], { itinerary: itineraries, hero: media })
    .from(itineraries)
    .innerJoin(itineraryDays, eq(itineraryDays.itineraryId, itineraries.id))
    .leftJoin(media, eq(media.id, itineraries.heroImageId))
    .where(and(LIVE_ITINERARY, eq(itineraryDays.activityId, activityId)))
    .orderBy(asc(itineraries.id))

  const summaries = await toItinerarySummaries(rows)
  return summaries.sort((a, b) => a.days - b.days || a.priceMinor - b.priceMinor)
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

async function toPackageSummaries(
  rows: readonly { pkg: typeof packages.$inferSelect; hero: MediaRow | null }[],
): Promise<PackageSummary[]> {
  const regionMap = await regionsByOwner(
    'package',
    rows.map((r) => r.pkg.id),
  )

  return rows.map(({ pkg, hero }) => ({
    id: pkg.id,
    slug: pkg.slug,
    href: entityHref('package', pkg.slug),
    name: pkg.name,
    blurb: pkg.blurb,
    days: pkg.days,
    maxGuests: pkg.maxGuests,
    driverIncluded: pkg.driverIncluded,
    priceMinor: pkg.priceMinor,
    currency: pkg.currency,
    pricingMode: toPricingMode(pkg.pricingMode),
    amenities: toIconNames(pkg.amenities),
    regions: regionMap.get(pkg.id) ?? [],
    hero: toMedia(hero),
  }))
}

export async function listPackages(): Promise<PackageSummary[]> {
  const rows = await db
    .select({ pkg: packages, hero: media })
    .from(packages)
    .leftJoin(media, eq(media.id, packages.heroImageId))
    .where(LIVE_PACKAGE)
    // Studio drag order (migration 0052 backfilled the old price/length order).
    .orderBy(asc(packages.sortOrder), asc(packages.priceMinor), asc(packages.days))

  return toPackageSummaries(rows)
}

/**
 * What the packages page shows beside each card (design «الشكل 1», Dec 2026):
 * up to two activity photos for the collage, how many activities the package
 * has, and whether a day-by-day plan comes with it. Live activities only.
 */
export interface PackageCollage {
  photos: MediaDto[]
  activityCount: number
}

export async function packageCollages(
  ids: readonly string[],
): Promise<Map<string, PackageCollage>> {
  const out = new Map<string, PackageCollage>()
  if (ids.length === 0) return out
  const rows = await db
    .select({ packageId: packageActivities.packageId, photo: media })
    .from(packageActivities)
    .innerJoin(activities, eq(activities.id, packageActivities.activityId))
    .leftJoin(media, eq(media.id, activities.heroImageId))
    .where(and(inArray(packageActivities.packageId, [...ids]), LIVE_ACTIVITY))
    .orderBy(asc(packageActivities.packageId), asc(packageActivities.sortOrder))
  for (const row of rows) {
    const entry = out.get(row.packageId) ?? { photos: [], activityCount: 0 }
    entry.activityCount += 1
    const photo = toMedia(row.photo)
    if (photo && entry.photos.length < 2 && !entry.photos.some((p) => p.url === photo.url)) {
      entry.photos.push(photo)
    }
    out.set(row.packageId, entry)
  }
  return out
}

export async function getPackageBySlug(
  slug: string,
  options: { includeDraft?: boolean } = {},
): Promise<PackageDetail | null> {
  // `includeDraft` is for the staff preview only (the route checks the role):
  // a draft is never served to the public page.
  const rows = await db
    .select({ pkg: packages, hero: media })
    .from(packages)
    .leftJoin(media, eq(media.id, packages.heroImageId))
    .where(
      and(
        options.includeDraft === true ? isNull(packages.deletedAt) : LIVE_PACKAGE,
        eq(packages.slug, slug),
      ),
    )
    .limit(1)

  const row = rows[0]
  if (!row) return null

  const summaries = await toPackageSummaries([row])
  const summary = summaries[0]
  if (!summary) return null

  const links = await db
    .select({ activityId: packageActivities.activityId, dayOffset: packageActivities.dayOffset })
    .from(packageActivities)
    .where(eq(packageActivities.packageId, row.pkg.id))
    .orderBy(asc(packageActivities.sortOrder))

  const ids = links.map((link) => link.activityId)
  const activityMap = await activitySummariesByIds(ids)

  const activityDays: Record<string, number> = {}
  for (const link of links) {
    if (link.dayOffset !== null && link.dayOffset >= 0)
      activityDays[link.activityId] = link.dayOffset
  }

  let itinerary: ItinerarySummary | null = null
  if (row.pkg.itineraryId !== null) {
    const itineraryRows = await db
      .select({ itinerary: itineraries, hero: media })
      .from(itineraries)
      .leftJoin(media, eq(media.id, itineraries.heroImageId))
      .where(and(LIVE_ITINERARY, eq(itineraries.id, row.pkg.itineraryId)))
      .limit(1)
    itinerary = (await toItinerarySummaries(itineraryRows))[0] ?? null
  }

  return {
    ...summary,
    included: toLocalizedList(row.pkg.included),
    excluded: toLocalizedList(row.pkg.excluded),
    activities: orderByIds([...activityMap.values()], ids, (item) => item.id),
    activityDays,
    itinerary,
    includesVip: row.pkg.includesVip,
    status: row.pkg.status,
  }
}

/** A package an itinerary is sold inside (sale mode C), with its price rule. */
export interface ItineraryPackageOffer {
  pkg: PackageSummary
  /** `included` | `extra` | `deducted_on_upgrade`. */
  priceRule: string
  isDefault: boolean
}

/**
 * Live packages that sell this itinerary: the links set on the itinerary
 * (`itinerary_package_links`, in their order, default first) plus any package
 * that names the itinerary as included (`packages.itinerary_id`).
 */
export async function packagesForItinerary(itineraryId: string): Promise<ItineraryPackageOffer[]> {
  const linkRows = await db
    .select({
      pkg: packages,
      hero: media,
      priceRule: itineraryPackageLinks.priceRule,
      isDefault: itineraryPackageLinks.isDefault,
      sortOrder: itineraryPackageLinks.sortOrder,
    })
    .from(itineraryPackageLinks)
    .innerJoin(packages, eq(packages.id, itineraryPackageLinks.packageId))
    .leftJoin(media, eq(media.id, packages.heroImageId))
    .where(and(LIVE_PACKAGE, eq(itineraryPackageLinks.itineraryId, itineraryId)))
    .orderBy(desc(itineraryPackageLinks.isDefault), asc(itineraryPackageLinks.sortOrder))
  const including = await db
    .select({ pkg: packages, hero: media })
    .from(packages)
    .leftJoin(media, eq(media.id, packages.heroImageId))
    .where(and(LIVE_PACKAGE, eq(packages.itineraryId, itineraryId)))
    .orderBy(asc(packages.priceMinor))

  const linked = new Set(linkRows.map((row) => row.pkg.id))
  const extraRows = including.filter((row) => !linked.has(row.pkg.id))
  const summaries = await toPackageSummaries([...linkRows, ...extraRows])
  const byId = new Map(summaries.map((summary) => [summary.id, summary]))

  const out: ItineraryPackageOffer[] = []
  for (const row of linkRows) {
    const pkg = byId.get(row.pkg.id)
    if (pkg) out.push({ pkg, priceRule: row.priceRule, isDefault: row.isDefault })
  }
  for (const row of extraRows) {
    const pkg = byId.get(row.pkg.id)
    if (pkg) out.push({ pkg, priceRule: 'included', isDefault: false })
  }
  return out
}

/** Live itineraries linked to a package (sale mode C), with the link's price rule. */
export async function itinerariesForPackage(
  packageId: string,
): Promise<{ itinerary: ItinerarySummary; priceRule: string }[]> {
  const rows = await db
    .select({
      itinerary: itineraries,
      hero: media,
      priceRule: itineraryPackageLinks.priceRule,
    })
    .from(itineraryPackageLinks)
    .innerJoin(itineraries, eq(itineraries.id, itineraryPackageLinks.itineraryId))
    .leftJoin(media, eq(media.id, itineraries.heroImageId))
    .where(
      and(
        LIVE_ITINERARY,
        eq(itineraryPackageLinks.packageId, packageId),
        eq(itineraries.saleWithPackages, true),
      ),
    )
    .orderBy(asc(itineraryPackageLinks.sortOrder))
  const summaries = await toItinerarySummaries(rows)
  return summaries.flatMap((itinerary) => {
    const row = rows.find((one) => one.itinerary.id === itinerary.id)
    return row ? [{ itinerary, priceRule: row.priceRule }] : []
  })
}

export async function packagesWithActivity(activityId: string): Promise<PackageSummary[]> {
  const rows = await db
    .selectDistinctOn([packages.id], { pkg: packages, hero: media })
    .from(packages)
    .innerJoin(packageActivities, eq(packageActivities.packageId, packages.id))
    .leftJoin(media, eq(media.id, packages.heroImageId))
    .where(and(LIVE_PACKAGE, eq(packageActivities.activityId, activityId)))
    .orderBy(asc(packages.id))

  const summaries = await toPackageSummaries(rows)
  return summaries.sort((a, b) => a.priceMinor - b.priceMinor)
}

// ---------------------------------------------------------------------------
// Landmarks
// ---------------------------------------------------------------------------

export async function listLandmarks(options: ListLandmarksOptions = {}): Promise<LandmarkDto[]> {
  const regionKey = normalizeKey(options.regionKey)
  const limit = clampLimit(options.limit, DEFAULT_LIMIT)

  const filters: (SQL | undefined)[] = [LIVE_LANDMARK]
  if (regionKey !== null) filters.push(eq(regions.key, regionKey))

  const rows = await db
    .select({ landmark: landmarks, region: regions, hero: media, activitySlug: activities.slug })
    .from(landmarks)
    .leftJoin(regions, eq(regions.id, landmarks.regionId))
    .leftJoin(media, eq(media.id, landmarks.heroImageId))
    // Only a live activity earns the "book it" link; an unpublished one would
    // otherwise send every landmark card to a 404.
    .leftJoin(activities, and(eq(activities.id, landmarks.activityId), LIVE_ACTIVITY))
    .where(and(...filters))
    .orderBy(asc(landmarks.sortOrder), asc(landmarks.slug))
    .limit(limit)

  // The map place each landmark is (list H8): same legacy code ("lm_batur" ↔
  // "batur") or the same English name. Its page is where "Discover" goes.
  const placeRows =
    rows.length === 0
      ? []
      : await db
          .select({ slug: mapPlaces.slug, legacyId: mapPlaces.legacyId, name: mapPlaces.name })
          .from(mapPlaces)
          .where(LIVE_PLACE)
  const norm = (value: string | null | undefined) => (value ?? '').trim().toLowerCase()
  const byLegacy = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const row of placeRows) {
    if (row.legacyId) byLegacy.set(norm(row.legacyId), row.slug)
    const en = norm(row.name.en)
    if (en !== '' && !byName.has(en)) byName.set(en, row.slug)
  }

  return rows.map(({ landmark, region, hero, activitySlug }) => ({
    id: landmark.id,
    slug: landmark.slug,
    href: entityHref('landmark', landmark.slug),
    name: landmark.name,
    type: landmark.type,
    blurb: landmark.blurb,
    region: toRegionRef(region),
    activitySlug,
    placeSlug:
      byLegacy.get(norm(landmark.legacyId).replace(/^lm_/, '')) ??
      byName.get(norm(landmark.name.en)) ??
      null,
    hero: toMedia(hero),
  }))
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

type ArticleJoin = {
  article: typeof articles.$inferSelect
  category: typeof articleCategories.$inferSelect | null
  hero: MediaRow | null
}

function toArticleSummary({ article, category, hero }: ArticleJoin): ArticleSummary {
  return {
    id: article.id,
    slug: article.slug,
    href: entityHref('article', article.slug),
    title: article.title,
    excerpt: article.excerpt,
    category:
      category === null
        ? null
        : {
            id: category.id,
            key: category.key,
            label: category.label,
            sortOrder: category.sortOrder,
          },
    bridge: article.bridge,
    publishedAt: article.publishedAt === null ? null : article.publishedAt.toISOString(),
    hero: toMedia(hero),
  }
}

export async function listArticles(options: ListArticlesOptions = {}): Promise<ArticleSummary[]> {
  const locale = options.locale ?? fallbackLocale
  const categoryKey = normalizeKey(options.categoryKey)
  const q = normalizeQuery(options.q)
  const limit = clampLimit(options.limit, DEFAULT_LIMIT)
  const offset = clampOffset(options.offset)

  const filters: (SQL | undefined)[] = [LIVE_ARTICLE]
  if (categoryKey !== null) filters.push(eq(articleCategories.key, categoryKey))
  if (q !== null) {
    filters.push(
      or(
        matchesLocalized(articles.title, locale, q),
        matchesLocalized(articles.excerpt, locale, q),
      ),
    )
  }

  const rows = await db
    .select({ article: articles, category: articleCategories, hero: media })
    .from(articles)
    .leftJoin(articleCategories, eq(articleCategories.id, articles.categoryId))
    .leftJoin(media, eq(media.id, articles.heroImageId))
    .where(and(...filters))
    .orderBy(sql`${articles.publishedAt} desc nulls last`, asc(articles.slug))
    .limit(limit)
    .offset(offset)

  return rows.map(toArticleSummary)
}

export async function getArticleBySlug(slug: string): Promise<ArticleDetail | null> {
  const rows = await db
    .select({ article: articles, category: articleCategories, hero: media })
    .from(articles)
    .leftJoin(articleCategories, eq(articleCategories.id, articles.categoryId))
    .leftJoin(media, eq(media.id, articles.heroImageId))
    .where(and(LIVE_ARTICLE, eq(articles.slug, slug)))
    .limit(1)

  const row = rows[0]
  if (!row) return null

  return { ...toArticleSummary(row), body: row.article.body }
}

// ---------------------------------------------------------------------------
// Map places
// ---------------------------------------------------------------------------

/**
 * Every published place, unredacted.
 *
 * The shape matches `FullMapPlace`, so the caller pipes this straight into
 * `buildMapPayload(places, entitlements)` and only the redacted result ever
 * crosses to the client. Never serialise this array into a page payload.
 */
export async function listMapPlaces(): Promise<MapPlaceRecord[]> {
  const rows = await db
    .select({
      place: mapPlaces,
      hero: media,
      activitySlug: activities.slug,
      activityMapUrl: activities.meetingMapUrl,
      activityPriceMinor: activities.priceMinor,
      activityCurrency: activities.currency,
      activityReviewCount: activities.reviewCount,
      regionKey: regions.key,
      regionLabel: regions.label,
      parentRegionKey: parentRegion.key,
      parentRegionLabel: parentRegion.label,
      categoryKey: categories.key,
      categoryLabel: categories.label,
    })
    .from(mapPlaces)
    .leftJoin(media, eq(media.id, mapPlaces.heroImageId))
    .leftJoin(activities, and(eq(activities.id, mapPlaces.activityId), LIVE_ACTIVITY))
    .leftJoin(regions, eq(regions.id, mapPlaces.regionId))
    .leftJoin(parentRegion, eq(parentRegion.id, regions.parentId))
    .leftJoin(categories, eq(categories.id, mapPlaces.categoryId))
    .where(LIVE_PLACE)
    // الأعلى أولوية أولاً، ثم الترتيب اليدوي من لوحة التحكم.
    .orderBy(desc(mapPlaces.priority), asc(mapPlaces.sortOrder), asc(mapPlaces.slug))

  const tagRows =
    rows.length === 0
      ? []
      : await db
          .select({ placeId: placeTags.placeId, key: tags.key, label: tags.label })
          .from(placeTags)
          .innerJoin(tags, and(eq(tags.id, placeTags.tagId), eq(tags.status, 'active')))
          .where(
            inArray(
              placeTags.placeId,
              rows.map((row) => row.place.id),
            ),
          )
  // Restaurant sections (migration 0054): active child categories only.
  const sectionRows =
    rows.length === 0
      ? []
      : await db
          .select({ placeId: mapPlaceSubcategories.placeId, key: categories.key })
          .from(mapPlaceSubcategories)
          .innerJoin(
            categories,
            and(
              eq(categories.id, mapPlaceSubcategories.categoryId),
              eq(categories.status, 'active'),
            ),
          )
          .where(
            inArray(
              mapPlaceSubcategories.placeId,
              rows.map((row) => row.place.id),
            ),
          )
  // More main categories a place is listed under (migration 0061).
  const extraRows =
    rows.length === 0
      ? []
      : await db
          .select({ placeId: mapPlaceExtraCategories.placeId, key: categories.key })
          .from(mapPlaceExtraCategories)
          .innerJoin(
            categories,
            and(
              eq(categories.id, mapPlaceExtraCategories.categoryId),
              eq(categories.status, 'active'),
            ),
          )
          .where(
            inArray(
              mapPlaceExtraCategories.placeId,
              rows.map((row) => row.place.id),
            ),
          )
  const extrasByPlace = new Map<string, string[]>()
  for (const row of extraRows) {
    const list = extrasByPlace.get(row.placeId) ?? []
    list.push(row.key)
    extrasByPlace.set(row.placeId, list)
  }
  const sectionsByPlace = new Map<string, string[]>()
  for (const row of sectionRows) {
    const list = sectionsByPlace.get(row.placeId) ?? []
    list.push(row.key)
    sectionsByPlace.set(row.placeId, list)
  }
  const tagsByPlace = new Map<string, { key: string; label: LocalizedText }[]>()
  for (const row of tagRows) {
    const list = tagsByPlace.get(row.placeId) ?? []
    list.push({ key: row.key, label: row.label })
    tagsByPlace.set(row.placeId, list)
  }

  // المعرض والتصنيفات الفرعية (الوثيقة 6.3) — استعلامان مجمّعان لكل الأماكن.
  const galleryIds = [
    ...new Set(rows.flatMap((row) => (row.place.galleryImageIds ?? []).filter(isUuidLike))),
  ]
  const subIds = [
    ...new Set(rows.flatMap((row) => (row.place.subCategoryIds ?? []).filter(isUuidLike))),
  ]
  const [galleryRows, subRows, popularity] = await Promise.all([
    galleryIds.length === 0 ? [] : db.select().from(media).where(inArray(media.id, galleryIds)),
    subIds.length === 0
      ? []
      : db
          .select({ id: categories.id, key: categories.key })
          .from(categories)
          .where(inArray(categories.id, subIds)),
    rows.length === 0 ? new Map<string, number>() : mapPlacePopularity(),
  ])
  const galleryById = new Map(galleryRows.map((row) => [row.id, row]))
  const subKeyById = new Map(subRows.map((row) => [row.id, row.key]))

  // Our own images per place, and how many places use each (the same media
  // row, or the same file under another row): see `resolvePlaceImages`.
  const ownImages = new Map<string, { hero: OwnImage | null; gallery: OwnImage[] }>()
  const users = new Map<string, Set<string>>()
  const addUser = (key: string, placeId: string) => {
    const set = users.get(key) ?? new Set<string>()
    set.add(placeId)
    users.set(key, set)
  }
  // Media on 3+ places (one picture on every mosque) counts as missing in
  // public views: those places show their category illustration instead.
  const sharedMedia = await widelySharedMediaIds()
  for (const { place, hero: rawHero } of rows) {
    const hero = unlessShared(rawHero, sharedMedia)
    const heroDto = toMedia(hero)
    const heroImage: OwnImage | null = heroDto
      ? { id: heroDto.id, url: heroDto.url, thumb: thumbUrl(hero), free: isFreePhoto(hero) }
      : null
    const gallery: OwnImage[] = []
    for (const id of place.galleryImageIds ?? []) {
      const row = unlessShared(galleryById.get(id), sharedMedia)
      const dto = toMedia(row)
      if (dto)
        gallery.push({ id: dto.id, url: dto.url, thumb: thumbUrl(row), free: isFreePhoto(row) })
    }
    ownImages.set(place.id, { hero: heroImage, gallery })
    for (const image of heroImage ? [heroImage, ...gallery] : gallery) {
      addUser(`id:${image.id}`, place.id)
      addUser(`file:${imageFileKey(image.url)}`, place.id)
    }
  }
  const placesUsing = (image: OwnImage) =>
    Math.max(
      users.get(`id:${image.id}`)?.size ?? 0,
      users.get(`file:${imageFileKey(image.url)}`)?.size ?? 0,
    )
  // Google photo #0 needs the feature on and today's cap not reached; over the
  // cap, places fall back to free photos / the glyph silently (≤60 s lag
  // through the map cache, during which the photo route answers 404).
  const googleOn = googlePhotosEnabled() && !(await googleCapReached().catch(() => true))

  return rows.map(
    ({
      place,
      activitySlug,
      activityMapUrl,
      activityPriceMinor,
      activityCurrency,
      activityReviewCount,
      regionKey,
      regionLabel,
      parentRegionKey,
      parentRegionLabel,
      categoryKey,
      categoryLabel,
    }) => {
      const own = ownImages.get(place.id) ?? { hero: null, gallery: [] }
      // The ONE photo of this place, everywhere (owner, Nov 2026).
      const images = resolvePlaceImages({
        slug: place.slug,
        ...own,
        placesUsing,
        google: googleOn && isUsableMatch(place.googleMatchStatus, place.googlePlaceId),
      })
      return {
        id: place.id,
        slug: place.slug,
        name: place.name,
        category: place.category,
        description: place.description,
        lat: place.lat,
        lon: place.lon,
        rating: place.rating,
        openingHours: place.openingHours,
        tags: place.tags,
        heroImageUrl: images.heroImageUrl,
        heroThumbUrl: images.heroThumbUrl,
        activitySlug,
        activityMapUrl: activitySlug !== null ? (activityMapUrl ?? null) : null,
        // A live linked activity only (the join filters the rest out).
        fromPriceMinor:
          activitySlug !== null && (activityPriceMinor ?? 0) > 0 ? activityPriceMinor : null,
        fromCurrency: activitySlug !== null ? activityCurrency : null,
        reviewCount:
          activitySlug !== null && (activityReviewCount ?? 0) > 0 ? activityReviewCount : null,
        travelerTypes: place.travelerTypes ?? [],
        durationMinutes: place.durationMinutes ?? null,
        ...placeAccess(place),
        isHiddenGem: place.isHiddenGem,
        directionsUrl: directionsUrl({
          lat: place.lat,
          lon: place.lon,
          googleCid: place.googleMapsCid,
          googlePlaceId: isUsableMatch(place.googleMatchStatus, place.googlePlaceId)
            ? place.googlePlaceId
            : null,
        }),
        regionKey,
        regionLabel,
        parentRegionKey,
        parentRegionLabel,
        categoryKey,
        categoryLabel,
        tagKeys: (tagsByPlace.get(place.id) ?? []).map((tag) => tag.key),
        tagList: tagsByPlace.get(place.id) ?? [],
        detailedDescription: place.detailedDescription,
        videos: (place.videos ?? []).filter(isSafeVideoUrl).slice(0, 4),
        gallery: images.gallery,
        subCategoryKeys: (place.subCategoryIds ?? [])
          .map((id) => subKeyById.get(id))
          .filter((key): key is string => key !== undefined),
        canFavorite: place.canFavorite,
        canAddToTrip: place.canAddToTrip,
        priority: place.priority,
        sortOrder: place.sortOrder,
        popularity: popularity.get(place.id) ?? 0,
        sectionKeys: (sectionsByPlace.get(place.id) ?? []).sort(),
        extraCategoryKeys: (extrasByPlace.get(place.id) ?? [])
          .filter((key) => key !== categoryKey)
          .sort(),
      }
    },
  )
}

/**
 * مكان خريطة كامل + حقلا الترتيب (الوثيقة 8.6). يمر عبر `buildMapPayload`
 * مثل أي حقل آخر: يصل للمتصفح للأماكن المفتوحة فقط، والمقفل يبقى
 * `{ id, locked, requiredEntitlement }`.
 */
export type MapPlaceRecord = FullMapPlace & {
  /** A small rung (~320px WebP) for map cards; the original when unoptimised. */
  heroThumbUrl: string | null
  /** The linked live activity's price («From»), when it has one. */
  fromPriceMinor: number | null
  fromCurrency: string | null
  /** The linked activity's review count, when it has reviews. */
  reviewCount: number | null
  /** Map filters (migration 0039). */
  travelerTypes: string[]
  durationMinutes: number | null
  /** Restaurant section keys (`restaurants-arabic`…; migration 0054). */
  sectionKeys: string[]
  /** More main categories the place is listed under (migration 0061). */
  extraCategoryKeys: string[]
  /** «Get directions» to the place itself (`@/lib/map/directions`). */
  directionsUrl: string
  /** الترتيب اليدوي من لوحة التحكم (الأقل أولاً). */
  sortOrder: number
  /** "الأكثر مشاهدة أو حفظاً": مفضلة + رحلتي + مشاهدات (آخر سنة). */
  popularity: number
}

/**
 * شعبية كل مكان في استعلام مجمّع واحد (لا N+1): مرات الحفظ في المفضلة،
 * والإضافة إلى "رحلتي"، ومشاهدات اللوحة (`activity_log` 'view_place').
 *
 * المشاهدات محصورة في آخر 365 يوماً: السجل ينمو بلا حد، والفهرس
 * (action, created_at) يجعل النافذة مسحاً محدوداً بدل الجدول كله.
 */
export async function mapPlacePopularity(): Promise<Map<string, number>> {
  const rows = await db.execute<{ place_id: string; n: number }>(sql`
    select s.place_id, sum(s.n)::int as n from (
      select f.ref_id::text as place_id, count(*) as n
        from favorites f where f.kind = 'place' group by f.ref_id
      union all
      select ti.place_id::text, count(*) from trip_items ti group by ti.place_id
      union all
      select a.details->>'placeId', count(*) from activity_log a
        where a.action = 'view_place' and a.details ? 'placeId'
          and a.created_at > now() - interval '365 days'
        group by a.details->>'placeId'
    ) s
    group by s.place_id
  `)
  return new Map([...rows].map((row) => [row.place_id, Number(row.n)]))
}

/**
 * التصنيفات العامة للخريطة (الوثيقة 7، 9.3): المناطق والأحياء، التصنيفات
 * والوسوم — المفعّلة فقط وبترتيب `sort_order` من لوحة التحكم، حتى التي لا
 * أماكن فيها بعد. قوائم الخريطة كانت تُشتق من الأماكن المحمّلة، فلا تظهر
 * منطقة فارغة ويتبع الترتيب ترتيب الأماكن.
 *
 * بيانات عامة بالكامل (أسماء ومراكز تقريبية) — لا شيء فيها من مكان مقفل.
 */
export async function listMapTaxonomy(): Promise<MapTaxonomy> {
  const activeParent = alias(regions, 'active_parent')
  const [regionRows, categoryRows, tagRows] = await Promise.all([
    db
      .select({
        key: regions.key,
        label: regions.label,
        // حي منطقته العامة معطّلة يظهر في المستوى الأول بدل أن يختفي.
        parentKey: activeParent.key,
        centerLat: regions.centerLat,
        centerLon: regions.centerLon,
        radiusKm: regions.radiusKm,
      })
      .from(regions)
      .leftJoin(
        activeParent,
        and(eq(activeParent.id, regions.parentId), eq(activeParent.status, 'active')),
      )
      .where(eq(regions.status, 'active'))
      .orderBy(asc(regions.sortOrder), asc(regions.key)),
    db
      .select({ key: categories.key, label: categories.label })
      .from(categories)
      // The map's chips are the map categories only (Free / VIP, client Oct
      // 2026); activity-only categories stay sub-categories for search.
      .where(
        and(
          eq(categories.status, 'active'),
          ne(categories.key, 'all'),
          isNotNull(categories.mapTier),
        ),
      )
      .orderBy(asc(categories.mapOrder), asc(categories.key)),
    db
      .select({ key: tags.key, label: tags.label })
      .from(tags)
      .where(eq(tags.status, 'active'))
      .orderBy(asc(tags.sortOrder), asc(tags.key)),
  ])
  return { regions: regionRows, categories: categoryRows, tags: tagRows }
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

/**
 * Reviews written about this activity, and only this activity.
 *
 * The prototype filtered a shared pool by tag overlap and fell back to
 * `slice(0, 3)` when nothing matched, so unrelated reviews were displayed as
 * though they belonged to the item being viewed.
 */
export async function reviewsForActivity(activityId: string): Promise<ReviewDto[]> {
  const rows = await db
    .select()
    .from(reviews)
    .where(and(LIVE_REVIEW, eq(reviews.activityId, activityId)))
    .orderBy(desc(reviews.createdAt))

  return rows.map((row) => ({
    id: row.id,
    authorName: row.authorName,
    authorCountry: row.authorCountry,
    stars: row.stars,
    body: row.body,
    isVerified: row.orderId !== null,
    createdAt: row.createdAt.toISOString(),
  }))
}

// ---------------------------------------------------------------------------
// Driver fleet
// ---------------------------------------------------------------------------

export async function listDriverVehicles(): Promise<DriverVehicleDto[]> {
  const rows = await db
    .select()
    .from(driverVehicles)
    .orderBy(asc(driverVehicles.sortOrder), asc(driverVehicles.minPassengers))

  const out: DriverVehicleDto[] = []
  for (const row of rows) {
    // A class outside sedan/suv/van has no pricing or capacity rule behind it,
    // so it is dropped rather than rendered as an unbookable option.
    if (!isVehicleClass(row.vehicleClass)) continue
    out.push({
      id: row.id,
      vehicleClass: row.vehicleClass,
      label: row.label,
      description: row.description,
      minPassengers: row.minPassengers,
      maxPassengers: row.maxPassengers,
      dayRateMinor: row.dayRateMinor,
      currency: row.currency,
      fleetSize: row.fleetSize,
      sortOrder: row.sortOrder,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Site search
// ---------------------------------------------------------------------------

/**
 * Cross-entity search.
 *
 * Matches the requested locale and English, so "Batur" finds the mountain from
 * the Arabic site and an Arabic query still works when only the English string
 * is filled in. Ordered by entity type, matching the overlay's grouping.
 *
 * Map places are matched by name only and are returned unconditionally — the
 * hit reveals nothing beyond the name and category, which is what the pin
 * already shows on the free tier. Coordinates and images stay behind
 * `buildMapPayload`.
 */
export async function search(
  q: string,
  locale: Locale,
  limit: number = SEARCH_LIMIT,
): Promise<SearchHit[]> {
  const needle = normalizeQuery(q)
  if (needle === null) return []

  const perType = clampLimit(limit, SEARCH_LIMIT)

  const [activityRows, placeRows, itineraryRows, packageRows, articleRows] = await Promise.all([
    db
      .select({ activity: activities, hero: media })
      .from(activities)
      .leftJoin(media, eq(media.id, activities.heroImageId))
      .where(
        and(
          LIVE_ACTIVITY,
          or(
            matchesLocalized(activities.name, locale, needle),
            matchesLocalized(activities.area, locale, needle),
          ),
        ),
      )
      .orderBy(asc(localizedText(activities.name, locale, activities.slug)))
      .limit(perType),

    db
      .select({ place: mapPlaces, hero: media })
      .from(mapPlaces)
      .leftJoin(media, eq(media.id, mapPlaces.heroImageId))
      // Free places only. This endpoint is anonymous and shared, so returning a
      // locked place's name and photo here would undo the map's server-side
      // redaction for anyone who searches letter by letter. Paid places are
      // searchable through /api/places/search, which knows who is asking.
      .where(
        and(
          LIVE_PLACE,
          eq(mapPlaces.isFree, true),
          eq(mapPlaces.isHiddenGem, false),
          matchesLocalized(mapPlaces.name, locale, needle),
        ),
      )
      .orderBy(asc(localizedText(mapPlaces.name, locale, mapPlaces.slug)))
      .limit(perType),

    db
      .select({ itinerary: itineraries, hero: media })
      .from(itineraries)
      .leftJoin(media, eq(media.id, itineraries.heroImageId))
      .where(and(LIVE_ITINERARY, matchesLocalized(itineraries.name, locale, needle)))
      .orderBy(asc(itineraries.days))
      .limit(perType),

    db
      .select({ pkg: packages, hero: media })
      .from(packages)
      .leftJoin(media, eq(media.id, packages.heroImageId))
      .where(and(LIVE_PACKAGE, matchesLocalized(packages.name, locale, needle)))
      .orderBy(asc(packages.priceMinor))
      .limit(perType),

    db
      .select({ article: articles, hero: media })
      .from(articles)
      .leftJoin(media, eq(media.id, articles.heroImageId))
      .where(and(LIVE_ARTICLE, matchesLocalized(articles.title, locale, needle)))
      .orderBy(sql`${articles.publishedAt} desc nulls last`)
      .limit(perType),
  ])

  const sharedMedia = placeRows.length === 0 ? new Set<string>() : await widelySharedMediaIds()
  const hits: SearchHit[] = [
    ...activityRows.map(({ activity, hero }) => ({
      type: 'activity' as const,
      id: activity.id,
      slug: activity.slug,
      href: entityHref('activity', activity.slug),
      title: activity.name,
      subtitle: activity.area,
      days: null,
      hero: toMedia(hero),
    })),
    ...placeRows.map(({ place, hero }) => ({
      type: 'place' as const,
      id: place.id,
      slug: place.slug,
      href: entityHref('place', place.slug),
      title: place.name,
      subtitle: place.category,
      days: null,
      hero: toMedia(unlessShared(hero, sharedMedia)),
    })),
    ...itineraryRows.map(({ itinerary, hero }) => ({
      type: 'itinerary' as const,
      id: itinerary.id,
      slug: itinerary.slug,
      href: entityHref('itinerary', itinerary.slug),
      title: itinerary.name,
      subtitle: itinerary.blurb,
      days: itinerary.days,
      hero: toMedia(hero),
    })),
    ...packageRows.map(({ pkg, hero }) => ({
      type: 'package' as const,
      id: pkg.id,
      slug: pkg.slug,
      href: entityHref('package', pkg.slug),
      title: pkg.name,
      subtitle: pkg.blurb,
      days: pkg.days,
      hero: toMedia(hero),
    })),
    ...articleRows.map(({ article, hero }) => ({
      type: 'article' as const,
      id: article.id,
      slug: article.slug,
      href: entityHref('article', article.slug),
      title: article.title,
      subtitle: article.excerpt,
      days: null,
      hero: toMedia(hero),
    })),
  ]

  return hits.slice(0, perType)
}

/**
 * The home «free Bali guide» cards (owner, Oct 2026): label, icon and the
 * owner's card photo (Studio → Taxonomy) for the given category keys, in the
 * order asked. A category not in the database yet is simply absent.
 */
export async function listGuideCategories(keys: readonly string[]): Promise<
  {
    key: string
    label: LocalizedText
    icon: string | null
    imageUrl: string | null
  }[]
> {
  if (keys.length === 0) return []
  const rows = await db
    .select({
      key: categories.key,
      label: categories.label,
      icon: categories.icon,
      mediaId: media.id,
      objectKey: media.objectKey,
      mediaWidth: media.width,
      mediaDeleted: media.deletedAt,
    })
    .from(categories)
    .leftJoin(media, eq(media.id, categories.imageId))
    .where(and(inArray(categories.key, [...keys]), eq(categories.status, 'active')))
  const byKey = new Map(rows.map((row) => [row.key, row]))
  return keys.flatMap((key) => {
    const row = byKey.get(key)
    if (!row) return []
    return [
      {
        key: row.key,
        label: row.label,
        icon: row.icon,
        imageUrl:
          row.mediaId !== null &&
          row.objectKey !== null &&
          row.mediaWidth !== null &&
          row.mediaDeleted === null
            ? ladderUrl({ id: row.mediaId, objectKey: row.objectKey, width: row.mediaWidth }, 640)
            : null,
      },
    ]
  })
}

/** One media-library image's public URL (null when missing or archived). */
export async function mediaUrlById(id: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const [row] = await db
    .select({ id: media.id, objectKey: media.objectKey, width: media.width })
    .from(media)
    .where(and(eq(media.id, id), isNull(media.deletedAt)))
    .limit(1)
  return row ? ladderUrl(row, 1280) : null
}

/** Several media ids → public URLs in one query (archived/missing ids are left out). */
export async function mediaUrlsByIds(ids: readonly string[]): Promise<Map<string, string>> {
  const valid = [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))]
  if (valid.length === 0) return new Map()
  const rows = await db
    .select({ id: media.id, objectKey: media.objectKey, width: media.width })
    .from(media)
    .where(and(inArray(media.id, valid), isNull(media.deletedAt)))
  return new Map(rows.map((row) => [row.id, ladderUrl(row, 1280)]))
}
