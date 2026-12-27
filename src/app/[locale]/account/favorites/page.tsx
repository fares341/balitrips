/**
 * Saved places.
 *
 * The handoff rendered `ACCT_FAVS` — four places hard-coded at the top of
 * account.jsx — for every visitor, and ignored the `favs` store the map's own
 * heart button was writing to. Every card here comes from the `favorites`
 * table, scoped to the signed-in user.
 */

import type { Metadata } from 'next'
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server'

import { Button, LinkButton } from '@/components/shared'
import { Icon, Photo } from '@/components/ui'
import { Link } from '@/i18n/routing'
import { requireActiveUser } from '@/lib/security/require'
import { enabledSocialProviders } from '@/lib/auth/server'
import { getUser } from '@/lib/auth/session'
import { pick, pickOptional } from '@/lib/content/localize'

import { toLocale } from '../../_seo-hreflang'
import { accountMetadata } from '../_lib/meta'
import { listFavorites, type FavoriteView } from '../_lib/queries'
import { createTripFromFavoritesAction } from '../actions'
import { FavoriteControls } from './favorite-controls'
import { SignedOutPane } from '../signed-out-pane'

const MAP_HREF = '/map'

type PageParams = Promise<{ locale: string }>
type Search = Promise<{ tab?: string | string[] }>

/** The tabs (owner, 26 Dec 2026): everything, activities, map places, plans. */
const TABS = ['all', 'activity', 'place', 'plan'] as const
type Tab = (typeof TABS)[number]
const tabOf = (kind: FavoriteView['kind']): Exclude<Tab, 'all'> =>
  kind === 'activity' ? 'activity' : kind === 'place' ? 'place' : 'plan'
const TAB_LABEL = {
  all: 'acct_fav_tab_all',
  activity: 'acct_fav_tab_act',
  place: 'acct_fav_tab_place',
  plan: 'acct_fav_tab_plan',
} as const
const KIND_TAG = {
  activity: 'acct_fav_kind_act',
  place: 'acct_fav_kind_place',
  itinerary: 'acct_fav_kind_plan',
  package: 'acct_fav_kind_pkg',
} as const
const MAP_FAV_HREF = '/map?fav=1'

export async function generateMetadata({ params }: { params: PageParams }): Promise<Metadata> {
  const { locale: raw } = await params
  return accountMetadata(toLocale(raw), 'acct_nav_fav')
}

