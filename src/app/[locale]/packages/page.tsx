/**
 * Packages hub — design «الشكل 1» chosen by the owner (Dec 2026).
 *
 * A photo hero with the budget filter, «package or itinerary?», the packages
 * as full-width cards (a three-photo collage: the package hero and two of its
 * activities), what every package includes, ideas that lead to a custom trip,
 * the booking steps, and the custom-trip banner. Real figures only: the price,
 * days, regions and what a card says is included all come from the package.
 */

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { TierFilter } from '@/components/bt/tier-filter'
import { Money } from '@/components/currency/currency-context'
import { SectionEmpty } from '@/components/shared/section-empty'
import { Icon, Photo, type IconName } from '@/components/ui'
import { BrandImg } from '@/components/ui/brand-img'
import { isLocale, locales, type Locale } from '@/i18n/config'
import { Link } from '@/i18n/routing'
import { BUDGET_TIERS, parseBudgetTier, tiersFromPrices, type BudgetTier } from '@/lib/budget-tier'
import { pick, pickAlt } from '@/lib/content/localize'
import { readOpenSections } from '@/lib/content/open-sections'
import { listPackages, packageCollages, type PackageCollage } from '@/lib/content/queries'
import { ENTITY_PATHS, type MediaDto, type PackageSummary } from '@/lib/content/types'
import { FEATURES } from '@/lib/features'
import { DEFAULT_SHARE_IMAGE } from '@/lib/seo/site-origin'

import { CUSTOM_HREF } from '../_ui/routes-extra'
import { alternates } from './_meta'

import '@/styles/bt-activity.css'
import '@/styles/bt-packages.css'

const HREF = ENTITY_PATHS.package

/** The first two cards' photos load eagerly. */
const PRIORITY_CARDS = 2

const HERO = '/brand/jungle-pool.webp'

/** Ideas for a custom trip (they lead to the custom-trip form). */
const MOODS = [
  { key: 'honey', img: '/brand/green-dress.webp' },
  { key: 'family', img: '/brand/beach-palms.webp' },
  { key: 'adventure', img: '/brand/jeep.webp' },
  { key: 'relax', img: '/brand/swing.webp' },
] as const

const STEPS: readonly { key: string; icon: IconName }[] = [
  { key: '1', icon: 'layers' },
  { key: '2', icon: 'cal' },
  { key: '3', icon: 'card' },
  { key: '4', icon: 'calcheck' },
]

/**
 * Each package's budget category, relative to the packages on sale
 * (lib/budget-tier.ts). Compared on the group price: a per-person package is
 * counted for two, the size the fixed thresholds also assumed.
 */
function packageTiers(packages: readonly PackageSummary[]): (BudgetTier | null)[] {
  return tiersFromPrices(packages, (pkg) => ({
    minor: pkg.pricingMode === 'per_guest' ? pkg.priceMinor * 2 : pkg.priceMinor,
    currency: pkg.currency,
  }))
}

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

  return {
    title: t('svc_pkg_t'),
    description: t('ph_sub'),
    alternates: alternates(HREF, locale),
    openGraph: {
      images: [DEFAULT_SHARE_IMAGE],
      type: 'website',
      title: t('ph_title'),
      description: t('ph_sub'),
    },
  }
}

type T = Awaited<ReturnType<typeof getTranslations>>

function CollagePhoto({
  photo,
  alt,
  priority,
  sizes,
}: {
  photo: MediaDto | null
  alt: string
  priority: boolean
  sizes: string
}) {
  return (
    <Photo
      src={photo?.url ?? '/brand/polaroids.webp'}
      alt={alt}
      srcSetAvif={photo?.srcSetAvif}
      srcSetWebp={photo?.srcSetWebp}
      sizes={sizes}
      priority={priority}
      style={{ width: '100%', height: '100%' }}
    />
  )
}

