/**
 * ActivityCard — «ج٢» (owner, Dec 2026).
 *
 * Full card (home, events, regions): the photo with the badges and the heart;
 * the place and the name over its lower edge on a dark gradient; under it one
 * price line («من 100 ﷼ / للشخص», the unit of the package the price comes
 * from — or «price on request» when nothing is on sale) and a small arrow.
 * No description and no buttons: the whole card opens the activity
 * (stretched title link), where the dates, packages and «add to trip» are.
 *
 * Compact card (activities list): the photo beside the text on a phone; the
 * name, the place, the same price line and arrow.
 *
 * No 'use client'; the heart is a small client island.
 */

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { Card, CardBody, CardMedia, CardTitle } from '@/components/bt/card'
import { Tag } from '@/components/bt/chip'
import { FavButton } from '@/components/bt/fav-button'
import { Money } from '@/components/currency/currency-context'
import { BrandIcon } from '@/components/ui/brand-icon'
import { Icon } from '@/components/ui/icon'
import type { Locale } from '@/i18n/config'
import { placeLine } from '@/lib/content/area'
import { pick, pickAlt } from '@/lib/content/localize'
import type { ActivitySummary } from '@/lib/content/types'

import { fromUnit } from './from-unit'

export type ActivityCardProps = {
  activity: ActivitySummary
  /** Set on above-the-fold cards so the image is preloaded. */
  priority?: boolean
  /**
   * The activities list (owner, Dec 2026): a medium card — on a phone the
   * photo sits beside the text, about three cards a screen — with the name,
   * the place and the price.
   */
  compact?: boolean
}

/**
 * «ج٢» (owner, Dec 2026): one quiet price line — «من 100 ﷼ / للشخص» — and a
 * small arrow; the whole card opens the activity.
 */
function PriceLine({
  minor,
  currency,
  from,
  unit,
  onRequest,
}: {
  minor: number
  currency: string
  from: string
  unit: ReactNode
  onRequest: string
}) {
  if (minor <= 0) {
    return (
      <span className="acd-price">
        <b>{onRequest}</b>
      </span>
    )
  }
  return (
    <span className="acd-price">
      <small>{from}</small>{' '}
      <b>
        <bdi className="price" dir="ltr">
          <Money minor={minor} currency={currency} />
        </bdi>
      </b>
      {unit !== null && unit !== undefined && unit !== '' && <em> / {unit}</em>}
    </span>
  )
}

export function ActivityCard({ activity, priority = false, compact = false }: ActivityCardProps) {
  const t = useTranslations()
  const locale = useLocale() as Locale

  const name = pick(activity.name, locale, activity.slug)
  const area = placeLine(activity.area, activity.region, locale)
  // «ج٢»: only «most requested» / «unavailable» on the photo — the category
  // chip crowded it (owner, Dec 2026).
  const badges =
    activity.mostPopular === true || activity.unavailable === true ? (
      <>
        {activity.mostPopular === true && (
          <Tag variant="sun" icon="star">
            {t('act_badge_popular')}
          </Tag>
        )}
        {activity.unavailable === true && <Tag variant="warn">{t('act_unavailable_tag')}</Tag>}
      </>
    ) : null

  const priceLine = (
    <PriceLine
      minor={activity.priceMinor}
      currency={activity.currency}
      from={t('c_from')}
      unit={fromUnit(t, activity.from)}
      onRequest={t('bt_price_on_request')}
    />
  )
  const arrow = (
    <span className="acd-go" aria-hidden="true">
      <Icon name="arrow" size={14} stroke={2.2} className="flip" />
    </span>
  )

  if (compact) {
    return (
      <Card className="act-card act-card-c acd">
        <CardMedia
          // A ~110px thumbnail beside the text on a phone: the 480 rung, not
          // the 1280 one (the list was fetching ~2 MB of photos up front).
          sizes="(max-width: 640px) 128px, (min-width: 1240px) 400px, 50vw"
          src={activity.hero?.url}
          alt={pickAlt(activity.hero?.alt, locale, name)}
          srcSetAvif={activity.hero?.srcSetAvif}
          srcSetWebp={activity.hero?.srcSetWebp}
          priority={priority}
          badges={
            activity.mostPopular === true || activity.unavailable === true ? (
              <>
                {activity.mostPopular === true && (
                  <Tag variant="sun" icon="star">
                    {t('act_badge_popular')}
                  </Tag>
                )}
                {activity.unavailable === true && (
                  <Tag variant="warn">{t('act_unavailable_tag')}</Tag>
                )}
              </>
            ) : null
          }
          fav={<FavButton kind="activity" refId={activity.id} />}
        />
        <CardBody>
          {/* One line (owner, Dec 2026): the name before « – », the rest is the
              place or operator; the full name stays for screen readers. */}
          <CardTitle href={activity.href}>
            <span className="acc-t" aria-hidden="true">
              {name.split(' – ')[0]}
            </span>
            <span className="sr-only">{name}</span>
          </CardTitle>
          {area !== null && (
            <span className="acc-loc">
              <BrandIcon name="pin" size={14} />
              <span>{area}</span>
            </span>
          )}
          <div className="acd-foot">
            {priceLine}
            {arrow}
          </div>
        </CardBody>
      </Card>
    )
  }

  // «ج٢» (owner, Dec 2026): the place and the name over the photo, one price
  // line under it. No description, no buttons: the card opens the activity.
  return (
    <Card className="act-card acd acd-full">
      <div className="acd-media">
        <CardMedia
          src={activity.hero?.url}
          alt={pickAlt(activity.hero?.alt, locale, name)}
          srcSetAvif={activity.hero?.srcSetAvif}
          srcSetWebp={activity.hero?.srcSetWebp}
          priority={priority}
          badges={badges}
          fav={<FavButton kind="activity" refId={activity.id} />}
        />
        <div className="acd-ov">
          {area !== null && (
            <span className="acc-loc">
              <BrandIcon name="pin" size={14} />
              <span>{area}</span>
            </span>
          )}
          <CardTitle href={activity.href}>{name}</CardTitle>
        </div>
      </div>
      <div className="acd-foot">
        {priceLine}
        {arrow}
      </div>
    </Card>
  )
}
