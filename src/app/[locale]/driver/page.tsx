/**
 * Private driver — design «الشكل 3» (owner, Dec 2026; opened 10 Dec 2026:
 * «عايزين نفتح صفحة السواقين»). The cars and their prices come from Studio →
 * Transport; booking adds one trip line per day on the hidden
 * `bali-private-driver` activity (lib/driver, ./actions.ts).
 */

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { Icon, type IconName } from '@/components/ui'
import { BrandImg } from '@/components/ui/brand-img'
import { isLocale, locales } from '@/i18n/config'
import { readOpenSections } from '@/lib/content/open-sections'
import { loadDriver } from '@/lib/driver/load'
import { FEATURES } from '@/lib/features'

import { pageMetadata } from '../_meta'
import { DriverPicker } from './driver-picker'

import '@/styles/bt-driver.css'

export const revalidate = 300

const HERO = '/brand/driver-car.webp'

const INCLUDES: readonly { key: string; icon: IconName }[] = [
  { key: 'i1', icon: 'car' },
  { key: 'i2', icon: 'bed' },
  { key: 'i3', icon: 'clock' },
  { key: 'i4', icon: 'shield' },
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
  if (!isLocale(locale) || !FEATURES.driverPage) notFound()
  const t = await getTranslations({ locale })
  return pageMetadata({
    locale,
    path: '/driver',
    title: t('drv_meta_t'),
    description: t('drv_lede'),
  })
}

export default async function DriverPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isLocale(locale) || !FEATURES.driverPage) notFound()
  setRequestLocale(locale)
  const [t, catalog, open] = await Promise.all([
    getTranslations({ locale }),
    loadDriver(),
    readOpenSections(),
  ])

  return (
    <main className="drv">
      <section className="wrap drv-hero">
        <div className="drv-hero-tx">
          <span className="drv-pill">
            <Icon name="car" size={16} />
            {t('drv_pill')}
          </span>
          <h1>
            {t('drv_title_a')} <em>{t('drv_title_b')}</em>
          </h1>
          <p>{t('drv_lede')}</p>
        </div>
        <div className="drv-hero-ph">
          <BrandImg
            src={HERO}
            alt={t('drv_hero_alt')}
            sizes="(min-width: 900px) 50vw, 92vw"
            loading="eager"
          />
        </div>
      </section>

      <div className="wrap">
        {/* «قريبًا» until the owner opens it in Studio (18 Dec 2026). */}
        {!open.driverOpen ? (
          <div className="drv-closed drv-soon" role="status">
            <span className="drv-pill">
              <Icon name="clock" size={16} />
              {t('hv6_guide_soon')}
            </span>
            <p>{t('drv_soon')}</p>
          </div>
        ) : catalog ? (
          <DriverPicker cars={catalog.cars} />
        ) : (
          <p className="drv-closed">{t('drv_closed')}</p>
        )}

        <section className="drv-step drv-incl">
          <span className="drv-kick">{t('drv_incl_kick')}</span>
          <h2>{t('drv_incl_t')}</h2>
          <ul role="list">
            {INCLUDES.map((item) => (
              <li key={item.key}>
                <span>
                  <Icon name={item.icon} size={22} />
                </span>
                {t(`drv_${item.key}`)}
              </li>
            ))}
          </ul>
          <p className="drv-hint">{t('drv_incl_note')}</p>
        </section>
      </div>
    </main>
  )
}
