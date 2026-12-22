'use client'

/**
 * The activities toolbar + results (prototype activities.html `F`, `list()`,
 * `render()`): search and one «فلترة» button (owner, Dec 2026) that opens a
 * sheet with the category chips, sort, area and budget; active-filter chips,
 * the skeleton between filter changes and the empty state.
 *
 * State changes come only from event handlers (no effects), and each one
 * mirrors the filters into the URL with `history.replaceState`, so the view
 * is shareable without a navigation per keystroke.
 */

import { useMemo, useRef, useState } from 'react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'

import { Button, EmptyState, LinkButton } from '@/components/bt'
import { CardSkeleton } from '@/components/bt/states'
import { ActivityCard } from '@/components/cards/activity-card'
import { BrandIcon, Icon } from '@/components/ui'
import type { Locale } from '@/i18n/config'
import {
  BUDGET_TIER_LABEL,
  BUDGET_TIERS,
  isBudgetTier,
  tierForPrice,
  type BudgetTier,
} from '@/lib/budget-tier'
import { pick, searchableText } from '@/lib/content/localize'
import type { ActivitySummary } from '@/lib/content/types'
import { foldSearch, matchesQuery } from '@/lib/search/activity-match'

import { ACTIVITY_SORTS, type ExplorerSort } from './explorer-contract'

export type ExplorerFilters = {
  cat: string
  region: string
  /** Budget category, derived from each activity's real price. Null = any. */
  budget: BudgetTier | null
  sort: ExplorerSort
  q: string
  view: 'grid' | 'list'
}

const SORT_LABEL: Record<ExplorerSort, string> = {
  rating: 'act_sort_rating',
  'price-asc': 'act_sort_price_asc',
  'price-desc': 'act_sort_price_desc',
  region: 'act_sort_region',
}

/** Handoff motion spec: filters → skeleton → results, 260ms. */
const SKELETON_MS = 260

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

