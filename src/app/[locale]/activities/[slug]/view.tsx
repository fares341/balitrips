/**
 * The activity page body, shared by the public page and the staff preview
 * (drafts, in review). Everything shown is read from the database.
 */

import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'

import { Breadcrumbs, LinkButton, Tag } from '@/components/bt'
import { BrandIcon, Icon } from '@/components/ui'
import { policyLink } from '@/components/layout/routes'
import type { IconName } from '@/components/ui/icon'
import type { Locale } from '@/i18n/config'
import { getPathname, Link } from '@/i18n/routing'
import { Markdown } from '@/components/shared/markdown'
import { showsGroupSize } from '@/lib/content/activity-status'
import { placeLine } from '@/lib/content/area'
import { pick, pickList, pickOptional } from '@/lib/content/localize'
import {
  itinerariesWithActivity,
  listDriverVehicles,
  packagesWithActivity,
  relatedActivities,
  reviewsForActivity,
} from '@/lib/content/queries'
import { ENTITY_PATHS, type ActivityDetail, type ScopedText } from '@/lib/content/types'

import { ART_H, ART_SMALL_URL, ART_SMALL_W, ART_W, geoToArt } from '../../map/art-warp'
import {
  BookingBox,
  BookingProvider,
  DateChips,
  HeroPrice,
  InfoBoxes,
  MobileBookBar,
  PackageCards,
  PackageGallery,
  PackagePanel,
  PartyLimitLines,
  PartySizeText,
  type BookingData,
} from './booking'
import { todayInBali } from '@/lib/booking-rules'
import { partyRange } from './party'
import { Reveal, RelatedRow, SaveButton, SectionNav, SeeMore, ShareButton } from './detail-client'
import { dedupeImages } from '@/lib/content/image-dedupe'
import { packagePictures } from '@/lib/content/package-pictures'
import { Money } from '@/components/currency/currency-context'
import { fromUnit } from '@/components/cards/from-unit'
import { DEFAULT_FX, toSarMinor } from '@/lib/currency/fx'
import { JsonLd } from '@/components/seo/json-ld'
import { shareUrl } from '@/lib/seo/site-origin'

import '@/styles/bt-activity.css'
import '@/styles/bt-activity4.css'
import { loadTransport } from '@/lib/transport/store'
import { offersFor, TRANSPORT_ZONES } from '@/lib/transport/price'

const HUB_PATH = ENTITY_PATHS.activity

/** Location map: the illustrated artwork at this scale, centred on the area. */
const MINIMAP_SCALE = 1.15

