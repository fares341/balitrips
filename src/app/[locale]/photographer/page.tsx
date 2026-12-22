/**
 * Private photographer — design «الشكل 2» (dark, cinematic) chosen by the
 * owner (Dec 2026), with the partner's four packages (no drone). Prices come
 * from the `bali-photographer` activity in Studio; booking adds one trip line
 * per shooting day (./actions.ts).
 */

import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { Icon, type IconName } from '@/components/ui'
import { BrandImg } from '@/components/ui/brand-img'
import { isLocale, locales } from '@/i18n/config'
import { loadPhotographer } from '@/lib/photographer/load'

import { PhotoBooking } from './photo-booking'

import '@/styles/bt-photographer.css'

export const revalidate = 300

const HERO = '/brand/photo/couple-field.webp'

// g6–g9: the owner's own trip, shot by a professional photographer in Bali
// (Drive, 9 Dec 2026) — backs only, nobody's face. `ar` is the photo's own
// width and height: each card takes the photo's shape, so nothing is cropped away
// (owner, 9 Dec 2026: «الصور ليش ما تجي كاملة»).
const SHOTS = [
  { img: '/brand/photo/couple-field.webp', key: 'g1', w: 4, h: 5 },
  { img: '/brand/photo/family-garden.webp', key: 'g6', w: 3, h: 2 },
  { img: '/brand/photo/beach-boy.webp', key: 'g7', w: 2, h: 3 },
  { img: '/brand/kelingking.webp', key: 'g3', w: 767, h: 1439 },
  { img: '/brand/photo/sunset-car.webp', key: 'g8', w: 9, h: 16 },
  { img: '/brand/photo/couple-scooter.webp', key: 'g4', w: 3, h: 2 },
  { img: '/brand/photo/hand-in-hand.webp', key: 'g9', w: 3, h: 2 },
  { img: '/brand/swing.webp', key: 'g5', w: 763, h: 1158 },
] as const

const SPOTS = [
  { img: '/brand/kelingking.webp', key: 's1' },
  { img: '/brand/rice-walk.webp', key: 's2' },
  { img: '/brand/swing.webp', key: 's3' },
  { img: '/brand/cliff-beach.webp', key: 's4' },
] as const

const STEPS: readonly { key: string; icon: IconName }[] = [
  { key: '1', icon: 'camera' },
  { key: '2', icon: 'card' },
  { key: '3', icon: 'pin' },
  { key: '4', icon: 'calcheck' },
]

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  const t = await getTranslations({ locale })
  return { title: t('phg_meta_t'), description: t('phg_sub') }
}

export default async function PhotographerPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  setRequestLocale(locale)
  const [t, catalog] = await Promise.all([getTranslations({ locale }), loadPhotographer()])

  return (
    <main className="phg">
      <section className="phg-cine">
        <BrandImg src={HERO} alt="" sizes="100vw" loading="eager" className="phg-cine-img" />
        <span className="phg-rec">
          <i />
          REC
        </span>
        <div className="wrap phg-cine-tx">
          <span className="phg-kick">
            <Icon name="camera" size={15} />
            {t('phg_kick')}
          </span>
          <h1>
            {t('phg_title_a')} <em>{t('phg_title_b')}</em>
          </h1>
          <p>{t('phg_sub')}</p>
          <a className="btn btn-primary" href="#book">
            {t('phg_cta')}
          </a>
        </div>
      </section>

      <section className="wrap phg-sec">
        <div className="phg-sh">
          <small>{t('phg_gal_kick')}</small>
          <h2>{t('phg_gal_t')}</h2>
          <p>{t('phg_gal_b')}</p>
        </div>
        <div className="phg-reels">
          {SHOTS.map((shot) => (
            <figure
              key={shot.key}
              className="phg-reel"
              style={{ '--ar': `${shot.w} / ${shot.h}`, '--arn': shot.w / shot.h } as CSSProperties}
            >
              <BrandImg src={shot.img} alt="" sizes="(min-width: 900px) 40vw, 56vw" />
              <figcaption>{t(`phg_${shot.key}`)}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="wrap phg-sec" id="book">
        <div className="phg-sh">
          <small>{t('phg_book_kick')}</small>
          <h2>{t('phg_book_t')}</h2>
          <p>{t('phg_book_b')}</p>
        </div>
        {catalog ? (
          <PhotoBooking offers={catalog.offers} activityId={catalog.activityId} />
        ) : (
          <p className="phg-closed">{t('phg_closed')}</p>
        )}
      </section>

      <section className="wrap phg-sec">
        <div className="phg-sh">
          <small>{t('phg_spots_kick')}</small>
          <h2>{t('phg_spots_t')}</h2>
        </div>
        <div className="phg-spots">
          {SPOTS.map((spot) => (
            <figure key={spot.key}>
              <BrandImg src={spot.img} alt="" sizes="(min-width: 900px) 22vw, 46vw" />
              <figcaption>{t(`phg_${spot.key}`)}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="wrap phg-sec">
        <div className="phg-sh">
          <small>{t('phg_know_kick')}</small>
          <h2>{t('phg_know_t')}</h2>
        </div>
        <ul className="phg-know" role="list">
          {(['k1', 'k2', 'k3', 'k4'] as const).map((key) => (
            <li key={key}>
              <Icon name="info" size={18} />
              <span>
                <b>{t(`phg_${key}_t`)}</b>
                {t(`phg_${key}_b`)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap phg-sec phg-last">
        <div className="phg-sh">
          <small>{t('phg_steps_kick')}</small>
          <h2>{t('phg_steps_t')}</h2>
        </div>
        <ol className="phg-steps">
          {STEPS.map((step) => (
            <li key={step.key}>
              <span className="phg-si">
                <Icon name={step.icon} size={24} />
                <em>{step.key}</em>
              </span>
              <span>
                <b>{t(`phg_st${step.key}_t`)}</b>
                {t(`phg_st${step.key}_b`)}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  )
}