function PackageRow({
  pkg,
  collage,
  locale,
  t,
  priority,
}: {
  pkg: PackageSummary
  collage: PackageCollage | undefined
  locale: Locale
  t: T
  priority: boolean
}) {
  const name = pick(pkg.name, locale, pkg.slug)
  const photos = collage?.photos ?? []
  const regions = pkg.regions.map((r) => pick(r.label, locale, r.key)).join(' · ')
  const includes: { icon: IconName; label: string }[] = []
  if ((collage?.activityCount ?? 0) > 0) includes.push({ icon: 'compass', label: t('pkv_i_acts') })
  if (FEATURES.driver && pkg.driverIncluded)
    includes.push({ icon: 'car', label: t('pkv_i_driver') })
  includes.push({ icon: 'doc', label: t('pkv_i_plan') })
  includes.push({ icon: 'users', label: t('pkv_i_group', { n: pkg.maxGuests }) })

  return (
    <Link href={pkg.href} className="pkv-card">
      <div className={`pkv-col c${1 + photos.length}`}>
        <CollagePhoto
          photo={pkg.hero}
          alt={pickAlt(pkg.hero?.alt, locale, name)}
          priority={priority}
          sizes="(min-width: 900px) 30vw, 66vw"
        />
        {photos.map((photo) => (
          <CollagePhoto
            key={photo.url}
            photo={photo}
            alt=""
            priority={false}
            sizes="(min-width: 900px) 15vw, 33vw"
          />
        ))}
        <span className="pkv-days">{t('pkv_days', { n: pkg.days })}</span>
      </div>
      <div className="pkv-bd">
        <h3>{name}</h3>
        {regions && (
          <div className="pkv-area">
            <Icon name="pin" size={14} />
            {regions}
          </div>
        )}
        <ul className="pkv-icons" role="list">
          {includes.map((item) => (
            <li key={item.label}>
              <Icon name={item.icon} size={18} />
              {item.label}
            </li>
          ))}
        </ul>
        <div className="pkv-ft">
          <div>
            <small>{pkg.pricingMode === 'per_guest' ? t('pkv_from_pp') : t('pkv_fixed')}</small>
            <b dir="ltr">
              <Money minor={pkg.priceMinor} currency={pkg.currency} />
            </b>
          </div>
          <span className="btn btn-forest pkv-go">
            {t('pkv_details')}
            <Icon name="arrow" size={16} />
          </span>
        </div>
      </div>
    </Link>
  )
}

