/**
 * ActivityCard — v3 `activityCard` (design-reference/prototype/assets/bt.js).
 *
 * Image 4:3 with the first category as a glass chip and the heart; a meta row
 * (area, duration) with the real rating at the end (hidden when there is
 * none); the title; one short line cut from the description (`cardLine`);
 * then "From $X / unit" (the unit of the package the price comes from: person,
 * two people, group, booking — or «price on request» when nothing is on sale)
 * and the actions.
 *
 * The whole card opens the activity (stretched title link). `action` replaces
 * the default "+ Trip" button — pages pass their add-to-trip control there.
 *
 * No 'use client'; the heart is a small client island.
 */

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { LinkButton } from '@/components/bt/button'
import {
  Card,
  CardActions,
  CardBody,
  CardFoot,
  CardMedia,
  CardMeta,
  CardText,
  CardTitle,
  formatPrice,
  PriceFrom,
  Stars,
  type CardMetaItem,
} from '@/components/bt/card'
import { Tag } from '@/components/bt/chip'
import { FavButton } from '@/components/bt/fav-button'
import { BrandIcon } from '@/components/ui/brand-icon'
import { Link } from '@/i18n/routing'
import type { Locale } from '@/i18n/config'
import { placeLine } from '@/lib/content/area'
import { cardLine } from '@/lib/content/card-line'
import { pick, pickAlt, pickOptional } from '@/lib/content/localize'
import { markdownToPlain } from '@/lib/content/markdown'
import type { ActivitySummary } from '@/lib/content/types'

import { fromUnit } from './from-unit'

export type ActivityCardProps = {
  activity: ActivitySummary
  /** Replaces the default "+ Trip" button — normally an add-to-trip control. */
  action?: ReactNode
  /** Set on above-the-fold cards so the image is preloaded. */
  priority?: boolean
  /**
   * The activities list (owner, Dec 2026): a medium card — on a phone the
   * photo sits beside the text, about three cards a screen — with the title,
   * one short line, the place and the price; «+» adds it to the trip.
   */
  compact?: boolean
}

export function ActivityCard({
  activity,
  action,
  priority = false,
  compact = false,
}: ActivityCardProps) {
  const t = useTranslations()
  const locale = useLocale() as Locale

  const name = pick(activity.name, locale, activity.slug)
  const area = placeLine(activity.area, activity.region, locale)
  const duration = pickOptional(activity.duration, locale)
  // The card shows the short description written for it, else a short line
  // cut from the full description (which may carry markdown).
  const written = pickOptional(activity.shortDescription, locale)
  const fullBlurb = pickOptional(activity.blurb, locale)
  const plain = fullBlurb !== null ? markdownToPlain(fullBlurb) : ''
  const blurb = written ?? (plain !== '' ? cardLine(plain) : null)
  const category = activity.categories[0]
  const badge = category ? pick(category.label, locale, category.key) : null
  const badges =
    badge !== null || activity.mostPopular === true || activity.unavailable === true ? (
      <>
        {activity.mostPopular === true && (
          <Tag variant="sun" icon="star">
            {t('act_badge_popular')}
          </Tag>
        )}
        {badge !== null && <Tag variant="glass">{badge}</Tag>}
        {activity.unavailable === true && <Tag variant="warn">{t('act_unavailable_tag')}</Tag>}
      </>
    ) : null

  if (compact) {
    const canAdd = activity.priceMinor > 0 && activity.unavailable !== true
    return (
      <Card className="act-card act-card-c">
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
          {blurb !== null && <CardText>{blurb}</CardText>}
          {area !== null && (
            <span className="acc-loc">
              <BrandIcon name="pin" size={14} />
              <span>{area}</span>
            </span>
          )}
          <CardFoot>
            {activity.priceMinor > 0 ? (
              <PriceFrom
                label={t('bt_from')}
                amount={formatPrice(activity.priceMinor, activity.currency, locale)}
                minor={activity.priceMinor}
                currency={activity.currency}
                unit={fromUnit(t, activity.from)}
              />
            ) : (
              <div className="from from-ask">
                <b>{t('bt_price_on_request')}</b>
              </div>
            )}
            {action ??
              (canAdd ? (
                <Link
                  href={`${activity.href}#book`}
                  className="acc-add"
                  aria-label={`${t('bt_add_trip')} · ${name}`}
                >
                  <BrandIcon name="plus" size={20} />
                </Link>
              ) : null)}
          </CardFoot>
        </CardBody>
      </Card>
    )
  }

  const meta: CardMetaItem[] = []
  if (area !== null) meta.push({ icon: 'pin', label: area })
  if (duration !== null) meta.push({ icon: 'clock', label: duration })

  return (
    <Card className="act-card">
      <CardMedia
        src={activity.hero?.url}
        alt={pickAlt(activity.hero?.alt, locale, name)}
        srcSetAvif={activity.hero?.srcSetAvif}
        srcSetWebp={activity.hero?.srcSetWebp}
        priority={priority}
        badges={badges}
        fav={<FavButton kind="activity" refId={activity.id} />}
      />
      <CardBody>
        <CardMeta
          items={meta}
          end={<Stars value={activity.rating} count={activity.reviewCount} />}
        />
        <CardTitle href={activity.href}>{name}</CardTitle>
        {blurb !== null && <CardText>{blurb}</CardText>}
        <CardFoot>
          {activity.priceMinor > 0 ? (
            <PriceFrom
              label={t('bt_from')}
              amount={formatPrice(activity.priceMinor, activity.currency, locale)}
              minor={activity.priceMinor}
              currency={activity.currency}
              unit={fromUnit(t, activity.from)}
            />
          ) : (
            // Nothing to sell yet: never «from 0».
            <div className="from from-ask">
              <b>{t('bt_price_on_request')}</b>
            </div>
          )}
          <CardActions>
            {action ??
              (activity.priceMinor > 0 && activity.unavailable !== true ? (
                <LinkButton
                  href={`${activity.href}#book`}
                  variant="ghost"
                  size="sm"
                  icon="plus"
                  aria-label={t('bt_add_trip')}
                >
                  {t('bt_trip_short')}
                </LinkButton>
              ) : null)}
            <LinkButton
              href={activity.href}
              variant="secondary"
              size="sm"
              tabIndex={-1}
              aria-hidden="true"
            >
              {t('bt_details')}
            </LinkButton>
          </CardActions>
        </CardFoot>
      </CardBody>
    </Card>
  )
}