export async function ActivityView({
  activity,
  lang,
  preview = false,
}: {
  activity: ActivityDetail
  lang: Locale
  /** Staff preview of a page that is not public yet: a banner says so. */
  preview?: boolean
}) {
  const [t, bundles, itineraries, related, reviews, vehicles, transport] = await Promise.all([
    getTranslations(),
    packagesWithActivity(activity.id),
    itinerariesWithActivity(activity.id),
    relatedActivities(activity.id, activity.relatedIds, 8),
    reviewsForActivity(activity.id),
    listDriverVehicles(),
    loadTransport(),
  ])
  // Cars with a driver (Dec 2026): those priced for the activity's zone.
  const carOffers =
    transport.enabled && activity.currency === 'SAR'
      ? offersFor([...transport.cars.values()], activity.transportZone, transport.idrPerSar)
      : []

  const name = pick(activity.name, lang, activity.slug)
  const place = placeLine(activity.area, activity.region, lang)
  const duration = pickOptional(activity.duration, lang)
  const description = pickOptional(activity.description, lang)
  const headline = pickOptional(activity.headline, lang)
  const highlights = pickList(activity.highlights, lang)
  /** Activity lines with the package each one is tied to (null = every package). */
  const scoped = (lines: readonly ScopedText[]) =>
    lines
      .map((line) => ({ text: pick(line, lang), pkg: line.pkg ?? null }))
      .filter((line) => line.text !== '')
  const whatToBring = pickList(activity.whatToBring, lang)
  const ageConditions = pickList(activity.ageConditions, lang)
  // Site-wide default (client, Oct 2026) when the activity has its own none.
  const cancellation = pickOptional(activity.cancellationPolicy, lang) ?? t('cancel_default')
  const meetingAddress = pickOptional(activity.meeting.address, lang)
  const meetingTime = pickOptional(activity.meeting.timeNote, lang)

  const faq = activity.faq
    .map((entry) => ({ q: pick(entry.q, lang), a: pick(entry.a, lang), pkg: entry.pkg ?? null }))
    .filter((entry) => entry.q !== '' && entry.a !== '')

  const timeSlots = activity.timeSlots.filter((slot) => /^\d{2}:\d{2}$/.test(slot))
  // The «schedule» fact is a time, not a sentence: the opening hours found in
  // the meeting note («… 09:00 – 16:00»), the note itself when it is short, or
  // nothing (the whole note is in the meeting-point card either way).
  const schedule = timeSlots.length > 0 ? timeSlots.join(' · ') : shortSchedule(meetingTime)
  const scheduleIsTime = schedule !== null && /^[\d:·–\s]+$/.test(schedule)

  const pictures = packagePictures(
    activity.tiers.map((tier) => tier.image ?? tier.gallery[0] ?? null),
    dedupeImages(activity.gallery),
  )

  const booking: BookingData = {
    activityId: activity.id,
    renderedToday: todayInBali(),
    name,
    bookable: activity.bookable,
    from: activity.from ?? null,
    currency: activity.currency,
    basePriceMinor: activity.priceMinor,
    maxGuests: activity.maxGuests,
    minGuests: activity.minGuests,
    leadTimeHours: activity.leadTimeHours,
    minAdvanceDays: activity.minAdvanceDays,
    bookingCutoff: activity.bookingCutoff,
    timeSlots,
    multiDay: activity.multiDay,
    packages: activity.tiers.map((tier, tierIndex) => ({
      id: tier.id,
      name: pick(tier.name, lang, tier.key),
      tagline: pickOptional(tier.tagline, lang),
      // Packages are priced in the activity's currency; a stray row in
      // another currency would be refused by the server, so it is shown off.
      priceMinor: tier.priceMinor,
      pricing: tier.pricing,
      groupMax: tier.groupMax,
      maxGuests: tier.maxGuests,
      minGuests: tier.minGuests,
      includes: pickList(tier.includes, lang),
      excludes: pickList(tier.excludes, lang),
      includesAddons: tier.includesAddons,
      available: tier.available && tier.currency === activity.currency,
      popular: tier.isPopular,
      features: pickList(tier.features, lang),
      highlights: pickList(tier.highlights, lang),
      details: pickList(tier.details, lang),
      notes: pickList(tier.notes, lang),
      includedActivities: tier.includedActivities.map((inc) => ({
        id: inc.id,
        name: pick(inc.name, lang, inc.slug),
        href: inc.href,
        duration: pickOptional(inc.duration, lang),
        timeSlots: inc.timeSlots.filter((slot) => /^\d{2}:\d{2}$/.test(slot)),
        timing: inc.timing,
      })),
      childPriceMinor: tier.pricing === 'per_person' ? tier.childPriceMinor : null,
      singlePriceMinor: tier.pricing === 'per_couple' ? tier.singlePriceMinor : null,
      seasons: tier.seasons,
      compareAtPriceMinor: tier.compareAtPriceMinor,
      badge:
        tier.badgeLabel !== null || tier.badgeColor !== null
          ? { label: pickOptional(tier.badgeLabel, lang), color: tier.badgeColor }
          : null,
      imageUrl: tier.image?.url ?? null,
      picture: ((image) =>
        image
          ? { url: image.url, srcSetAvif: image.srcSetAvif, srcSetWebp: image.srcSetWebp }
          : null)(pictures[tierIndex] ?? null),
      gallery: dedupeImages(tier.gallery).map((image, index) => ({
        id: image.id,
        url: image.url,
        alt:
          ownAlt(image.alt, lang) ??
          t('act_gal_alt', { name: pick(tier.name, lang), n: index + 1 }),
        srcSetAvif: image.srcSetAvif,
        srcSetWebp: image.srcSetWebp,
      })),
      duration: pickOptional(tier.duration, lang),
      description: pickOptional(tier.description, lang),
    })),
    addons: activity.addons.map((addon) => ({
      id: addon.id,
      name: pick(addon.name, lang),
      description: pickOptional(addon.description, lang),
      priceMinor: addon.priceMinor,
      currency: addon.currency,
      pricing: addon.pricing,
      maxQty: addon.maxQty,
      onlyPackages: addon.onlyPackages,
      requiresAddonId: addon.requiresAddonId,
      available: addon.available && addon.currency === activity.currency,
      required: addon.required,
      imageUrl: addon.image?.url ?? null,
      unitLabel: pickOptional(addon.unitLabel, lang),
      priceTiers: addon.priceTiers,
      incompatibleWith: addon.incompatibleWith,
    })),
    transport:
      carOffers.length > 0 && activity.transportZone
        ? {
            zone: activity.transportZone,
            zones: TRANSPORT_ZONES.map((z) => ({ key: z.key, label: pick(z.label, lang) })),
            cars: carOffers.map((car) => ({
              id: car.id,
              key: car.key,
              name: pick(car.name, lang, car.key),
              imageUrl: car.imageUrl,
              capacity: car.capacity,
              pricing: car.pricing,
              status: car.status,
              dayMinor: car.dayMinor,
              hourMinor: car.hourMinor,
              overtimeMinor: car.overtimeMinor,
              luxury: car.luxury,
              byZone: car.byZone,
            })),
          }
        : null,
    vehicles: vehicles.map((v) => ({
      vehicleClass: v.vehicleClass,
      label: pick(v.label, lang, v.vehicleClass),
      dayRateMinor: v.dayRateMinor,
      currency: v.currency,
    })),
    childAges: activity.childAges,
    info: {
      instantConfirmation: activity.instantConfirmation,
      freeCancellationHours: activity.freeCancellationHours,
      place,
      duration,
      included: scoped(activity.included),
      excluded: scoped(activity.excluded),
      suitableFor: scoped(activity.suitableFor),
      importantNotes: scoped(activity.importantNotes),
      heroUrl: activity.hero?.url ?? null,
      // The activity's own policy, first line, in full: a rule cut mid-word
      // («no refund when cancel…») above «Book now» reads as hiding something.
      cancelShort: (() => {
        const own = pickOptional(activity.cancellationPolicy, lang)
        const first = own?.split(/\r?\n/)[0]?.trim() ?? ''
        return first === '' ? null : first
      })(),
    },
  }

  const hasPackages = booking.packages.length > 0

  const reviewAverage =
    reviews.length > 0 ? reviews.reduce((sum, r) => sum + r.stars, 0) / reviews.length : null

  // Quick facts beside the gallery: location, group size, schedule, duration.
  // A fact without data is left out (never «flexible» made up for it).
  // The party a booking holds, from the packages on sale: the same numbers
  // the booking box enforces (never the activity's column beside a package's).
  const party = partyRange(activity, booking.packages)
  const min = party.min
  const quick: {
    icon: 'pin' | 'users' | 'cal' | 'clock'
    label: string
    value: ReactNode
    ltr?: boolean
  }[] = []
  if (place) quick.push({ icon: 'pin', label: t('act_qf_location'), value: place })
  // A cap left at the column default is not a fact the owner gave: not shown.
  if (showsGroupSize(party.max, min)) {
    // Follows the chosen package (client), like the booking box under it.
    quick.push({ icon: 'users', label: t('act_qf_group'), value: <PartySizeText /> })
  }
  if (schedule) {
    quick.push({
      icon: 'cal',
      label: t('act_qf_schedule'),
      value: schedule,
      ltr: scheduleIsTime,
    })
  }
  if (duration) quick.push({ icon: 'clock', label: t('act_qf_duration'), value: duration })

  const packageName = new Map(booking.packages.map((p) => [p.id, p.name]))

  // «التفاصيل»: what is included (the boxes), then one folding row per
  // subject — about, more information, ages, what to bring, cancellation,
  // questions. A subject without data is left out.
  const moreInfo = [
    ...(activity.leadTimeHours > 0 ? [t('act_info_lead', { n: activity.leadTimeHours })] : []),
  ]
  const showsParty = showsGroupSize(party.max, min)
  const hasMeeting =
    meetingAddress !== null || meetingTime !== null || activity.meeting.mapUrl !== null
  const folds: { id: string; icon: IconName; title: string; body: ReactElement }[] = []
  if (description) {
    folds.push({
      id: 'acc-about',
      icon: 'info',
      title: t('act_about_t'),
      body: <Markdown source={description} className="act-desc" />,
    })
  }
  if (moreInfo.length > 0 || showsParty) {
    folds.push({
      id: 'acc-more',
      icon: 'list',
      title: t('act_more_info_t'),
      // The party limits are the chosen package's, as in the booking box.
      body: <CheckList items={moreInfo}>{showsParty ? <PartyLimitLines /> : null}</CheckList>,
    })
  }
  if (ageConditions.length > 0) {
    folds.push({
      id: 'acc-age',
      icon: 'users',
      title: t('act_age_t'),
      body: <CheckList items={ageConditions} />,
    })
  }
  if (whatToBring.length > 0) {
    folds.push({
      id: 'acc-bring',
      icon: 'bag',
      title: t('act_bring_t'),
      body: <CheckList items={whatToBring} />,
    })
  }
  folds.push({
    id: 'acc-cancel',
    icon: 'shield',
    title: t('act_tab_cancel'),
    body: (
      <div className="stack" style={{ gap: 10 }}>
        {activity.freeCancellationHours !== null ? (
          <p className="ok-line">
            <Icon name="shield" size={18} />{' '}
            {t('act_detail_free_cancel', { n: activity.freeCancellationHours })}
          </p>
        ) : null}
        <p className="pre a4-policy">{cancellation}</p>
        {/* Which rule wins (QA, 21 Dec 2026: «no cash refund assumed» here,
            a refund in the general policy when no alternative works). */}
        <p className="muted">{t('act_cancel_rule')}</p>
        <Link
          className="link"
          href={policyLink('/refund', lang)}
          style={{ alignSelf: 'flex-start' }}
        >
          {t('act_cancel_general')}
        </Link>
      </div>
    ),
  })
  if (faq.length > 0) {
    folds.push({
      id: 'acc-faq',
      icon: 'chat',
      title: t('act_tab_faq'),
      body: (
        <div className="acc">
          {faq.map((entry, index) => (
            <details key={`${index}-${entry.q}`}>
              <summary>
                {entry.q}
                {entry.pkg && packageName.has(entry.pkg) ? (
                  <small className="faq-pkg">{packageName.get(entry.pkg)}</small>
                ) : null}
                <span className="pm" aria-hidden="true">
                  <Icon name="plus" size={16} stroke={2.2} />
                </span>
              </summary>
              <div className="acc-body">{entry.a}</div>
            </details>
          ))}
        </div>
      ),
    })
  }

  // Each picture once (merged activities gathered every source's photos).
  // A photo without its own description is named after the activity and its
  // place in the gallery («Bali Zoo — photo 3»), never left without alt text.
  const galleryImages = dedupeImages(activity.gallery).map((image, index) => ({
    id: image.id,
    url: image.url,
    alt: ownAlt(image.alt, lang) ?? t('act_gal_alt', { name, n: index + 1 }),
    srcSetAvif: image.srcSetAvif,
    srcSetWebp: image.srcSetWebp,
  }))

  // Position on the illustrated artwork (the small copy's pixels).
  const pin = activity.location
    ? (([x, y]) => ({
        x: (Math.max(0, Math.min(ART_W, x)) * ART_SMALL_W) / ART_W,
        y: (Math.max(0, Math.min(ART_H, y)) * ART_SMALL_W) / ART_W,
      }))(geoToArt(activity.location.lon, activity.location.lat))
    : null
  const mapHref = activity.region ? `/map?region=${activity.region.key}` : '/map'

  // L17/L18: structured data and og:type=product. React hoists the <meta>
  // into <head>; Next's typed openGraph has no 'product' type. No rating is
  // claimed unless real published reviews exist.
  const ldDescription =
    pickOptional(activity.shortDescription, lang) ?? pickOptional(activity.headline, lang) ?? name
  const ldSar =
    activity.priceMinor > 0
      ? toSarMinor(activity.priceMinor, activity.currency, DEFAULT_FX.rates)
      : null
  const ldPriceMinor = ldSar !== null && ldSar > 0 ? ldSar : null
  const productLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': ['Product', 'TouristTrip'],
    name,
    description: ldDescription,
    url: shareUrl(getPathname({ href: `${HUB_PATH}/${activity.slug}`, locale: lang })),
    ...(activity.hero ? { image: shareUrl(activity.hero.url) } : {}),
    brand: { '@type': 'Brand', name: 'Bali Trips' },
    // An activity with nothing to sell carries no offer at all: never a
    // price of 0, never InStock.
    ...(ldPriceMinor !== null
      ? {
          offers: {
            '@type': 'Offer',
            // SAR: the base currency, and what is charged (never the visitor's ≈ price).
            price: ldPriceMinor / 100,
            priceCurrency: 'SAR',
            availability: activity.bookable
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
          },
        }
      : {}),
    ...(reviewAverage !== null
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Math.round(reviewAverage * 10) / 10,
            reviewCount: reviews.length,
          },
        }
      : {}),
  }

  const lede = pickOptional(activity.shortDescription, lang) ?? headline

  const sections = [
    ...(activity.bookable || hasPackages ? [{ id: 'packages', label: t('act_nav_packages') }] : []),
    ...(highlights.length > 0 ? [{ id: 'highlights', label: t('act_nav_highlights') }] : []),
    { id: 'details', label: t('act_sec_details') },
    ...(hasMeeting ? [{ id: 'meet', label: t('act_meet_t') }] : []),
    ...(reviews.length > 0 ? [{ id: 'reviews', label: t('act_rev_t') }] : []),
  ]

  return (
    <main className="act-detail act2 act3 act4">
      <meta property="og:type" content="product" />
      <JsonLd data={productLd} />
      <div className="wrap">
        <Breadcrumbs
          label={t('c_breadcrumb')}
          trail={[
            { label: t('c_home'), href: '/' },
            { label: t('navr_act'), href: HUB_PATH },
            { label: name },
          ]}
        />

        {preview ? (
          <div className="alert alert-warn act-off" role="status">
            <Icon name="eye" size={18} />
            <span>
              <b>{t('act_preview_t')}</b> {t('act_preview_b', { status: activity.status })}
            </span>
          </div>
        ) : null}

        <BookingProvider data={booking}>
          <div className="a4-gal">
            <PackageGallery
              images={galleryImages}
              mobileHero={
                activity.mobileHero
                  ? {
                      id: activity.mobileHero.id,
                      url: activity.mobileHero.url,
                      alt: ownAlt(activity.mobileHero.alt, lang) ?? name,
                      srcSetAvif: activity.mobileHero.srcSetAvif,
                      srcSetWebp: activity.mobileHero.srcSetWebp,
                    }
                  : null
              }
              video={
                activity.video
                  ? { provider: activity.video.provider, embedUrl: activity.video.embedUrl }
                  : null
              }
            />
          </div>

          <div className="a4-cols">
            <div className="a4-main">
              <header className="a4-head">
                {activity.mostPopular ? (
                  <Tag variant="sun" icon="star">
                    {t('act_badge_popular')}
                  </Tag>
                ) : null}
                <h1 className="h1">{name}</h1>
                {place ? (
                  <p className="ahero-place">
                    <Icon name="pin" size={16} /> {place}
                  </p>
                ) : null}
                {reviewAverage !== null ? (
                  <p className="ahero-rating">
                    <Icon name="star" size={16} />
                    <b dir="ltr">{reviewAverage.toFixed(1)}</b>
                    <span className="muted">{t('act_rev_count_paren', { n: reviews.length })}</span>
                  </p>
                ) : null}
                <div className="a4-head-row">
                  <HeroPrice />
                  <div className="row ahero-actions">
                    <ShareButton />
                    <SaveButton activityId={activity.id} />
                  </div>
                </div>
              </header>
              {quick.length > 0 ? (
                <ul className={`a4-facts n${quick.length}`} aria-label={t('act_sec_details')}>
                  {quick.map((fact, index) => (
                    <li key={fact.label} style={{ '--i': index } as CSSProperties}>
                      <span className="a4-ic" aria-hidden="true">
                        <Icon name={fact.icon} size={18} />
                      </span>
                      <span>
                        <b
                          className={fact.ltr ? 'num' : undefined}
                          dir={fact.ltr ? 'ltr' : undefined}
                        >
                          {fact.value}
                        </b>
                        <small className="muted">{fact.label}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {lede ? <p className="lede act-lede a4-lede">{lede}</p> : null}

              {!activity.bookable ? (
                <div className="alert alert-warn act-off" role="status">
                  <Icon name="info" size={18} />
                  <span>
                    <b>{t('act_unavailable_t')}</b> {t('act_unavailable_b')}
                  </span>
                </div>
              ) : null}

              <SectionNav label={t('act_sections')} sections={sections} />

              {activity.bookable || hasPackages ? (
                <section
                  className={`a4-blk a4-rv${hasPackages ? '' : ' a4-pk-none'}`}
                  id="packages"
                >
                  {activity.promo ? (
                    <PromoBanner promo={activity.promo} locale={lang} t={t} />
                  ) : null}
                  {hasPackages ? (
                    <PackageCards />
                  ) : (
                    <>
                      <h2 className="a4-h">{t('act_choose_date')}</h2>
                      <DateChips />
                      <PackagePanel />
                    </>
                  )}
                </section>
              ) : null}

              {/* Phones, an activity without packages: its price line, under the
                  booking form. A chosen package is explained right under the
                  cards instead (owner, Dec 2026). */}
              {activity.bookable && !hasPackages ? (
                <section className="a4-blk a4-after a4-pkinfo">
                  <PackagePanel spot="after" />
                </section>
              ) : null}

              {highlights.length > 0 ? (
                <section className="a4-blk a4-rv a4-after" id="highlights">
                  <h2 className="a4-h">{t('act_highlights_t')}</h2>
                  <SeeMore height={150}>
                    <ul className="a4-hl">
                      {highlights.map((line, index) => (
                        <li key={line} style={{ '--i': index } as CSSProperties}>
                          <span className="a4-ic" aria-hidden="true">
                            <BrandIcon name="spark" size={16} />
                          </span>
                          {line}
                        </li>
                      ))}
                    </ul>
                  </SeeMore>
                </section>
              ) : null}

              <section className="a4-blk a4-rv a4-after" id="details">
                <h2 className="a4-h">{t('act_sec_details')}</h2>
                <InfoBoxes />
                <div className="a4-folds">
                  {/* Owner, Dec 2026: every row starts closed (the page was long). */}
                  {folds.map((fold) => (
                    <details key={fold.id} id={fold.id} className="a4-fold">
                      <summary>
                        <span className="a4-ic" aria-hidden="true">
                          <Icon name={fold.icon} size={17} />
                        </span>
                        {fold.title}
                      </summary>
                      <div className="a4-fold-body">{fold.body}</div>
                    </details>
                  ))}
                </div>
              </section>

              {hasMeeting ? (
                <section className="a4-blk a4-rv a4-after" id="meet">
                  <h2 className="a4-h">{t('act_meet_t')}</h2>
                  <div className="a4-meet">
                    <span className="a4-pin" aria-hidden="true">
                      <Icon name="pin" size={20} />
                    </span>
                    <div className="stack" style={{ gap: 6 }}>
                      {meetingAddress ? <p className="pre">{meetingAddress}</p> : null}
                      {meetingTime ? (
                        <p className="muted">
                          <Icon name="clock" size={15} /> {t('act_meet_time')}: {meetingTime}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {activity.meeting.mapUrl ? (
                    <a
                      className="btn btn-outline btn-sm a4-meet-btn"
                      href={activity.meeting.mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="map" size={16} /> {t('act_meet_map')}
                    </a>
                  ) : null}
                </section>
              ) : null}

              {reviews.length > 0 && reviewAverage !== null ? (
                <section className="a4-blk a4-rv a4-after" id="reviews">
                  <h2 className="a4-h">{t('act_rev_t')}</h2>
                  <div className="row rev-head">
                    <b className="rev-avg" dir="ltr">
                      {reviewAverage.toFixed(1)}
                    </b>
                    <span className="stack" style={{ gap: 2 }}>
                      <StarRow value={reviewAverage} />
                      <small className="muted">{t('act_rev_count', { n: reviews.length })}</small>
                    </span>
                  </div>
                  <div className="grid g2">
                    {reviews.slice(0, 6).map((review) => (
                      <figure key={review.id} className="panel rev">
                        <StarRow value={review.stars} />
                        {review.body ? <blockquote>{pick(review.body, lang)}</blockquote> : null}
                        <figcaption className="muted">
                          {review.authorName}
                          {review.authorCountry ? ` · ${pick(review.authorCountry, lang)}` : ''}
                          {review.isVerified ? ` · ${t('act_rev_verified')}` : ''}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>

            <aside className="a4-aside" id="book" aria-label={t('act_book_label')}>
              <BookingBox />
            </aside>
          </div>
          <MobileBookBar />
        </BookingProvider>

        <section className={related.length > 0 ? 'arel' : 'arel arel-solo'}>
          {related.length > 0 ? (
            <RelatedRow
              title={t('act_similar_t')}
              items={related.map((other) => ({
                id: other.id,
                href: other.href,
                name: pick(other.name, lang, other.slug),
                area: placeLine(other.area, other.region, lang),
                price:
                  other.priceMinor > 0 ? (
                    <Money minor={other.priceMinor} currency={other.currency} />
                  ) : null,
                imageUrl: other.hero?.url ?? null,
                unavailable: other.unavailable === true,
              }))}
            />
          ) : null}
          <div className="panel map-card2">
            {pin ? (
              // The artwork is not mirrored in RTL: positioned left-to-right.
              <div className="minimap" dir="ltr">
                {/* eslint-disable-next-line @next/next/no-img-element -- fixed brand raster, positioned by CSS */}
                <img
                  src={ART_SMALL_URL}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  style={{
                    width: ART_SMALL_W * MINIMAP_SCALE,
                    height: Math.round((ART_SMALL_W * ART_H) / ART_W) * MINIMAP_SCALE,
                    insetInlineStart: `calc(50% - ${Math.round(pin.x * MINIMAP_SCALE)}px)`,
                    insetBlockStart: `calc(50% - ${Math.round(pin.y * MINIMAP_SCALE)}px)`,
                  }}
                />
                <span className="mk" aria-hidden="true" />
              </div>
            ) : null}
            <div className="map-card2-foot">
              <span className="muted">
                {place ? t('act_map_card_b', { area: place }) : t('act_map_card_b_any')}
              </span>
              <div className="row" style={{ gap: 8 }}>
                {activity.meeting.mapUrl ? (
                  <a
                    className="btn btn-outline btn-sm"
                    href={activity.meeting.mapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="pin" size={16} />{' '}
                    <span className="map-lbl-long">{t('act_map_google')}</span>
                    <span className="map-lbl-short">{t('act_map_google_short')}</span>
                  </a>
                ) : null}
                <LinkButton href={mapHref} variant="secondary" size="sm" icon="map">
                  <span className="map-lbl-long">{t('act_map_card_btn')}</span>
                  <span className="map-lbl-short">{t('act_map_card_btn_short')}</span>
                </LinkButton>
              </div>
            </div>
          </div>
        </section>

        {bundles.length > 0 || itineraries.length > 0 ? (
          <div className="rel-panels">
            {bundles.length > 0 ? (
              <div className="panel stack">
                <h3 className="h3">{t('act_rel_pkgs')}</h3>
                <div className="rel-rail">
                  {bundles.map((pkg) => (
                    <Link key={pkg.id} className="res" href={pkg.href}>
                      {pkg.hero ? (
                        // eslint-disable-next-line @next/next/no-img-element -- small CMS thumbnail
                        <img src={pkg.hero.url} alt="" loading="lazy" />
                      ) : (
                        <span className="res-ph" aria-hidden="true" />
                      )}
                      <span className="res-txt">
                        <b>{pick(pkg.name, lang, pkg.slug)}</b>
                        <small className="muted">
                          {t('act_rel_days', { n: pkg.days })} · {t('act_from_lc')}{' '}
                          <span className="num" dir="ltr">
                            <Money minor={pkg.priceMinor} currency={pkg.currency} />
                          </span>
                        </small>
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
            {itineraries.length > 0 ? (
              <div className="panel stack">
                <h3 className="h3">{t('act_rel_itins')}</h3>
                <div className="rel-rail">
                  {itineraries.map((itinerary) => (
                    <Link key={itinerary.id} className="res" href={itinerary.href}>
                      {itinerary.hero ? (
                        // eslint-disable-next-line @next/next/no-img-element -- small CMS thumbnail
                        <img src={itinerary.hero.url} alt="" loading="lazy" />
                      ) : (
                        <span className="res-ph" aria-hidden="true" />
                      )}
                      <span className="res-txt">
                        <b>{pick(itinerary.name, lang, itinerary.slug)}</b>
                        <small className="muted">
                          PDF ·{' '}
                          <span className="num" dir="ltr">
                            <Money minor={itinerary.priceMinor} currency={itinerary.currency} />
                          </span>
                        </small>
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <Reveal />
    </main>
  )
}

/** Longest meeting note that still reads as a quick fact. */
const SCHEDULE_FACT_MAX = 28

/** A time range out of a meeting note, the note when short, else nothing. */
/**
 * A banner to another activity above the packages (owner, 23 Dec 2026: the
 * luxury yacht day left the Nusa Penida page for a page of its own; the
 * ordinary page points to it here). Chosen per activity in the Studio.
 */
function PromoBanner({
  promo,
  locale,
  t,
}: {
  promo: NonNullable<ActivityDetail['promo']>
  locale: Locale
  t: Awaited<ReturnType<typeof getTranslations>>
}) {
  const name = pick(promo.name, locale, promo.slug)
  const line = pickOptional(promo.shortDescription ?? null, locale)
  return (
    <Link href={promo.href} className="a4-promo">
      {promo.hero ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="a4-promo-ph" src={promo.hero.url} alt="" loading="lazy" />
      ) : null}
      <span className="a4-promo-b">
        <small>{t('act_promo_label')}</small>
        <b>{name}</b>
        {line ? <span className="a4-promo-m">{line}</span> : null}
      </span>
      {promo.priceMinor > 0 ? (
        <span className="a4-promo-p">
          <small>{t('act_from')}</small>
          <b dir="ltr">
            <Money minor={promo.priceMinor} currency={promo.currency} />
          </b>
          <small>{fromUnit(t, promo.from).replace(/^\/\s*/, '')}</small>
        </span>
      ) : null}
      <span className="a4-promo-go" aria-hidden="true">
        <Icon name="chevronr" size={18} stroke={2.4} className="flip" />
      </span>
    </Link>
  )
}

function shortSchedule(note: string | null): string | null {
  if (note === null) return null
  const range = /(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})/.exec(note)
  if (range) {
    const [, h1 = '', m1 = '', h2 = '', m2 = ''] = range
    return `${h1.padStart(2, '0')}:${m1} – ${h2.padStart(2, '0')}:${m2}`
  }
  return note.trim().length <= SCHEDULE_FACT_MAX ? note.trim() : null
}

/** The alt text written for this language, when there is one (no English fallback). */
function ownAlt(
  alt: Partial<Record<Locale, string>> | null | undefined,
  lang: Locale,
): string | null {
  const own = alt?.[lang]
  return typeof own === 'string' && own.trim() !== '' ? own.trim() : null
}

/** A list with green ticks (the information cards). */
function CheckList({ items, children }: { items: string[]; children?: ReactNode }) {
  return (
    <ul className="clist">
      {items.map((line) => (
        <li key={line}>
          <Icon name="check" size={15} stroke={2.4} />
          <span>{line}</span>
        </li>
      ))}
      {children}
    </ul>
  )
}

/** Five stars, the first `round(value)` filled (review header and cards). */
function StarRow({ value }: { value: number }) {
  const filled = Math.round(value)
  return (
    <span className="star-row" dir="ltr" aria-label={`${value.toFixed(1)} / 5`} role="img">
      {[1, 2, 3, 4, 5].map((n) => (
        <svg
          key={n}
          width={14}
          height={14}
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={n <= filled ? 'on' : undefined}
        >
          <path
            d="m12 3.5 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 17l-5.3 2.9 1.2-6-4.5-4.1 6-.7L12 3.5Z"
            fill="currentColor"
          />
        </svg>
      ))}
    </span>
  )
}