export default async function PackagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  setRequestLocale(locale)

  const [t, listed, query, open] = await Promise.all([
    getTranslations({ locale }),
    listPackages(),
    searchParams,
    readOpenSections(),
  ])
  // «قريبًا» in Studio (owner, 18 Dec 2026): the page says they are coming.
  const packages = open.packagesOpen ? listed : []
  const collages = await packageCollages(packages.map((p) => p.id)).catch(
    () => new Map<string, PackageCollage>(),
  )

  // Budget category filter (?budget=economy|mid|luxury); unknown → all.
  const tier = parseBudgetTier(query.budget)
  const packageTierList = packageTiers(packages)
  const tiers = packages.map((pkg, index) => ({ pkg, tier: packageTierList[index] ?? null }))
  const counts = Object.fromEntries(
    BUDGET_TIERS.map((key) => [key, tiers.filter((one) => one.tier === key).length]),
  ) as Record<BudgetTier, number>
  const shown =
    tier === null ? packages : tiers.filter((one) => one.tier === tier).map((one) => one.pkg)

  const why: { key: string; icon: IconName }[] = [
    { key: 'w1', icon: 'compass' },
    { key: 'w2', icon: 'doc' },
    ...(FEATURES.driver ? [{ key: 'w3', icon: 'car' as IconName }] : []),
    { key: 'w4', icon: 'users' },
  ]

  return (
    <main className="pkv">
      <section className="pkv-hero">
        <BrandImg src={HERO} alt="" sizes="100vw" loading="eager" className="pkv-hero-img" />
        <div className="wrap pkv-hero-tx">
          <span className="pkv-kick">
            <Icon name="layers" size={15} />
            {t('pkv_kick')}
          </span>
          <h1>
            {t('pkv_title_a')} <em>{t('pkv_title_b')}</em>
          </h1>
          <p>{t('pkv_sub')}</p>
          {packages.length > 0 && (
            <TierFilter basePath={HREF} active={tier} counts={counts} total={packages.length} />
          )}
        </div>
      </section>

      <section className="wrap pkv-sec">
        <div className="pkv-sh">
          <small>{t('pkv_before')}</small>
          <h2>{t('pkv_vs_t')}</h2>
        </div>
        <div className="pkv-vs">
          <div>
            <BrandImg src="/brand/flatlay.webp" alt="" sizes="(min-width: 900px) 40vw, 50vw" />
            <div className="pkv-vs-bd">
              <b>{t('pkv_plan_t')}</b>
              <p>{t('pkv_plan_b')}</p>
            </div>
          </div>
          <div className="hl">
            <BrandImg src={HERO} alt="" sizes="(min-width: 900px) 40vw, 50vw" />
            <div className="pkv-vs-bd">
              <b>{t('pkv_pkg_t')}</b>
              <p>{t('pkv_pkg_b')}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap pkv-sec" id="list">
        <div className="pkv-sh">
          <small>{t('pkv_list_kick')}</small>
          <h2>{t('pkv_list_t')}</h2>
        </div>
        {packages.length === 0 ? (
          <SectionEmpty kind="packages" />
        ) : shown.length === 0 ? (
          <p className="muted center">{t('ah_none')}</p>
        ) : (
          <div className="pkv-list">
            {shown.map((pkg, index) => (
              <PackageRow
                key={pkg.id}
                pkg={pkg}
                collage={collages.get(pkg.id)}
                locale={locale}
                t={t}
                priority={index < PRIORITY_CARDS}
              />
            ))}
          </div>
        )}
      </section>

      <section className="wrap pkv-sec">
        <div className="pkv-sh">
          <small>{t('pkv_why_kick')}</small>
          <h2>{t('pkv_why_t')}</h2>
        </div>
        <ul className="pkv-why" role="list">
          {why.map((item) => (
            <li key={item.key}>
              <span className="pkv-ic">
                <Icon name={item.icon} size={20} />
              </span>
              <span>
                <b>{t(`pkv_${item.key}_t`)}</b>
                {t(`pkv_${item.key}_b`)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap pkv-sec">
        <div className="pkv-sh">
          <small>{t('pkv_mood_kick')}</small>
          <h2>{t('pkv_mood_t')}</h2>
        </div>
        <div className="pkv-moods">
          {MOODS.map((mood) => (
            <Link key={mood.key} href={CUSTOM_HREF} className="pkv-mood">
              <BrandImg src={mood.img} alt="" sizes="(min-width: 900px) 40vw, 46vw" />
              <div>
                <b>{t(`pkv_m_${mood.key}_t`)}</b>
                <span>{t(`pkv_m_${mood.key}_b`)}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="pkv-steps-sec">
        <div className="wrap">
          <div className="pkv-sh">
            <small>{t('pkv_steps_kick')}</small>
            <h2>{t('pkv_steps_t')}</h2>
          </div>
          <ol className="pkv-steps">
            {STEPS.map((step) => (
              <li key={step.key}>
                <span className="pkv-si">
                  <Icon name={step.icon} size={26} />
                  <em>{step.key}</em>
                </span>
                <span>
                  <b>{t(`pkv_s${step.key}_t`)}</b>
                  {t(`pkv_s${step.key}_b`)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="wrap pkv-sec pkv-last">
        <Link href={CUSTOM_HREF} className="pkv-wide">
          <BrandImg src="/brand/polaroids.webp" alt="" sizes="(min-width: 900px) 70vw, 100vw" />
          <div>
            <b>{t('pkv_cust_t')}</b>
            <p>{t('pkv_cust_b')}</p>
            <span className="btn btn-primary">
              {t('pkv_cust_go')}
              <Icon name="arrow" size={16} />
            </span>
          </div>
        </Link>
      </section>
    </main>
  )
}