export default async function AccountFavoritesPage({
  params,
  searchParams,
}: {
  params: PageParams
  searchParams: Search
}) {
  const { locale: raw } = await params
  const rawTab = (await searchParams).tab
  const asked = Array.isArray(rawTab) ? rawTab[0] : rawTab
  const tab: Tab = (TABS as readonly string[]).includes(asked ?? '') ? (asked as Tab) : 'all'
  const locale = toLocale(raw)
  setRequestLocale(locale)

  const t = await getTranslations({ locale })
  const format = await getFormatter({ locale })
  // H18: signed out, the page keeps its own title ("Favourites") and shows
  // the sign-in pane in place, returning here afterwards.
  if ((await getUser()) === null) {
    return (
      <SignedOutPane
        providers={enabledSocialProviders()}
        next="/account/favorites"
        autoOpen={false}
        reason="favorites"
      />
    )
  }
  const user = await requireActiveUser('account:favorites')

  const items = await listFavorites(user.id)
  const addable = items.filter((item) => item.available)
  const byTab = (one: Exclude<Tab, 'all'>) => items.filter((item) => tabOf(item.kind) === one)
  const count: Record<Tab, number> = {
    all: items.length,
    activity: byTab('activity').length,
    place: byTab('place').length,
    plan: byTab('plan').length,
  }

  const card = (item: FavoriteView) => {
    /*
     * A null title means the row is gone, unpublished, or a map place this
     * user is no longer entitled to see. All three render the same honest
     * placeholder and offer Remove only — the alternative is a card the
     * traveller can neither open nor get rid of.
     */
    const title = item.title === null ? t('acct_fav_gone') : pick(item.title, locale)
    const subtitle = item.subtitle === null ? null : pickOptional(item.subtitle, locale)
    const alt = item.imageAlt === null ? '' : pick(item.imageAlt, locale)
    return (
      <article key={`${item.kind}:${item.refId}`} className="card bt-fav-card">
        <div className="bt-fav-ph">
          <Photo src={item.imageUrl} alt={alt} style={{ height: '100%' }} />
          <span className={item.kind === 'place' ? 'bt-fav-tag is-map' : 'bt-fav-tag'}>
            {item.kind === 'place' && <Icon name="pin" size={11} color="#fff" />}
            {t(KIND_TAG[item.kind])}
          </span>
          {item.rating !== null && (
            <span className="bt-fav-rate">
              ★ {format.number(item.rating, { maximumFractionDigits: 1 })}
            </span>
          )}
        </div>
        <div className="bt-fav-body">
          <div className="bt-fav-title">
            {item.href === null ? (
              title
            ) : (
              <Link href={item.href} style={{ color: 'inherit' }}>
                {title}
              </Link>
            )}
          </div>
          {subtitle !== null && <div className="muted bt-fav-sub">{subtitle}</div>}
          <FavoriteControls kind={item.kind} refId={item.refId} available={item.available} />
        </div>
      </article>
    )
  }

  const group = (one: Exclude<Tab, 'all'>) => {
    const list = byTab(one)
    if (list.length === 0) return null
    return (
      <div className="bt-fav-group" key={one}>
        <div className="bt-fav-ghead">
          <h2>
            {t(TAB_LABEL[one])} <span className="muted">· {format.number(list.length)}</span>
          </h2>
          {one === 'place' ? (
            <Link href={MAP_FAV_HREF} className="bt-fav-more is-map">
              <Icon name="map" size={14} /> {t('acct_fav_on_map')}
            </Link>
          ) : (
            <Link href={`/account/favorites?tab=${one}`} className="bt-fav-more">
              {t('acct_fav_see_all')}
            </Link>
          )}
        </div>
        <div className="bt-fav-row">{list.map(card)}</div>
      </div>
    )
  }

  const mapCta =
    count.place > 0 ? (
      <Link href={MAP_FAV_HREF} className="bt-fav-mapcta">
        <Icon name="map" size={22} color="var(--ivory)" />
        <span>
          <b>{t('acct_fav_map_t')}</b>
          <small>{t('acct_fav_map_b', { n: count.place })}</small>
        </span>
        <span className="bt-fav-go" aria-hidden="true">
          <Icon name="chevronr" size={16} />
        </span>
      </Link>
    ) : null

  return (
    <section aria-labelledby="bt-acct-fav-h">
      <div className="bt-acct-sechead">
        <h1 id="bt-acct-fav-h">
          <Icon name="heart" size={20} color="#e0475b" /> {t('acct_fav_mine')}{' '}
          {items.length > 0 && (
            <span className="muted" style={{ fontSize: 14, fontWeight: 600 }}>
              · {format.number(items.length)}
            </span>
          )}
        </h1>

        {addable.length > 0 && (
          <form action={createTripFromFavoritesAction}>
            {/* The action redirects to the cart and needs the locale to build
                the `as-needed` path; a Server Component cannot pass it any
                other way without a client boundary. */}
            <input type="hidden" name="locale" value={locale} />
            <Button type="submit" variant="forest" size="sm">
              <Icon name="route" size={16} color="var(--ivory)" />
              {t('acct_fav_create')}
            </Button>
          </form>
        )}
      </div>

      {items.length === 0 ? (
        <div className="bt-acct-empty">
          <Icon name="heart" size={32} color="var(--muted)" />
          <p style={{ margin: 0, maxWidth: '38ch' }}>{t('acct_fav_empty')}</p>
          <LinkButton href={MAP_HREF} variant="orange" size="sm">
            {t('navr_map')}
          </LinkButton>
        </div>
      ) : (
        <>
          <p className="muted bt-fav-lede">{t('acct_fav_lede')}</p>
          <nav className="bt-fav-tabs" aria-label={t('acct_fav_mine')}>
            {TABS.map((one) => (
              <Link
                key={one}
                href={one === 'all' ? '/account/favorites' : `/account/favorites?tab=${one}`}
                className={one === tab ? 'bt-fav-tab is-on' : 'bt-fav-tab'}
                aria-current={one === tab ? 'page' : undefined}
              >
                {t(TAB_LABEL[one])}
                <span>{format.number(count[one])}</span>
              </Link>
            ))}
          </nav>
          {tab === 'all' ? (
            <>
              {group('activity')}
              {group('place')}
              {group('plan')}
              {mapCta}
            </>
          ) : count[tab] === 0 ? (
            <div className="bt-acct-empty">
              <Icon name="heart" size={28} color="var(--muted)" />
              <p style={{ margin: 0 }}>{t('acct_fav_tab_empty')}</p>
            </div>
          ) : (
            <>
              {tab === 'place' && mapCta}
              <div className="bt-acct-cards bt-fav-grid">{byTab(tab).map(card)}</div>
            </>
          )}
        </>
      )}
    </section>
  )
}