export function ActivitiesExplorer({
  activities,
  categories,
  regions,
  initial,
}: {
  activities: ActivitySummary[]
  categories: { key: string; label: string }[]
  regions: { key: string; label: string }[]
  initial: ExplorerFilters
}) {
  const t = useTranslations()
  const locale = useLocale() as Locale
  const format = useFormatter()

  const [filters, setFilters] = useState<ExplorerFilters>(initial)
  const [pending, setPending] = useState(false)
  const sheet = useRef<HTMLDialogElement>(null)
  const [draftQ, setDraftQ] = useState(initial.q)
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Each activity's budget category, from its real "from" price.
  const tierOf = useMemo(() => {
    const out = new Map<string, BudgetTier | null>()
    for (const a of activities) out.set(a.id, tierForPrice(a.priceMinor, a.currency, 'activity'))
    return out
  }, [activities])

  function apply(patch: Partial<ExplorerFilters>, skeleton = true) {
    const next = { ...filters, ...patch }
    setFilters(next)

    const params = new URLSearchParams()
    if (next.cat !== 'all') params.set('cat', next.cat)
    if (next.region !== 'all') params.set('region', next.region)
    if (next.budget !== null) params.set('budget', next.budget)
    if (next.sort !== 'rating') params.set('sort', next.sort)
    if (next.q !== '') params.set('q', next.q)
    if (next.view === 'list') params.set('view', 'list')
    const search = params.toString()
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}`,
    )

    if (!skeleton || reducedMotion()) return
    setPending(true)
    if (pendingTimer.current) clearTimeout(pendingTimer.current)
    pendingTimer.current = setTimeout(() => setPending(false), SKELETON_MS)
  }

  function resetAll() {
    setDraftQ('')
    apply({ cat: 'all', region: 'all', budget: null, q: '' })
  }

  /**
   * The category chips. Two categories that read the same in this language
   * («Restaurants» twice) are one chip covering both, and a chip counts each
   * activity once however many of its categories it carries.
   */
  const chips = useMemo(() => {
    const byLabel = new Map<string, { key: string; label: string; keys: string[] }>()
    for (const category of categories) {
      const label = category.label.trim()
      if (label === '') continue
      const id = foldSearch(label)
      const chip = byLabel.get(id)
      if (chip) chip.keys.push(category.key)
      else byLabel.set(id, { key: category.key, label, keys: [category.key] })
    }
    return [...byLabel.values()]
      .map((chip) => ({
        ...chip,
        count: activities.filter((a) => a.categories.some((c) => chip.keys.includes(c.key))).length,
      }))
      .filter((chip) => chip.count > 0)
  }, [activities, categories])
  /** Keys the selected chip stands for (a link may name any of them). */
  const catKeys = useMemo(
    () => chips.find((chip) => chip.keys.includes(filters.cat))?.keys ?? [filters.cat],
    [chips, filters.cat],
  )

  const results = useMemo(() => {
    const q = filters.q.trim()
    const list = activities.filter(
      (a) =>
        (filters.cat === 'all' || a.categories.some((c) => catKeys.includes(c.key))) &&
        (filters.region === 'all' || a.region?.key === filters.region) &&
        (filters.budget === null || tierOf.get(a.id) === filters.budget) &&
        (q === '' ||
          matchesQuery(
            foldSearch(
              [
                searchableText(a.name, locale),
                searchableText(a.shortDescription ?? null, locale),
                searchableText(a.blurb ?? null, locale),
                searchableText(a.area, locale),
                searchableText(a.region?.label ?? null, locale),
                ...a.categories.map((c) => searchableText(c.label, locale)),
              ].join(' '),
            ),
            q,
          )),
    )
    const unpriced = (a: ActivitySummary) => Number(a.priceMinor <= 0)
    const regionName = (a: ActivitySummary) => (a.region ? pick(a.region.label, locale) : '')
    const by: Record<ExplorerSort, (a: ActivitySummary, b: ActivitySummary) => number> = {
      // «Recommended»: the most-requested first, then real ratings; everything
      // else keeps the owner's order (the list arrives in it, and the sort is
      // stable) instead of falling back to the alphabet.
      rating: (a, b) =>
        Number(b.mostPopular === true) - Number(a.mostPopular === true) ||
        (b.rating ?? -1) - (a.rating ?? -1) ||
        b.reviewCount - a.reviewCount,
      // An activity with no price yet (nothing on sale) never leads a price sort.
      'price-asc': (a, b) => unpriced(a) - unpriced(b) || a.priceMinor - b.priceMinor,
      'price-desc': (a, b) => unpriced(a) - unpriced(b) || b.priceMinor - a.priceMinor,
      region: (a, b) => regionName(a).localeCompare(regionName(b), locale),
    }
    return [...list].sort(by[filters.sort])
  }, [activities, filters, tierOf, locale, catKeys])

  /** Filters set in the sheet (the search box shows its own). */
  const activeCount =
    Number(filters.cat !== 'all') +
    Number(filters.region !== 'all') +
    Number(filters.budget !== null) +
    Number(filters.sort !== 'rating')

  const regionLabel = regions.find((r) => r.key === filters.region)?.label
  const active: { key: 'region' | 'budget' | 'q'; label: string }[] = []
  if (filters.region !== 'all' && regionLabel) active.push({ key: 'region', label: regionLabel })
  if (filters.budget !== null)
    active.push({ key: 'budget', label: t(BUDGET_TIER_LABEL[filters.budget]) })
  if (filters.q !== '') active.push({ key: 'q', label: `“${filters.q}”` })

  return (
    <>
      <div className="act-toolbar">
        <div className="wrap">
          <div className="tb-row">
            <label className="msearch">
              <BrandIcon name="search" size={18} />
              <span className="sr-only">{t('act_search_label')}</span>
              <input
                type="search"
                value={draftQ}
                placeholder={t('act_search_ph')}
                onChange={(event) => {
                  const value = event.target.value
                  setDraftQ(value)
                  if (typingTimer.current) clearTimeout(typingTimer.current)
                  typingTimer.current = setTimeout(() => apply({ q: value.trim() }), 220)
                }}
              />
            </label>
            <button
              type="button"
              className="tb-filter"
              aria-haspopup="dialog"
              aria-controls="act-filters"
              onClick={() => sheet.current?.showModal()}
            >
              <BrandIcon name="filter" size={18} />
              {t('act_filter_btn')}
              {activeCount > 0 ? (
                <span className="tb-filter-n" dir="ltr">
                  {format.number(activeCount)}
                </span>
              ) : null}
            </button>
          </div>
        </div>
      </div>

      {/* Owner, Dec 2026: the filters live in one sheet behind «فلترة». */}
      <dialog
        ref={sheet}
        id="act-filters"
        className="act-sheet"
        aria-label={t('act_filter_btn')}
        onClick={(event) => {
          // A tap on the backdrop (the dialog box itself) closes it.
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
      >
        <div className="act-sheet-in">
          <div className="act-sheet-h">
            <b>{t('act_filter_btn')}</b>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('act_filter_close')}
              onClick={() => sheet.current?.close()}
            >
              <Icon name="cross" size={18} />
            </button>
          </div>

          <span className="act-sheet-l">{t('act_cats_label')}</span>
          <div className="chips" role="group" aria-label={t('act_cats_label')}>
            {/* Empty categories, and any with no label in this language, stay out. */}
            {[
              { key: 'all', label: t('act_cat_all'), keys: ['all'], count: activities.length },
              ...chips,
            ].map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="chip"
                aria-pressed={chip.keys.includes(filters.cat)}
                onClick={() => apply({ cat: chip.key })}
              >
                {chip.label}{' '}
                <span className="ct" dir="ltr">
                  {format.number(chip.count)}
                </span>
              </button>
            ))}
          </div>

          <div className="act-more" id="act-more">
            <div className="field">
              <label htmlFor="act-f-sort">{t('act_sort_label')}</label>
              <select
                id="act-f-sort"
                className="select"
                value={filters.sort}
                onChange={(event) => apply({ sort: event.target.value as ExplorerSort })}
              >
                {ACTIVITY_SORTS.map((sort) => (
                  <option key={sort} value={sort}>
                    {t(SORT_LABEL[sort])}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="act-f-region">{t('act_f_region')}</label>
              <select
                id="act-f-region"
                className="select"
                value={filters.region}
                onChange={(event) => apply({ region: event.target.value })}
              >
                <option value="all">{t('act_f_region_all')}</option>
                {regions.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="act-f-budget">{t('ct_budget')}</label>
              <select
                id="act-f-budget"
                className="select"
                value={filters.budget ?? 'all'}
                onChange={(event) => {
                  const value = event.target.value
                  apply({ budget: isBudgetTier(value) ? value : null })
                }}
              >
                <option value="all">{t('bud_all')}</option>
                {BUDGET_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {t(BUDGET_TIER_LABEL[tier])}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="act-sheet-f">
            <Button variant="ghost" onClick={resetAll}>
              {t('act_clear_all')}
            </Button>
            <Button variant="forest" onClick={() => sheet.current?.close()}>
              {t('act_filter_show', { n: results.length })}
            </Button>
          </div>
        </div>
      </dialog>

      <section className="sec-tight">
        <div className="wrap stack" style={{ gap: 16 }}>
          <p className="sr-only" aria-live="polite">
            {/* Bookable only (QA, 21 Dec 2026: «30 available» counted two
                listed as unavailable). */}
            {t.rich('act_count', {
              n: results.filter((a) => a.unavailable !== true).length,
              b: (chunks) => (
                <b className="num" style={{ color: 'var(--forest)' }}>
                  {chunks}
                </b>
              ),
            })}
          </p>
          {active.length > 0 && (
            <div className="active-f">
              {active.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-label={`${t('act_remove')} ${chip.label}`}
                  onClick={() => {
                    if (chip.key === 'q') setDraftQ('')
                    apply(
                      chip.key === 'region'
                        ? { region: 'all' }
                        : chip.key === 'budget'
                          ? { budget: null }
                          : { q: '' },
                    )
                  }}
                >
                  <span dir="auto">{chip.label}</span> <Icon name="cross" size={14} stroke={2.2} />
                </button>
              ))}
            </div>
          )}

          <div
            className={filters.view === 'list' ? 'grid g3 act-grid list-view' : 'grid g3 act-grid'}
            aria-busy={pending || undefined}
          >
            {pending ? (
              [0, 1, 2].map((n) => (
                <CardSkeleton key={n} label={n === 0 ? t('bt_loading') : undefined} />
              ))
            ) : results.length === 0 ? (
              <EmptyState
                as="h3"
                icon="search"
                title={filters.q !== '' ? t('act_empty_q_t', { q: filters.q }) : t('act_empty_t')}
                text={filters.q !== '' ? t('act_empty_q_b') : t('act_empty_b')}
                style={{ gridColumn: '1 / -1' }}
                action={
                  <div className="row" style={{ justifyContent: 'center' }}>
                    <Button variant="forest" onClick={resetAll}>
                      {t('act_clear_all')}
                    </Button>
                    <LinkButton href="/custom" variant="ghost">
                      {t('act_request_custom')}
                    </LinkButton>
                  </div>
                }
              />
            ) : (
              results.map((activity, index) => (
                <ActivityCard key={activity.id} activity={activity} priority={index < 3} compact />
              ))
            )}
          </div>
        </div>
      </section>
    </>
  )
}
