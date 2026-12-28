'use client'

/**
 * The public map, v3 (owner, Nov 2026 — reference: a GetYourGuide-style map
 * screen). Map first, on every screen size:
 *
 *   header  — back · «Bali interactive map» (+ area / count) · list toggle
 *   chips   — Categories · Traveler type · Duration · Area (dropdown sheets)
 *   map     — clustered pins drawn by MapLibre itself (GeoJSON source)
 *   cards   — a snap carousel synced both ways with the selected pin
 *
 * Phone, one surface at a time (owner, Nov 2026): browsing shows the cards
 * only; a pin tap or a swipe selects a card (the pin grows, the map moves
 * only if that pin is hidden); a tap on the selected card opens the place
 * sheet at half, a pull takes it to full, ✕ / a pull down / Back bring the
 * cards back. The cards run from the chosen pin to its nearest neighbours
 * (`sweepOrder`), re-anchored on every tap, pan and filter.
 *
 * Filters change the data, never the map: the MapLibre instance is created
 * once and its source is swapped with `setData`, keeping the old pins until
 * the new ones arrive. Pan / zoom never re-render React.
 *
 * This component receives counts and the category look only. Places arrive
 * from `/api/map/places` per filter, already redacted on the server.
 */

import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type WheelEvent,
} from 'react'
import { useTranslations } from 'next-intl'

import { Icon, SafeImg, type IconName } from '@/components/ui'
import { Money } from '@/components/currency/currency-context'
import { Link, useRouter } from '@/i18n/routing'
import {
  ALL_AREA,
  boundsOf,
  categoryCounts,
  defaultCategories,
  settleSelection,
  lockedCounts,
  mapQuery,
  MAX_CATEGORIES,
  parseFactFilter,
  parseSelection,
  toFeatureCollection,
  toggleCategory,
  windowRange,
  type CountRow,
  type DurationBucket,
  type FactFilter,
  type ResultPlace,
  type Selection,
  type TravelerType,
} from '@/lib/map/explore'

import type { AreaLabelPoint } from '@/lib/map/area-labels'
import { routeLine, sweepOrder } from '@/lib/map/carousel-order'
import { formatDistance, haversineMeters, isOnBali, type LatLon } from '@/lib/map/distance'
import { PIN_KINDS, PIN_LOOK, pinImageId, pinKindFor } from '@/lib/map/pins'
import {
  CLUSTER_MAX_ZOOM,
  CLUSTER_MIN_POINTS,
  CLUSTER_RADIUS,
  FIT_MS,
  PIN_SIZE_BY_ZOOM,
  PIN_ON_COLOR,
  PIN_W,
  PIN_W_ON,
  SYMBOL_FADE_MS,
} from '@/lib/map/map-feel'
import {
  areaOfKey,
  moveDuration,
  planGlide,
  planPinMove,
  planFilterView,
  PIN_HEAD_PX,
  sheetCover,
  SIDE_PX,
  type Insets,
} from '@/lib/map/camera'
import { SHEET_CLOSED, sheetReducer, type SheetStop } from '@/lib/map/sheet-state'
import {
  filterBySection,
  parseSection,
  sectionParentFor,
  sectionsWithPlaces,
  withSection,
  type SectionItem,
} from '@/lib/map/sections'

import { useEscLayer } from './esc-layers'
import { whenRouterListens, writeUrl } from './map-url'
import { CategoryGlyph } from './category-glyph'
import { MapWatermark, protectionHandlers } from './map-protect'
import {
  attributionsFor,
  MAP_FONT_BOLD,
  OPENING_VIEW,
  REAL_MAX_ZOOM,
  type MapSettings,
} from './map-style'
import { loadMapLibre, type MapLike } from './maplibre-loader'
import { FavoriteHeart } from './place-actions'
import { drawCirclePin, drawHeartBadge, drawPin, PinGlyph } from './pin-glyph'
import { useFavorites } from '@/components/bt/favorites-store'
import { useToast } from '@/components/bt'
import { LANDMARKS, landmarkImageId, landmarkPoints, type LandmarkPoint } from '@/lib/map/landmarks'
import { PlaceSheet, type NearbyItem } from './place-sheet'
import { createRealMap } from './real-map'

export interface AreaItem {
  key: string
  label: string
  parentKey: string | null
  count: number
  top: string[]
  /** Centre for «distance from the area» (DB centre, or its sub-areas'). */
  center: LatLon | null
}

export interface CategoryItem {
  key: string
  label: string
  tier: 'free' | 'vip'
  /** VIP and this viewer has no map access. */
  locked: boolean
  color: string
  icon: IconName
}

export interface PlanItem {
  id: string
  name: string
  price: string
  /** For the live «≈» display-currency price. */
  priceMinor: number
  currency: string
  durationDays: number | null
  href: string
}

interface Props {
  locale: string
  areas: AreaItem[]
  counts: CountRow[]
  categories: CategoryItem[]
  initial: Selection
  /** Restaurant sections (child categories), labelled for this locale. */
  sections: SectionItem[]
  /** `?sec=` from the link (already checked against `sections`). */
  initialSection: string | null
  initialFacts: { travelers: TravelerType[]; durations: DurationBucket[] }
  travelerOptions: TravelerType[]
  durationOptions: DurationBucket[]
  initialPlace: string | null
  plans: PlanItem[]
  unlocked: boolean
  viewerLabel: string | null
  settings: MapSettings
  /** Curated area names drawn on the map (OSM place labels are hidden). */
  areaLabels: AreaLabelPoint[]
}

type SheetKind = 'cats' | 'traveler' | 'dur' | 'area'

interface Results {
  key: string
  places: ResultPlace[]
  lockedCount: number
}

const NO_PLACES: ResultPlace[] = []

/** How long the results may take before the error and its retry show. */
const RESULTS_TIMEOUT_MS = 20_000

/** Brand forest-deep: the selected pin and clusters (navy clashed with the palette). */
const PIN_ON = '#1b3f22'
/** Clusters (if ever turned back on): Apple-Maps slate. */
const PIN_REST = '#5f7480'
/** Desktop side panel width (px), mirrored in bt-map.css. */
const PANEL_W = 400
const GEO_KEY = 'mx-geo'

/** Where the map stands (kept in the history entry of an open place). */
interface MapView {
  center: [number, number]
  zoom: number
}

function readView(entry: object | null): MapView | null {
  const view = (entry as { mxView?: Partial<MapView> | null } | null)?.mxView
  const [lng, lat] = view?.center ?? []
  return typeof lng === 'number' && typeof lat === 'number' && typeof view?.zoom === 'number'
    ? { center: [lng, lat], zoom: view.zoom }
    : null
}

/** `away`: the visitor is not in Bali; `lost`: no position (timeout, no signal). */
type GeoState = 'off' | 'asking' | 'on' | 'denied' | 'away' | 'lost'

function readGeo(): string | null {
  try {
    return window.sessionStorage.getItem(GEO_KEY)
  } catch {
    return null
  }
}
function writeGeo(value: 'granted' | 'denied') {
  try {
    window.sessionStorage.setItem(GEO_KEY, value)
  } catch {
    // private mode: the choice just isn't remembered
  }
}

/** The visitor asked for less motion (the map then jumps instead of easing). */
function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** A filter row wider than its box scrolls with a plain mouse wheel too. */
function wheelSideways(event: WheelEvent<HTMLDivElement>) {
  const el = event.currentTarget
  if (el.scrollWidth <= el.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
  const rtl = getComputedStyle(el).direction === 'rtl'
  el.scrollLeft += event.deltaY * (rtl ? -1 : 1)
}

function useDesktop(): boolean {
  const [desktop, setDesktop] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const update = () => setDesktop(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return desktop
}

export function MapExplorer(props: Props) {
  const t = useTranslations()
  const router = useRouter()
  const { areas, categories, counts, sections } = props

  const areaKeys = useMemo(() => new Set(areas.map((one) => one.key)), [areas])
  const catKeys = useMemo(() => new Set(categories.map((one) => one.key)), [categories])
  /** What «clear» goes back to: the activities (owner, 30 Nov 2026). */
  const openingCats = useMemo(() => defaultCategories(categories), [categories])
  const catByKey = useMemo(() => new Map(categories.map((one) => [one.key, one])), [categories])
  const areaByKey = useMemo(() => new Map(areas.map((one) => [one.key, one])), [areas])

  const [applied, setApplied] = useState<Selection>(props.initial)
  const [section, setSection] = useState<string | null>(props.initialSection)
  const sectionRef = useRef(props.initialSection)
  const sectionKeys = useMemo(() => new Set(sections.map((one) => one.key)), [sections])
  const [facts, setFacts] = useState<FactFilter>(props.initialFacts)
  /** The view under the sheet that is being reopened. */
  const resumeView = useRef<MapView | null>(null)
  /**
   * The Categories sheet with nothing ticked: a step on the way to another
   * type, not a search. The results stay until a type is ticked (closing the
   * sheet keeps the last ones); «no type» never means «every type at once».
   */
  const [noneTicked, setNoneTicked] = useState(false)
  const [sheet, setSheet] = useState<SheetKind | null>(null)
  /** The paywall sheet: one locked category, or `all` (the «N VIP places» chip). */
  const [paywall, setPaywall] = useState<CategoryItem | 'all' | null>(null)
  const [view, setView] = useState<'map' | 'list'>('map')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [userPos, setUserPos] = useState<LatLon | null>(null)
  const [geo, setGeo] = useState<GeoState>('off')
  const [sheetState, dispatchSheet] = useReducer(sheetReducer, SHEET_CLOSED)
  const sheetOpen = sheetState.stop !== 'closed'
  const sheetOpenRef = useRef(sheetOpen)
  useLayoutEffect(() => {
    sheetOpenRef.current = sheetOpen
  })
  const desktop = useDesktop()
  const desktopRef = useRef(desktop)
  useLayoutEffect(() => {
    desktopRef.current = desktop
  })

  // ---- URL ------------------------------------------------------------------

  /** The types this viewer can open (a locked one never applies). */
  const usable = useMemo(
    () => categories.filter((one) => !one.locked).map((one) => one.key),
    [categories],
  )
  /** What a selection really shows (the server applies the same rule). */
  const settle = useCallback(
    (next: Selection) => settleSelection(next, counts, usable, openingCats),
    [counts, usable, openingCats],
  )

  /** The address of the first load is still to be completed (see below). */
  const arrivalDue = useRef(false)

  /**
   * «My favourites» (owner, 26 Dec 2026): only the places the visitor saved
   * with the heart, from every type and area. `?fav=1` in the address. Any
   * other filter leaves it.
   */
  const [favOnly, setFavOnly] = useState(false)
  const favorites = useFavorites()
  const { toast } = useToast()
  const favIds = useMemo(() => {
    const ids = new Set<string>()
    for (const key of favorites.keys) if (key.startsWith('place:')) ids.add(key.slice(6))
    return ids
  }, [favorites.keys])

  /** Filters replace the URL (the back button leaves the map, like the reference). */
  const apply = useCallback(
    (wantedSelection: Selection, nextFacts: FactFilter, nextSection?: string | null) => {
      const next = settle(wantedSelection)
      setFavOnly(false)
      setNoneTicked(false)
      // A section survives only while its parent is the one chosen category.
      const parent = sectionParentFor(next.categories, sections)
      const wanted = nextSection === undefined ? sectionRef.current : nextSection
      const sec =
        wanted !== null && sections.some((one) => one.key === wanted && one.parentKey === parent)
          ? wanted
          : null
      sectionRef.current = sec
      setSection(sec)
      setApplied(next)
      setFacts(nextFacts)
      const url = `${window.location.pathname}${withSection(mapQuery(next, nextFacts), sec)}`
      arrivalDue.current = false
      writeUrl(url)
    },
    [sections, settle],
  )

  /**
   * The address bar is the truth. On the first load it is completed with the
   * filters the server chose (the opening activities were never written there,
   * so closing a place — which goes Back — read «no type» and showed every
   * place). Coming back from another page, the router restores the first
   * load's props: the filters chosen since are in the address only.
   */
  const wantedSlug = useRef(props.initialPlace)
  /** Back from a place's own page (or a reload): the sheet that was open. */
  const resume = useRef<{ id: string } | null>(null)
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const place = params.get('place')
    if (place === null) wantedSlug.current = null
    const fromUrl = parseSelection(
      { area: params.get('area'), region: params.get('region'), cat: params.get('cat') },
      areaKeys,
      catKeys,
    )
    const deep = wantedSlug.current !== null
    const entry = window.history.state as { mxSheet?: boolean; mxPlace?: unknown } | null
    if (!deep && entry?.mxSheet && typeof entry.mxPlace === 'string') {
      resume.current = { id: entry.mxPlace }
      resumeView.current = readView(entry)
    }
    const next = settle(deep ? props.initial : fromUrl)
    // A link to types this visitor has not opened yet: the map stays on what
    // they can see, and says how to open the one they came for. The address is
    // completed below, so this shows once, not on every way back.
    const wantedType = fromUrl.categories[0]
    if (
      !deep &&
      wantedType !== undefined &&
      fromUrl.categories.every((key) => catByKey.get(key)?.locked)
    ) {
      setPaywall(catByKey.get(wantedType) ?? null)
    }
    const nextFacts = deep
      ? props.initialFacts
      : parseFactFilter({ traveler: params.get('traveler'), dur: params.get('dur') })
    const parent = sectionParentFor(next.categories, sections)
    const asked = deep ? null : parseSection(params.get('sec'), sectionKeys)
    const sec = sections.some((one) => one.key === asked && one.parentKey === parent) ? asked : null
    sectionRef.current = sec
    setSection(sec)
    setApplied(next)
    setFacts(nextFacts)
    const query = new URLSearchParams(withSection(mapQuery(next, nextFacts), sec))
    if (deep && place !== null) query.set('place', place)
    if (!deep && params.get('fav') === '1') {
      setFavOnly(true)
      query.set('fav', '1')
    }
    const search = query.toString().replace(/%2C/g, ',')
    const url = `${window.location.pathname}${search === '' ? '' : `?${search}`}`
    arrivalDue.current = true
    return whenRouterListens(() => {
      if (arrivalDue.current) writeUrl(url)
      arrivalDue.current = false
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [])

  // ---- Results ----------------------------------------------------------------

  // «My favourites» asks for every type in every area, then keeps the saved ones.
  const resultKey = favOnly
    ? [ALL_AREA, '', '', ''].join('|')
    : [
        applied.area ?? ALL_AREA,
        applied.categories.join(','),
        facts.travelers.join(','),
        facts.durations.join(','),
      ].join('|')
  const [results, setResults] = useState<Results>({ key: '', places: NO_PLACES, lockedCount: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<false | 'load' | 'session'>(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const [area, cat, traveler, dur] = resultKey.split('|')
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch starts here
    setLoading(true)
    setError(false)
    const params = new URLSearchParams({ area: area ?? ALL_AREA, locale: props.locale })
    if (cat) params.set('cat', cat)
    if (traveler) params.set('traveler', traveler)
    if (dur) params.set('dur', dur)
    // An answer that never comes ends in the error and its retry.
    let late = false
    const timer = window.setTimeout(() => {
      late = true
      controller.abort()
    }, RESULTS_TIMEOUT_MS)
    void (async () => {
      try {
        const response = await fetch(`/api/map/places?${params.toString()}`, {
          signal: controller.signal,
          credentials: 'same-origin',
        })
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as { places: ResultPlace[]; lockedCount: number }
        // The previous pins stay until this moment: one swap, no flash.
        setResults({ key: resultKey, places: body.places, lockedCount: body.lockedCount })
        setLoading(false)
      } catch (reason) {
        if (!controller.signal.aborted || late) {
          setLoading(false)
          setError((reason as Error).message === '401' ? 'session' : 'load')
        }
      } finally {
        window.clearTimeout(timer)
      }
    })()
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [resultKey, props.locale, attempt])

  // Restaurant sections: a second pill row under Restaurants alone, built
  // from the sections the current results really use; filtered client-side.
  const sectionParent = sectionParentFor(applied.categories, sections)
  const sectionPills = useMemo(
    () =>
      sectionParent === null ? [] : sectionsWithPlaces(sections, sectionParent, results.places),
    [sections, sectionParent, results.places],
  )
  const activeSection =
    section !== null && sectionPills.some((one) => one.key === section) ? section : null
  /** What the map draws (its identity changes only with the results). */
  // Saved ids matter only in «my favourites»: elsewhere a heart must not
  // hand the map and the cards a new list (the cards would re-centre).
  const favFilter = favOnly ? favIds : null
  const places = useMemo(
    () =>
      favFilter !== null
        ? results.places.filter((one) => favFilter.has(one.id))
        : filterBySection(results.places, activeSection),
    [results.places, activeSection, favFilter],
  )
  const placeById = useMemo(() => new Map(places.map((one) => [one.id, one])), [places])

  /**
   * Where the cards open: the pin the visitor tapped / panned to / chose by
   * filter, or their own position («Near me»); before any of that, the
   * first card of the line. It picks the first card on screen, not the order.
   */
  const [anchor, setAnchor] = useState<{ point: LatLon; firstId: string | null } | null>(null)
  /**
   * The cards' order: one line through every result (`routeLine`), worked
   * out once per result set. A swipe walks along it either way; nothing a
   * visitor taps re-orders it (owner, 20 Dec 2026: cards jumping between
   * areas, «the map gets muddled by the tenth card»).
   */
  const route = useMemo(() => routeLine(places), [places])
  /**
   * The cards are the pins on screen (owner, 19 Dec 2026): a swipe never
   * pans the map to a far place (the fast whip to the east), and every place
   * is reachable — zoomed out, all of them; zoomed in, the ones in view, in
   * the line's order. `inView` comes from the map after every move; null
   * until it reports.
   */
  const [inView, setInView] = useState<ReadonlySet<string> | null>(null)
  // Which places are cards, as one string: the same cards keep the same
  // array. A new array tells the carousel «new cards» (it re-centres, and its
  // re-snap is not a swipe), so a swipe that only moves the selection along
  // cards already shown must not make one.
  const cardKey = useMemo(() => {
    if (inView === null) return ''
    // Nothing in view (open sea, a street without places): every card stays,
    // or the first swipe left the chosen one alone, «1 of 1».
    if (!route.some((one) => inView.has(one.id))) return ''
    const ids = route.filter((one) => inView.has(one.id) || one.id === selectedId)
    return ids.map((one) => one.id).join(',')
  }, [route, inView, selectedId])
  const cards = useMemo(() => {
    if (cardKey === '') return route
    const keep = new Set(cardKey.split(','))
    return route.filter((one) => keep.has(one.id))
  }, [route, cardKey])
  /**
   * The card the carousel opens on while nothing is selected: the first one,
   * so the rail starts at its edge with nothing before it (owner, 28 Dec
   * 2026: «تبدا معاي من أول فعالية», not the middle of the line).
   */
  const startCard = useMemo(() => {
    if (cards.length === 0) return null
    if (anchor === null) return cards[0]!
    const hit = anchor.firstId === null ? undefined : cards.find((one) => one.id === anchor.firstId)
    return hit ?? sweepOrder(cards, anchor.point, null)[0] ?? cards[0]!
  }, [cards, anchor])
  /** The list view shows every result along the same line. */
  const listed = route
  const cardsRef = useRef(cards)
  useLayoutEffect(() => {
    cardsRef.current = cards
  })
  const placeIdsRef = useRef<ReadonlyMap<string, ResultPlace>>(placeById)
  useLayoutEffect(() => {
    placeIdsRef.current = placeById
  })

  /** The filters on screen, for a Back that only closes the sheet. */
  const shownRef = useRef({ applied, facts })
  useLayoutEffect(() => {
    shownRef.current = { applied, facts }
  })
  /** `closeSheet` went Back itself: nothing but the sheet closes. */
  const ownBack = useRef(false)

  // Back / forward (filters replace the URL; the place sheet pushes one entry).
  useEffect(() => {
    const onPop = () => {
      const entry = window.history.state as { mxSheet?: boolean } | null
      const own = ownBack.current
      ownBack.current = false
      // Back from an open place only closes it. The entry under it may hold
      // the filters from before the place was opened: the ones chosen since
      // stay, and are written there.
      if (sheetOpenRef.current && !entry?.mxSheet) {
        sheetOpenRef.current = false
        dispatchSheet({ type: 'close' })
        if (!own) {
          setSheet(null)
          setPaywall(null)
        }
        const { applied: now, facts: nowFacts } = shownRef.current
        const query = withSection(mapQuery(now, nowFacts), sectionRef.current)
        writeUrl(`${window.location.pathname}${query}`, entry)
        return
      }
      const params = new URLSearchParams(window.location.search)
      const next = parseSelection(
        { area: params.get('area'), region: params.get('region'), cat: params.get('cat') },
        areaKeys,
        catKeys,
      )
      setApplied(settle(next))
      setNoneTicked(false)
      const sec = parseSection(params.get('sec'), sectionKeys)
      sectionRef.current = sec
      setSection(sec)
      setFacts(parseFactFilter({ traveler: params.get('traveler'), dur: params.get('dur') }))
      setSheet(null)
      setPaywall(null)
      // Forward onto a sheet entry reopens its place (the camera only moves
      // if that pin is hidden); Back closes the sheet before it leaves the page.
      const state = window.history.state as { mxSheet?: boolean; mxPlace?: unknown } | null
      const back = typeof state?.mxPlace === 'string' ? state.mxPlace : null
      if (state?.mxSheet && back !== null && placeIdsRef.current.has(back)) {
        sheetOpenRef.current = true
        setSelectedId(back)
        dispatchSheet({ type: 'open', id: back, stop: desktopRef.current ? 'peek' : 'half' })
        // Its card may be far along the rail by now.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => carouselApi.current?.scrollToId(back, 'instant')),
        )
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [areaKeys, catKeys, sectionKeys, settle])
  const fresh = results.key === resultKey

  // Deep link `?place=` selects that place once it arrives.
  useEffect(() => {
    const back = resume.current
    if (back !== null && results.key === resultKey) {
      resume.current = null
      const hit = places.find((one) => one.id === back.id)
      if (hit) {
        setSelectedId(hit.id)
        setAnchor({ point: hit, firstId: hit.id })
        // Its history entry is already there: Back closes it, as before.
        sheetOpenRef.current = true
        dispatchSheet({ type: 'open', id: hit.id, stop: desktopRef.current ? 'peek' : 'half' })
      } else {
        const { mxSheet: _s, mxPlace: _p, mxView: _v, ...rest } = window.history.state ?? {}
        window.history.replaceState(rest, '', window.location.href)
      }
    }
    if (wantedSlug.current === null) return
    const hit = places.find((one) => one.slug === wantedSlug.current)
    if (hit) {
      setSelectedId(hit.id)
      setAnchor({ point: hit, firstId: hit.id })
      wantedSlug.current = null
      // The deep link opens the sheet (no extra history entry: Back leaves).
      sheetOpenRef.current = true
      dispatchSheet({ type: 'open', id: hit.id, stop: 'half' })
    }
  }, [places, results.key, resultKey])

  const sheetPlace =
    sheetState.placeId === null ? null : (placeById.get(sheetState.placeId) ?? null)
  // The sheet only shows with a place; an «open» sheet whose place left the
  // results (filter change) used to hide the cards with nothing in their place.
  const sheetVisible = sheetOpen && sheetPlace !== null
  const selected = selectedId === null ? null : (placeById.get(selectedId) ?? null)
  const current = (sheetOpen ? sheetPlace : null) ?? selected ?? startCard ?? null
  const currentIndex = current === null ? 0 : Math.max(0, cards.indexOf(current))
  const currentRef = useRef(current)
  useLayoutEffect(() => {
    currentRef.current = current
  })

  // ---- Map ⇄ carousel sync ----------------------------------------------------

  const mapApi = useRef<ResultsMapHandle>(null)
  const carouselApi = useRef<CarouselHandle>(null)

  /**
   * Makes `id` the selected place and brings its card on screen: a card a
   * swipe or two away slides in, a farther one is jumped to. The order stays
   * (one line, `routeLine`), so the next swipes are its neighbours on the
   * line. A place outside the cards (off screen) joins them through
   * `selectedId`. It also becomes the anchor: the cards open on it when they
   * come back after a filter change.
   */
  const focus = useCallback((id: string) => {
    const list = cardsRef.current
    const at = list.findIndex((one) => one.id === id)
    const now = currentRef.current === null ? -1 : list.indexOf(currentRef.current)
    setSelectedId(id)
    const place = at >= 0 ? list[at]! : placeIdsRef.current.get(id)
    if (place) setAnchor({ point: place, firstId: id })
    // Already the card on screen (the usual way into the sheet): nothing moves.
    if (at < 0 || at === now) return
    const near = now >= 0 && Math.abs(at - now) <= 2
    carouselApi.current?.scrollToId(id, near ? 'smooth' : 'instant')
  }, [])

  /** Opens (or swaps) the place sheet. One history entry per opening. */
  const openSheet = useCallback(
    (id: string, stop: 'peek' | 'half') => {
      const entry = {
        ...window.history.state,
        mxSheet: true,
        mxPlace: id,
        // The view under the sheet, for the way back from the place's page.
        ...(sheetOpenRef.current ? {} : { mxView: mapApi.current?.view() ?? null }),
      }
      if (!sheetOpenRef.current) {
        window.history.pushState(entry, '', window.location.href)
        sheetOpenRef.current = true
      } else if ((window.history.state as { mxSheet?: boolean } | null)?.mxSheet) {
        // A swap keeps the one entry, now naming the place on screen.
        window.history.replaceState(entry, '', window.location.href)
      } else {
        // A `?place=` link's sheet: the link follows the place on screen.
        const url = new URL(window.location.href)
        const slug = placeIdsRef.current.get(id)?.slug
        if (slug !== undefined && url.searchParams.has('place')) {
          url.searchParams.set('place', slug)
          const search = url.search.replace(/%2C/g, ',')
          arrivalDue.current = false
          writeUrl(url.pathname + search)
        }
      }
      focus(id)
      // Phones never use the peek stop: the cards are the peek.
      dispatchSheet({ type: 'open', id, stop: desktopRef.current ? stop : 'half' })
    },
    [focus],
  )

  /** ✕, drag down, empty map: through history so Back stays in step. */
  const closeSheet = useCallback(() => {
    if (!sheetOpenRef.current) return
    const state = window.history.state as { mxSheet?: boolean } | null
    if (state?.mxSheet) {
      // Going Back takes a moment: a second ✕ must not go back twice.
      if (ownBack.current) return
      ownBack.current = true
      window.history.back()
      return
    }
    sheetOpenRef.current = false
    dispatchSheet({ type: 'close' })
    // A `?place=` link's sheet: once closed, a reload shows the map, not it.
    const url = new URL(window.location.href)
    if (url.searchParams.has('place')) {
      url.searchParams.delete('place')
      arrivalDue.current = false
      writeUrl(url.pathname + url.search.replace(/%2C/g, ','))
    }
  }, [])

  // New results without the sheet's place (a filter change): close the sheet so
  // the cards come back instead of an empty, invisible «open» sheet.
  useEffect(() => {
    if (sheetOpen && places.length > 0 && sheetPlace === null) closeSheet()
  }, [sheetOpen, sheetPlace, places, closeSheet])

  /**
   * A pin was tapped. Phone: it is selected (its card comes up, the pin
   * grows) and nothing else opens; with the sheet already open, the sheet
   * swaps to it. Desktop: the side panel opens on it. The camera only moves
   * when the pin is hidden under the chrome.
   */
  const onPin = useCallback(
    (id: string) => {
      if (desktopRef.current || sheetOpenRef.current) {
        openSheet(id, 'peek')
        return
      }
      focus(id)
      mapApi.current?.glide(id)
    },
    [openSheet, focus],
  )

  /**
   * The carousel settled on a card: select it and ease the map to its pin.
   * Phone: only while the cards are on screen (under an open sheet they are
   * hidden, and a settle there is our own scroll, never a swipe). Desktop: the
   * cards stay beside the open panel, so a new card swaps the panel to it.
   */
  const onCard = useCallback(
    (id: string) => {
      if (sheetOpenRef.current) {
        if (desktopRef.current) openSheet(id, 'peek')
        return
      }
      setSelectedId((prev) => {
        if (prev !== id) mapApi.current?.glide(id)
        return id
      })
    },
    [openSheet],
  )

  /** The visitor's own map move: a re-snap of the rail now is not a swipe. */
  const onMapGesture = useCallback(() => carouselApi.current?.forget(), [])

  /**
   * New results, or a pan that left the selected pin off screen, picked the
   * card to show (a pin in view): the carousel jumps to it once the cards
   * (the pins now in view) are rendered. An open sheet keeps its own place.
   */
  const onViewSelect = useCallback((id: string) => {
    if (sheetOpenRef.current) return
    const place = placeIdsRef.current.get(id)
    setSelectedId(id)
    if (place) setAnchor({ point: place, firstId: id })
    requestAnimationFrame(() =>
      requestAnimationFrame(() => carouselApi.current?.scrollToId(id, 'instant')),
    )
  }, [])

  /**
   * A card was tapped: the selected one opens the sheet at half; a
   * neighbour peeking at the side is brought to the middle first (one tap,
   * one thing happens).
   */
  const onCardOpen = useCallback(
    (id: string) => {
      if (currentRef.current?.id === id || desktopRef.current) openSheet(id, 'half')
      else carouselApi.current?.scrollToId(id, 'smooth', true)
    },
    [openSheet],
  )

  // The place closed: its card is the one in the middle. «Near me» or
  // Forward can change the chosen place while the cards are hidden.
  const wasOpen = useRef(false)
  useEffect(() => {
    const closed = wasOpen.current && !sheetOpen
    wasOpen.current = sheetOpen
    const id = currentRef.current?.id
    if (closed && id !== undefined) carouselApi.current?.scrollToId(id, 'instant')
  }, [sheetOpen])

  // The one camera move for a sheet: its place stays in the visible part of
  // the map as it opens, swaps or changes stop. The map decides whether it
  // needs to move at all (`planPinMove`).
  useEffect(() => {
    if (!sheetOpen || sheetState.placeId === null) return
    mapApi.current?.show(sheetState.placeId)
  }, [sheetOpen, sheetState.placeId, sheetState.stop, desktop])

  // ---- Actions ----------------------------------------------------------------

  const toggleTraveler = (value: TravelerType) => {
    const list = facts.travelers
    const next = list.includes(value) ? list.filter((one) => one !== value) : [...list, value]
    apply(applied, { ...facts, travelers: next })
  }
  const toggleDuration = (value: DurationBucket) => {
    const list = facts.durations
    const next = list.includes(value) ? list.filter((one) => one !== value) : [...list, value]
    apply(applied, { ...facts, durations: next })
  }

  const resetAll = () => {
    apply({ area: ALL_AREA, categories: openingCats }, { travelers: [], durations: [] })
  }

  /** Asks for the position — only ever from a tap (or a grant this session). */
  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGeo('denied')
      return
    }
    setGeo('asking')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lon: pos.coords.longitude }
        // Most visitors plan from home: the map went to open sea with no pins
        // and «8,270 km away» on the cards. The map stays on Bali and says why.
        if (!isOnBali(here)) {
          setGeo('away')
          return
        }
        writeGeo('granted')
        setGeo('on')
        setUserPos(here)
        // The cards start at the place nearest to the visitor.
        setAnchor({ point: here, firstId: null })
        setSelectedId(null)
      },
      (reason) => {
        if (reason.code !== reason.PERMISSION_DENIED) {
          setGeo('lost')
          return
        }
        writeGeo('denied')
        setGeo('denied')
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }, [])

  // Granted earlier in this session (and still granted): no prompt, no tap.
  useEffect(() => {
    if (readGeo() !== 'granted' || !navigator.permissions?.query) return
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (status.state === 'granted') locate()
      })
      .catch(() => undefined)
  }, [locate])

  const goBack = () => {
    const sameOrigin = document.referrer.startsWith(window.location.origin)
    if (sameOrigin && window.history.length > 1) window.history.back()
    else router.push('/')
  }

  const area = applied.area ?? ALL_AREA
  /** The chosen area's name (the filter chip and the header's second line). */
  const title = area === ALL_AREA ? t('mx3_bali') : (areaByKey.get(area)?.label ?? t('mx3_bali'))
  const countsHere = useMemo(() => categoryCounts(counts, area), [counts, area])
  const lockedHere = useMemo(() => lockedCounts(counts, area), [counts, area])

  /** Nothing of this type can be opened here by this viewer. */
  const lockedInArea = (category: CategoryItem): boolean => {
    if (props.unlocked) return false
    const n = countsHere.get(category.key) ?? 0
    return category.locked || (n > 0 && (lockedHere.get(category.key) ?? 0) >= n)
  }

  const toggleCat = (category: CategoryItem) => {
    if (lockedInArea(category)) {
      setPaywall(category)
      return
    }
    // Owner, 30 Nov 2026: three types at most; a fourth shows the hint.
    const { next, full } = toggleCategory(noneTicked ? [] : applied.categories, category.key)
    if (full) return
    if (next.length === 0) {
      setNoneTicked(true)
      return
    }
    apply({ area: applied.area, categories: next }, facts)
  }
  /** One surface at a time: an open place would cover the list's rows. */
  const toggleView = () => {
    if (view === 'map') closeSheet()
    setView(view === 'map' ? 'list' : 'map')
  }
  const closeCats = () => {
    setNoneTicked(false)
    setSheet(null)
  }
  const catsFull = !noneTicked && applied.categories.length >= MAX_CATEGORIES

  // Distance: from the viewer (opted in), else from the chosen area's centre,
  // else none. Never a made-up origin.
  const areaCenter = area === ALL_AREA ? null : (areaByKey.get(area)?.center ?? null)
  const distanceOf = useCallback(
    (place: ResultPlace): string | null => {
      const origin = userPos ?? areaCenter
      if (origin === null) return null
      const d = formatDistance(haversineMeters(origin, place), props.locale)
      if (d === '') return null
      return userPos ? t('mx4_away', { d }) : t('mx4_from_area', { d, area: title })
    },
    [userPos, areaCenter, props.locale, title, t],
  )

  const nearby: NearbyItem[] = useMemo(() => {
    if (sheetPlace === null) return []
    return places
      .filter((one) => one.id !== sheetPlace.id)
      .map((one) => ({ one, d: haversineMeters(sheetPlace, one) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 8)
      .map(({ one, d }) => ({ place: one, distance: formatDistance(d, props.locale) }))
  }, [places, sheetPlace, props.locale])
  const protectedProps = protectionHandlers(props.viewerLabel !== null)

  const catLabel =
    applied.categories.length === 0
      ? t('mx3_categories')
      : applied.categories.length === 1
        ? (catByKey.get(applied.categories[0] ?? '')?.label ?? t('mx3_categories'))
        : `${t('mx3_categories')} · ${applied.categories.length}`
  const factLabel = (base: string, list: readonly string[], prefix: string) =>
    list.length === 0
      ? base
      : list.length === 1
        ? t(`${prefix}${list[0]}` as 'mx3_trav_families')
        : `${base} · ${list.length}`

  const filtered =
    applied.categories.length > 0 ||
    facts.travelers.length > 0 ||
    facts.durations.length > 0 ||
    area !== ALL_AREA

  const toggleFav = () => {
    if (favorites.loaded && !favorites.signedIn) {
      toast(t('bt_fav_signin'), { link: { href: '/account', label: t('bt_login') } })
      return
    }
    const next = !favOnly
    setFavOnly(next)
    const url = new URL(window.location.href)
    if (next) url.searchParams.set('fav', '1')
    else url.searchParams.delete('fav')
    writeUrl(url.pathname + url.search.replace(/%2C/g, ','))
  }

  const chip = (kind: SheetKind, label: string, on: boolean, lead?: ReactNode) => (
    <button
      type="button"
      className={on ? 'mx3-chip is-on' : 'mx3-chip'}
      aria-haspopup="dialog"
      aria-expanded={sheet === kind}
      onClick={() => setSheet(kind)}
      data-chip={kind}
    >
      {lead}
      <span>{label}</span>
      <span className="mx3-caret" aria-hidden="true" />
    </button>
  )

  const empty = fresh && !loading && !error && places.length === 0

  return (
    <main
      className="mx mx3"
      data-view={view}
      data-loading={loading || undefined}
      {...protectedProps}
    >
      <header className="mx3-head">
        <div className="mx3-bar">
          <button
            type="button"
            className="mx3-icon mx3-back"
            aria-label={t('mx3_back')}
            onClick={goBack}
          >
            <Icon name="chevronr" size={20} />
          </button>
          <div className="mx6-titles">
            <h1 className="mx3-title">{t('mx7_title')}</h1>
            <p className="mx6-sub" aria-live="polite">
              {fresh && !loading
                ? favOnly
                  ? t('mx8_fav_only', { n: places.length })
                  : area === ALL_AREA
                    ? t('mx6_places_n', { n: places.length })
                    : t('mx6_places_in', { n: places.length, area: title })
                : error
                  ? t('mx3_load_error')
                  : t('mx3_loading')}
            </p>
          </div>
          <button
            type="button"
            className="mx6-view"
            aria-label={view === 'map' ? t('mx3_list_view') : t('mx3_map_view')}
            aria-pressed={view === 'list'}
            onClick={toggleView}
            data-toggle="view"
          >
            <Icon name={view === 'map' ? 'list' : 'map'} size={18} />
            <span>{view === 'map' ? t('mx6_list') : t('mx6_map')}</span>
          </button>
        </div>
        <div
          className="mx3-chips"
          role="toolbar"
          aria-label={t('mx3_filters')}
          onWheel={wheelSideways}
        >
          <button
            type="button"
            className={favOnly ? 'mx3-chip mx8-fav is-on' : 'mx3-chip mx8-fav'}
            aria-pressed={favOnly}
            onClick={toggleFav}
            data-chip="fav"
          >
            <Icon name="heart" size={15} />
            <span>{t('mx8_fav')}</span>
            {favIds.size > 0 && <span className="mx8-fav-n">{favIds.size}</span>}
          </button>
          {chip(
            'cats',
            favOnly ? t('mx3_categories') : catLabel,
            !favOnly && applied.categories.length > 0,
            !favOnly && applied.categories.length > 0 ? (
              <span className="mx4-chip-dots">
                {applied.categories.slice(0, 3).map((key) => (
                  <PinGlyph key={key} categoryKey={key} size={18} />
                ))}
              </span>
            ) : undefined,
          )}
          {props.travelerOptions.length > 0 &&
            chip(
              'traveler',
              factLabel(t('mx3_traveler'), facts.travelers, 'mx3_trav_'),
              facts.travelers.length > 0,
            )}
          {props.durationOptions.length > 0 &&
            chip(
              'dur',
              factLabel(t('mx3_duration'), facts.durations, 'mx3_dur_'),
              facts.durations.length > 0,
            )}
          {areas.length > 0 &&
            chip('area', area === ALL_AREA ? t('mx3_area') : title, area !== ALL_AREA)}
          {!props.unlocked && results.lockedCount > 0 && fresh && (
            <button
              type="button"
              className="mx3-chip is-vip"
              onClick={() => {
                // One chosen type holds every locked place here: name it.
                const withLocked = applied.categories.filter(
                  (key) => (lockedHere.get(key) ?? 0) > 0,
                )
                const only = withLocked.length === 1 ? catByKey.get(withLocked[0]!) : undefined
                setPaywall(only ?? 'all')
              }}
            >
              <Icon name="lock" size={14} />
              <span>{t('mx3_locked_n', { n: results.lockedCount })}</span>
            </button>
          )}
          <button
            type="button"
            className={geo === 'on' ? 'mx3-chip mx4-near is-on' : 'mx3-chip mx4-near'}
            aria-pressed={geo === 'on'}
            onClick={locate}
            data-chip="near"
          >
            <Icon name="locate" size={15} />
            <span>{geo === 'asking' ? t('mx4_locating') : t('mx4_near_me')}</span>
          </button>
        </div>
        {sectionPills.length > 0 && (
          <div
            className="mx3-chips mx5-secs"
            role="toolbar"
            aria-label={t('mx5_sections')}
            onWheel={wheelSideways}
          >
            <button
              type="button"
              className={activeSection === null ? 'mx3-chip mx5-sec is-on' : 'mx3-chip mx5-sec'}
              aria-pressed={activeSection === null}
              onClick={() => apply(applied, facts, null)}
              data-sec="all"
            >
              <span>{t('mx5_section_all')}</span>
            </button>
            {sectionPills.map((one) => (
              <button
                key={one.key}
                type="button"
                className={
                  activeSection === one.key ? 'mx3-chip mx5-sec is-on' : 'mx3-chip mx5-sec'
                }
                aria-pressed={activeSection === one.key}
                onClick={() => apply(applied, facts, activeSection === one.key ? null : one.key)}
                data-sec={one.key}
              >
                <span>{one.label}</span>
              </button>
            ))}
          </div>
        )}
        {favOnly && (
          <div className="mx8-favbar" role="status">
            <span>
              <Icon name="heart" size={14} /> {t('mx8_fav_only', { n: places.length })}
            </span>
            <button type="button" onClick={toggleFav}>
              {t('mx8_fav_all')}
            </button>
          </div>
        )}
        <div className="mx3-progress" aria-hidden="true" />
      </header>

      <ResultsMap
        ref={mapApi}
        locale={props.locale}
        settings={props.settings}
        places={places}
        favIds={favIds}
        resultKey={results.key}
        initialSlug={props.initialPlace}
        initialView={resumeView}
        selectedId={current?.id ?? null}
        sheetStop={sheetVisible ? sheetState.stop : 'closed'}
        desktop={desktop}
        userPos={userPos}
        labels={props.areaLabels}
        onPin={onPin}
        onEmpty={closeSheet}
        onSelect={onViewSelect}
        onInView={setInView}
        onGesture={onMapGesture}
      />

      <MapTools geo={geo} />
      {props.viewerLabel !== null && <MapWatermark label={props.viewerLabel} flat />}
      <Attribution settings={props.settings} />

      <div
        className="mx3-bottom"
        aria-live="polite"
        data-hidden={(sheetVisible && !desktop) || undefined}
      >
        {error ? (
          <LoadError className="mx3-state" kind={error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : empty ? (
          <div className="mx3-state" role="status">
            <p>{favOnly ? t('mx8_fav_empty') : t('mx3_no_match')}</p>
            {favOnly ? (
              <button type="button" className="mx3-btn" onClick={toggleFav}>
                {t('mx8_fav_all')}
              </button>
            ) : (
              filtered && (
                <button type="button" className="mx3-btn" onClick={resetAll}>
                  {t('mx3_reset')}
                </button>
              )
            )}
          </div>
        ) : places.length === 0 ? (
          <div className="mx3-skeleton" role="status" aria-label={t('mx3_loading')}>
            <span />
          </div>
        ) : (
          <Carousel
            ref={carouselApi}
            places={cards}
            index={currentIndex}
            categories={catByKey}
            onSettle={onCard}
            onOpen={onCardOpen}
            distanceOf={distanceOf}
          />
        )}
      </div>

      {view === 'list' && (
        <section className="mx3-list" aria-label={t('mx3_places_in')}>
          {error ? (
            <LoadError
              className="mx3-list-empty"
              kind={error}
              onRetry={() => setAttempt((n) => n + 1)}
            />
          ) : (
            empty && (
              <div className="mx3-list-empty" role="status">
                <p>{t('mx3_no_match')}</p>
                {filtered && (
                  <button type="button" className="mx3-btn" onClick={resetAll}>
                    {t('mx3_reset')}
                  </button>
                )}
              </div>
            )
          )}
          <ul>
            {(error ? NO_PLACES : listed).map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  className={place.id === current?.id ? 'mx3-row is-on' : 'mx3-row'}
                  onClick={() => {
                    setView('map')
                    // The sheet opens on it; its card is the first one after.
                    openSheet(place.id, 'half')
                  }}
                >
                  <Thumb src={place.thumb} category={catByKey.get(place.categoryKey)} />
                  <span className="mx3-row-text">
                    <strong dir="auto">{place.name}</strong>
                    <small>
                      <PinGlyph categoryKey={place.categoryKey} size={16} />
                      {catByKey.get(place.categoryKey)?.label}
                      {place.rating !== null ? ` · ★ ${place.rating.toFixed(1)}` : ''}
                      {distanceOf(place) ? ` · ${distanceOf(place)}` : ''}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sheet === 'cats' && (
        <Sheet
          title={t('mx3_categories')}
          onClose={closeCats}
          foot={
            <SheetFoot
              onClear={
                noneTicked || applied.categories.join() !== openingCats.join()
                  ? () => apply({ area: applied.area, categories: openingCats }, facts)
                  : null
              }
              onDone={closeCats}
            />
          }
        >
          <p className={catsFull ? 'mx3-max is-full' : 'mx3-max'} role="status">
            {catsFull ? t('mx_max_hint') : t('mx_what_s')}
          </p>
          <ul className="mx3-opts">
            {categories
              .filter((one) => (countsHere.get(one.key) ?? 0) > 0)
              .map((cat) => {
                const on = !noneTicked && applied.categories.includes(cat.key)
                const n = countsHere.get(cat.key) ?? 0
                // Same rule as the «N VIP places» chip, so the badges add up to it.
                const lockedN = props.unlocked ? 0 : Math.min(n, lockedHere.get(cat.key) ?? 0)
                const isLocked = lockedInArea(cat)
                const badge = isLocked
                  ? t('mx_vip_n', { n })
                  : lockedN > 0
                    ? t('mx_mixed_n', { free: n - lockedN, locked: lockedN })
                    : cat.tier === 'vip' && !props.unlocked
                      ? t('mx_free_n', { n })
                      : cat.tier === 'vip'
                        ? t('mx_vip_n', { n })
                        : t('mx_free_n', { n })
                return (
                  <li key={cat.key}>
                    <button
                      type="button"
                      role={isLocked ? undefined : 'checkbox'}
                      aria-checked={isLocked ? undefined : on}
                      aria-haspopup={isLocked ? 'dialog' : undefined}
                      aria-disabled={!isLocked && !on && catsFull ? true : undefined}
                      className={`mx-cat${on ? ' is-on' : ''}${isLocked ? ' is-locked' : ''}${!isLocked && !on && catsFull ? ' is-full' : ''}`}
                      onClick={() => toggleCat(cat)}
                      data-cat={cat.key}
                    >
                      <span className="mx-check" aria-hidden="true">
                        {isLocked ? (
                          <Icon name="lock" size={16} />
                        ) : on ? (
                          <Icon name="check" size={16} stroke={2.6} />
                        ) : null}
                      </span>
                      <PinGlyph categoryKey={cat.key} size={30} className="mx-caticon" />
                      <span className="mx-catname">{cat.label}</span>
                      {/* The counts are per area and type only: with a traveler
                          type or duration chosen they would promise places the
                          map then does not show. */}
                      {(isLocked || facts.travelers.length + facts.durations.length === 0) && (
                        <span
                          className={isLocked || lockedN > 0 ? 'mx-badge is-vip' : 'mx-badge'}
                          data-locked={lockedN}
                        >
                          {badge}
                        </span>
                      )}
                      {isLocked && <span className="sr-only">{t('mx_locked_aria')}</span>}
                    </button>
                  </li>
                )
              })}
          </ul>
        </Sheet>
      )}

      {sheet === 'traveler' && (
        <Sheet
          title={t('mx3_traveler')}
          onClose={() => setSheet(null)}
          foot={
            <SheetFoot
              onClear={
                facts.travelers.length > 0
                  ? () => apply(applied, { ...facts, travelers: [] })
                  : null
              }
              onDone={() => setSheet(null)}
            />
          }
        >
          <ul className="mx3-opts">
            {props.travelerOptions.map((key) => (
              <li key={key}>
                <OptionRow
                  on={facts.travelers.includes(key)}
                  label={t(`mx3_trav_${key}`)}
                  onClick={() => toggleTraveler(key)}
                />
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {sheet === 'dur' && (
        <Sheet
          title={t('mx3_duration')}
          onClose={() => setSheet(null)}
          foot={
            <SheetFoot
              onClear={
                facts.durations.length > 0
                  ? () => apply(applied, { ...facts, durations: [] })
                  : null
              }
              onDone={() => setSheet(null)}
            />
          }
        >
          <ul className="mx3-opts">
            {props.durationOptions.map((key) => (
              <li key={key}>
                <OptionRow
                  on={facts.durations.includes(key)}
                  label={t(`mx3_dur_${key}`)}
                  onClick={() => toggleDuration(key)}
                />
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {sheet === 'area' && (
        <Sheet
          title={t('mx3_area')}
          onClose={() => setSheet(null)}
          foot={<SheetFoot onClear={null} onDone={() => setSheet(null)} />}
        >
          <AreaPicker
            areas={areas}
            value={area}
            onPick={(key) => {
              // Keep only the chosen types that exist in the new area.
              const here = categoryCounts(counts, key)
              apply(
                {
                  area: key,
                  categories: applied.categories.filter((one) => (here.get(one) ?? 0) > 0),
                },
                facts,
              )
            }}
          />
        </Sheet>
      )}

      <PlaceSheet
        place={sheetPlace}
        stop={sheetPlace === null ? 'closed' : sheetState.stop}
        desktop={desktop}
        locale={props.locale}
        categoryLabel={sheetPlace ? (catByKey.get(sheetPlace.categoryKey)?.label ?? '') : ''}
        distance={sheetPlace ? distanceOf(sheetPlace) : null}
        nearby={nearby}
        onSnap={(stop: SheetStop) => dispatchSheet({ type: 'snap', stop })}
        onClose={closeSheet}
        onOpen={(id) => openSheet(id, 'half')}
      />

      {paywall !== null && (
        <Paywall
          category={paywall === 'all' ? null : paywall}
          lockedNames={categories
            .filter((one) => (lockedHere.get(one.key) ?? 0) > 0)
            .map((one) => one.label)}
          locale={props.locale}
          plans={props.plans}
          onClose={() => setPaywall(null)}
        />
      )}
    </main>
  )
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** The results did not come: ask again, or sign in when the session ended. */
function LoadError({
  className,
  kind,
  onRetry,
}: {
  className: string
  kind: 'load' | 'session'
  onRetry: () => void
}) {
  const t = useTranslations()
  if (kind === 'session') {
    // A retry cannot work without a session; signing in comes back here.
    const next = `/map${window.location.search}`
    return (
      <div className={className} role="alert">
        <p>{t('mx8_session')}</p>
        <Link className="mx3-btn" href={`/account?next=${encodeURIComponent(next)}`}>
          {t('map_signin')}
        </Link>
      </div>
    )
  }
  return (
    <div className={className} role="alert">
      <p>{t('mx3_load_error')}</p>
      <button type="button" className="mx3-btn" onClick={onRetry}>
        <Icon name="refresh" size={16} />
        {t('mx3_retry')}
      </button>
    </div>
  )
}

function OptionRow({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      className={on ? 'mx-cat is-on' : 'mx-cat'}
      onClick={onClick}
    >
      <span className="mx-check" aria-hidden="true">
        {on ? <Icon name="check" size={16} stroke={2.6} /> : null}
      </span>
      <span className="mx-catname">{label}</span>
    </button>
  )
}

function SheetFoot({ onClear, onDone }: { onClear: (() => void) | null; onDone: () => void }) {
  const t = useTranslations()
  return (
    <div className="mx-foot is-sheet mx3-foot">
      {onClear && (
        <button type="button" className="mx-cta is-ghost" onClick={onClear}>
          {t('mx3_clear')}
        </button>
      )}
      <button type="button" className="mx-cta" onClick={onDone}>
        {t('mx3_done')}
      </button>
    </div>
  )
}

function AreaPicker({
  areas,
  value,
  onPick,
}: {
  areas: AreaItem[]
  value: string
  onPick: (key: string) => void
}) {
  const t = useTranslations()
  const directions = areas.filter((one) => one.parentKey === null)
  // Every area stays on offer whatever is chosen (owner, 3 Dec 2026: with
  // Ubud chosen only Ubud's own chips showed, so another area needed «All»
  // first).
  const subAreas = areas.filter((one) => one.parentKey !== null)
  const chip = (key: string, label: string) => (
    <button
      key={key}
      type="button"
      className={value === key ? 'mx-achip is-on' : 'mx-achip'}
      aria-pressed={value === key}
      onClick={() => onPick(key)}
    >
      {label}
    </button>
  )
  return (
    <div className="mx-achips">
      {chip(ALL_AREA, t('mx_all'))}
      {directions.map((one) => chip(one.key, one.label))}
      {subAreas.map((one) => chip(one.key, one.label))}
    </div>
  )
}

function Sheet({
  title,
  onClose,
  children,
  foot,
  className,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  /** Buttons pinned under the scrolling list (never scrolled over). */
  foot?: ReactNode
  className?: string
}) {
  const t = useTranslations()
  const ref = useRef<HTMLDivElement>(null)
  useEscLayer(true, onClose)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => prev?.focus?.()
  }, [])
  /** Modal: Tab goes round inside the sheet, never to the cards behind it. */
  const trap = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !ref.current) return
    const stops = [...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')]
    const first = stops[0]
    const last = stops[stops.length - 1]
    if (!first || !last) return
    const at = document.activeElement
    if (event.shiftKey && (at === first || at === ref.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && at === last) {
      event.preventDefault()
      first.focus()
    }
  }
  return (
    <div className="mx-scrim" onClick={onClose}>
      <div
        ref={ref}
        className={className ? `mx-sheet ${className}` : 'mx-sheet'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={trap}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-grab" aria-hidden="true" />
        <div className="mx-sheet-head">
          <strong>{title}</strong>
          <button type="button" className="mx-x" aria-label={t('c_close')} onClick={onClose}>
            <Icon name="cross" size={18} />
          </button>
        </div>
        <div className="mx-sheet-body">{children}</div>
        {foot}
      </div>
    </div>
  )
}

function Paywall({
  category,
  lockedNames,
  locale,
  plans,
  onClose,
}: {
  /** The locked type that was tapped; null for the general «N VIP places» chip. */
  category: CategoryItem | null
  /** Every type with locked places here (what the subscription opens). */
  lockedNames: string[]
  locale: string
  plans: PlanItem[]
  onClose: () => void
}) {
  const t = useTranslations()
  const term = (plan: PlanItem) =>
    plan.durationDays === null
      ? t('mx_term_life')
      : plan.durationDays === 365 || plan.durationDays === 366
        ? t('mx_term_year')
        : plan.durationDays % 30 === 0
          ? t('mx_term_months', { n: plan.durationDays / 30 })
          : t('mx_term_days', { n: plan.durationDays })
  // The duration is the label (said once). Two plans of the same length are
  // told apart by their names instead.
  const terms = plans.map(term)
  const label = (index: number) =>
    terms.indexOf(terms[index]!) === terms.lastIndexOf(terms[index]!)
      ? terms[index]!
      : plans[index]!.name
  const title =
    category === null ? t('mx_vip_title_all') : t('mx_vip_title', { name: category.label })
  let names = ''
  if (lockedNames.length > 0) {
    try {
      names = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(
        lockedNames,
      )
    } catch {
      names = lockedNames.join(locale === 'ar' ? '، ' : ', ')
    }
  }
  return (
    <Sheet title={title} onClose={onClose} className="is-paywall">
      <div className="mx-pw">
        <span className="mx-pw-lock" aria-hidden="true">
          <Icon name="lock" size={24} />
        </span>
        <h2 className="mx-h3">{title}</h2>
        <p className="mx-sub">
          {names === '' ? t('mx_vip_body_plain') : t('mx_vip_body', { names })}
        </p>
        {plans.map((plan, index) => (
          <a
            key={plan.id}
            href={plan.href}
            rel="nofollow"
            className={index === 0 ? 'mx-cta is-orange mx-plan' : 'mx-cta is-ghost mx-plan'}
            title={plan.name}
            data-plan-days={plan.durationDays ?? ''}
          >
            <span>{label(index)}</span>
            <span aria-hidden="true">–</span>
            <Money minor={plan.priceMinor} currency={plan.currency} />
          </a>
        ))}
        {plans.length === 0 && (
          <Link href="/plans" className="mx-cta is-orange">
            {t('mx_all_plans')}
          </Link>
        )}
        <button type="button" className="mx-link" onClick={onClose}>
          {t('mx_not_now')}
        </button>
      </div>
    </Sheet>
  )
}

function Thumb({
  src,
  category,
  eager = false,
}: {
  src: string | null
  category: CategoryItem | undefined
  /**
   * Carousel cards load eagerly: they are 320px thumbs inside a horizontal
   * scroll-snap strip that is windowed to ~21 cards, and `loading="lazy"`
   * inside a horizontal overflow container is unreliable (WebKit can leave
   * them unloaded until the page itself scrolls).
   */
  eager?: boolean
}) {
  const placeholder = (
    <CategoryGlyph
      className="mx3-thumb is-ph"
      categoryKey={category?.key}
      color={category?.color}
    />
  )
  return (
    <SafeImg
      className="mx3-thumb"
      src={src}
      deferGoogle
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fallback={placeholder}
    />
  )
}

/**
 * The «location denied» note. The round locate button that sat here did the
 * same as the «Near me» chip (owner, Nov 2026: fewer controls, one way to do
 * one thing).
 */
function MapTools({ geo }: { geo: GeoState }) {
  const t = useTranslations()
  // A note, not a fixture: it goes by itself (it covered pins for good).
  const [gone, setGone] = useState<GeoState | null>(null)
  const note = geo === 'denied' || geo === 'away' || geo === 'lost'
  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setGone(geo), 7000)
    return () => {
      window.clearTimeout(timer)
      setGone(null)
    }
  }, [geo, note])
  if (!note || gone === geo) return null
  return (
    <div className="mx3-tools">
      <p className="mx-toast" role="alert">
        {t(geo === 'away' ? 'mx8_outside' : geo === 'lost' ? 'mx_locate_err' : 'mx4_geo_denied')}
      </p>
    </div>
  )
}

function Attribution({ settings }: { settings: MapSettings }) {
  return (
    <p className="mx-attr">
      {attributionsFor({ ...settings, satellite: 'none', satelliteKey: '' })
        .map((line) => (line.startsWith('Terrain') ? 'Relief: USGS, NOAA' : line))
        .join(' · ')}
    </p>
  )
}

// ---------------------------------------------------------------------------
// The carousel (CSS scroll-snap, windowed)
// ---------------------------------------------------------------------------

interface CarouselHandle {
  /**
   * Bring a card to the middle. `announce`: its settle selects it like a
   * swipe would (a tap on a side card); otherwise the move is ours and quiet.
   */
  scrollToId(id: string, behavior?: ScrollBehavior, announce?: boolean): void
  /** The visitor moved the map: the next settle of the rail is not theirs. */
  forget(): void
}

/** Cards rendered on each side of the current one. */
const WINDOW = 10
/** A settle this long after the visitor last moved the rail is not theirs. */
const USER_SETTLE_MS = 2500
/**
 * After the cards change (a pan changes the pins in view), settles this soon
 * are the browser re-snapping to the new snap points, never a choice.
 */
const LIST_QUIET_MS = 1200
const GAP = 10

function Carousel({
  ref,
  places,
  index,
  categories,
  onSettle,
  onOpen,
  distanceOf,
}: {
  ref: Ref<CarouselHandle>
  places: ResultPlace[]
  index: number
  categories: Map<string, CategoryItem>
  onSettle: (id: string) => void
  onOpen: (id: string) => void
  distanceOf: (place: ResultPlace) => string | null
}) {
  const t = useTranslations()
  const box = useRef<HTMLDivElement>(null)
  const [cardW, setCardW] = useState(320)
  /** Programmatic scroll in flight: its settle must not echo back to the map. */
  const driving = useRef<string | null>(null)
  /**
   * When the visitor last moved the rail (touch, wheel, key, arrow, a tap on
   * a side card). A settle long after that is the browser re-snapping on its
   * own (iOS, as the rendered window shifts), never a choice: it must not
   * select a card or move the map (owner, 3 Dec 2026: the map «froze» and
   * kept jumping from place to place by itself).
   */
  const touchedAt = useRef(0)
  const [center, setCenter] = useState(index)
  const latest = useRef({ places, onSettle, cardW, index })
  useLayoutEffect(() => {
    latest.current = { places, onSettle, cardW, index }
  })
  /**
   * The card the arrows are on their way to. Clicks count from there: from the
   * last settled card, eight quick clicks moved only three cards.
   */
  const aim = useRef<number | null>(null)
  const stepBy = (by: 1 | -1) => {
    const next = Math.min(places.length - 1, Math.max(0, (aim.current ?? index) + by))
    aim.current = next
    markUser()
    scrollToIndex(next, 'smooth', false)
  }
  /** Until when a settle is the browser re-snapping after new cards. */
  const quietUntil = useRef(0)

  const rtl = () => box.current !== null && getComputedStyle(box.current).direction === 'rtl'
  const step = cardW + GAP

  const indexAt = useCallback(() => {
    const el = box.current
    if (!el) return 0
    const s = latest.current.cardW + GAP
    return Math.round(Math.abs(el.scrollLeft) / s)
  }, [])

  /** A jump to a card outside the rendered window waits for that window. */
  const pending = useRef<{ i: number; behavior: ScrollBehavior; quiet: boolean } | null>(null)
  const centerRef = useRef(center)
  useLayoutEffect(() => {
    centerRef.current = center
  })

  /** Scroll to card `i`. `quiet`: its settle is ours, so it must not echo back. */
  const scrollNow = useCallback((i: number, behavior: ScrollBehavior, quiet: boolean) => {
    const el = box.current
    if (!el) return
    const left = i * (latest.current.cardW + GAP) * (rtl() ? -1 : 1)
    if (Math.abs(el.scrollLeft - left) < 2) return
    driving.current = quiet ? (latest.current.places[i]?.id ?? null) : null
    el.scrollTo({ left, behavior: behavior === 'smooth' && reducedMotion() ? 'instant' : behavior })
  }, [])

  /**
   * Only the window around the current card is rendered, and scroll-snap is
   * mandatory: a jump into the spacer (no snap points there) used to snap to
   * the nearest rendered card instead — a different place, which then
   * «settled» and moved the map to it. Far jumps render the window first.
   */
  const scrollToIndex = useCallback(
    (i: number, behavior: ScrollBehavior, quiet: boolean) => {
      const [from, to] = windowRange(latest.current.places.length, centerRef.current, WINDOW)
      if (i >= from && i < to) {
        scrollNow(i, behavior, quiet)
        return
      }
      pending.current = { i, behavior, quiet }
      setCenter(i)
    },
    [scrollNow],
  )
  const markUser = useCallback(() => {
    touchedAt.current = Date.now()
  }, [])

  // The window around a far card is rendered: now jump to it.
  useLayoutEffect(() => {
    const job = pending.current
    if (job === null) return
    pending.current = null
    scrollNow(job.i, job.behavior, job.quiet)
  })

  useImperativeHandle(
    ref,
    () => ({
      scrollToId(id, behavior = 'smooth', announce = false) {
        const i = latest.current.places.findIndex((one) => one.id === id)
        if (i < 0) return
        if (announce) markUser()
        scrollToIndex(i, behavior, !announce)
      },
      forget() {
        touchedAt.current = 0
      },
    }),
    [scrollToIndex, markUser],
  )

  // Card width follows the box (one card + the neighbours peeking).
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth
      setCardW(Math.round(Math.min(380, Math.max(240, w - 64))))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // New results: start at the selected card without animating. New cards
  // are never the visitor's swipe (owner, 20 Dec 2026: a pan changed the
  // pins in view, iOS re-snapped the rail onto another card, and that card
  // was taken as chosen — the card changed while the pin stayed).
  useLayoutEffect(() => {
    aim.current = null
    touchedAt.current = 0
    quietUntil.current = Date.now() + LIST_QUIET_MS
    const [from, to] = windowRange(places.length, centerRef.current, WINDOW)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-centre the window on new data
    setCenter(index)
    if (index >= from && index < to) scrollNow(index, 'instant', true)
    else pending.current = { i: index, behavior: 'instant', quiet: true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cardW])

  // Settle → select. `scrollend` where supported, else a short debounce.
  useEffect(() => {
    const el = box.current
    if (!el) return
    let timer = 0
    const settle = () => {
      window.clearTimeout(timer)
      aim.current = null
      const i = Math.min(latest.current.places.length - 1, indexAt())
      // Shift the rendered window only near its edge: each shift changes the
      // snap points, and iOS re-snaps (a new settle) — one card every time.
      const [from, to] = windowRange(latest.current.places.length, centerRef.current, WINDOW)
      if (i < from + 3 || i >= to - 3) setCenter(i)
      const place = latest.current.places[i]
      if (!place) return
      // The browser re-snapping after new cards: back to the chosen card,
      // quietly, and nothing is selected.
      // Unless the visitor has touched the cards since: that swipe is theirs
      // (one made right after a pan was thrown back to the old card).
      if (Date.now() < quietUntil.current && touchedAt.current === 0) {
        driving.current = null
        const want = latest.current.index
        if (want >= 0 && i !== want) scrollNow(want, 'instant', true)
        return
      }
      // Our own scroll never echoes back to the map, even if it ended a
      // card off (a programmatic jump is not the visitor choosing a card).
      if (driving.current !== null) {
        driving.current = null
        return
      }
      // Only a settle the visitor caused selects (momentum included).
      if (Date.now() - touchedAt.current > USER_SETTLE_MS) return
      latest.current.onSettle(place.id)
    }
    const onUser = () => {
      aim.current = null
      touchedAt.current = Date.now()
    }
    const supportsEnd = 'onscrollend' in window
    const onScroll = () => {
      if (supportsEnd) return
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, 120)
    }
    const userEvents = ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'wheel', 'keydown']
    for (const name of userEvents) el.addEventListener(name, onUser, { passive: true })
    el.addEventListener('scroll', onScroll, { passive: true })
    if (supportsEnd) el.addEventListener('scrollend', settle)
    return () => {
      window.clearTimeout(timer)
      for (const name of userEvents) el.removeEventListener(name, onUser)
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('scrollend', settle)
    }
  }, [indexAt, scrollNow])

  const [start, end] = windowRange(places.length, center, WINDOW)
  const style = { '--card-w': `${cardW}px`, '--gap': `${GAP}px` } as CSSProperties

  return (
    <div className="mx3-carousel-wrap">
      <button
        type="button"
        className="mx3-nav is-prev"
        aria-label={t('c_prev')}
        disabled={index <= 0}
        onClick={() => stepBy(-1)}
      >
        <Icon name="chevronr" size={18} className="mx3-back-ico" />
      </button>
      <div ref={box} className="mx3-carousel" style={style} role="list" data-near-root="">
        {start > 0 && <span className="mx3-spacer" style={{ width: start * step - GAP }} />}
        {places.slice(start, end).map((place, k) => (
          <Card
            key={place.id}
            place={place}
            on={start + k === index}
            position={start + k + 1}
            total={places.length}
            category={categories.get(place.categoryKey)}
            distance={distanceOf(place)}
            onOpen={onOpen}
          />
        ))}
        {end < places.length && (
          <span className="mx3-spacer" style={{ width: (places.length - end) * step - GAP }} />
        )}
      </div>
      <button
        type="button"
        className="mx3-nav is-next"
        aria-label={t('c_next')}
        disabled={index >= places.length - 1}
        onClick={() => stepBy(1)}
      >
        <Icon name="chevronr" size={18} className="flip" />
      </button>
    </div>
  )
}

const Card = memo(function Card({
  place,
  on,
  position,
  total,
  category,
  distance,
  onOpen,
}: {
  place: ResultPlace
  on: boolean
  position: number
  total: number
  category: CategoryItem | undefined
  distance: string | null
  onOpen: (id: string) => void
}) {
  const t = useTranslations()
  return (
    <div
      role="listitem"
      className={on ? 'mx3-card is-on' : 'mx3-card'}
      aria-current={on || undefined}
      aria-label={`${place.name} — ${t('mx3_card_n', { i: position, n: total })}`}
      data-id={place.id}
    >
      <Thumb src={place.thumb} category={category} eager />
      <PinGlyph categoryKey={place.categoryKey} size={22} className="mx4-card-glyph" />
      <div className="mx3-card-body">
        <h2 className="mx3-card-name" dir="auto">
          <button
            type="button"
            className="mx3-card-link"
            onClick={() => onOpen(place.id)}
            aria-haspopup="dialog"
            data-open={place.slug}
          >
            {place.name}
          </button>
        </h2>
        {place.desc ? (
          <p className="mx3-card-desc" dir="auto">
            {place.desc}
          </p>
        ) : (
          category && <p className="mx3-card-desc">{category.label}</p>
        )}
        <div className="mx3-card-foot">
          {place.rating !== null ? (
            <span
              className="mx3-rating"
              aria-label={t('mx3_rating', { r: place.rating.toFixed(1) })}
            >
              <span aria-hidden="true" className="mx3-star">
                ★
              </span>{' '}
              <b dir="ltr">{place.rating.toFixed(1)}</b>
              {place.reviews !== null && (
                <small dir="ltr" aria-label={t('mx3_reviews', { n: place.reviews })}>
                  ({place.reviews})
                </small>
              )}
            </span>
          ) : (
            <span />
          )}
          {distance && (
            <span className="mx4-card-dist" data-distance>
              {distance}
            </span>
          )}
          {place.priceMinor !== null && place.currency !== null ? (
            <span className="mx3-price">
              <small>{t('mx3_from')}</small>
              <b>
                <Money minor={place.priceMinor} currency={place.currency} />
              </b>
            </span>
          ) : (
            // What a tap on the selected card does, said once (the whole
            // card is the button).
            on && (
              <span className="mx6-more" aria-hidden="true">
                {t('mx6_more')}
                <Icon name="chevronr" size={14} className="flip" />
              </span>
            )
          )}
        </div>
      </div>
      {place.canFavorite && (
        <span className="mx3-fav">
          <FavoriteHeart placeId={place.id} active={on} />
        </span>
      )}
    </div>
  )
})

// ---------------------------------------------------------------------------
// The map (MapLibre draws the pins: GeoJSON source, clustered)
// ---------------------------------------------------------------------------

interface ResultsMapHandle {
  /**
   * The sheet's place: keep its pin in the open area (above the cards or the
   * sheet, beside the desktop panel). Pans only when the pin is hidden, never
   * zooms (`planPinMove`).
   */
  show(id: string): void
  /**
   * Card swipe / pin tap: the map stays still while the pin is in view;
   * otherwise one short pan, zoomed out just enough for a far pin, never
   * onto an empty view (`planGlide`). Ignored while the visitor's own finger
   * is moving the map.
   */
  glide(id: string): void
  /** Where the map stands now. */
  view(): MapView | null
  /** The MapLibre instance (tests assert it survives filter changes). */
  instance(): MapLike | null
}

const SRC = 'mx-places'

const SRC_ON = 'mx-selected'
const SRC_ME = 'mx-me'
const SRC_FAV = 'mx-fav'
const L_FAV = 'mx-fav-hearts'
const FAV_IMAGE = 'mx-fav-heart'
/** The heart disc (CSS px) and where it sits: the pin's top inner corner. */
const FAV_D = 16
const FAV_OFFSET: [number, number] = [11, -PIN_W + 4]
const L_CLUSTER = 'mx-clusters'
const L_COUNT = 'mx-cluster-count'
const L_PIN = 'mx-pins'
const L_ON = 'mx-pin-on'
const L_ON_RING = 'mx-pin-on-ring'
const L_ME = 'mx-me'
const L_ME_HALO = 'mx-me-halo'
const SRC_AREAS = 'mx-areas'
const SRC_MARKS = 'mx-landmarks'
const L_MARKS = 'mx-landmarks'
const L_AREAS = 'mx-area-labels'

type GeoSource = {
  setData(data: unknown): void
  getClusterExpansionZoom(id: number): Promise<number>
}

interface Feature {
  layer?: { id?: string }
  properties?: Record<string, unknown>
  geometry?: { type?: string; coordinates?: [number, number] }
}

/**
 * Normal pins. The selected pin's larger copy is drawn on top of its normal
 * one (same shape, same tip, it covers it), so a selection never changes this
 * filter: a filter change re-lays out the whole layer, and with every swipe
 * that showed as a flicker of all the pins and a long task.
 */
const PIN_FILTER: unknown[] = ['!', ['has', 'point_count']]

function addLayers(
  map: MapLike,
  places: readonly ResultPlace[],
  labels: readonly AreaLabelPoint[],
  marks: readonly LandmarkPoint[],
) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  // Style «C» (owner's choice, 30 Nov 2026 — Apple Maps look): a round
  // badge in the category colour with its white icon. The selected place
  // (owner's map notes, 8) is a larger navy teardrop with the same icon, so
  // it reads apart from every category colour.
  for (const kind of PIN_KINDS) {
    const look = PIN_LOOK[kind]
    for (const selected of [false, true]) {
      const id = pinImageId(kind, selected)
      if (map.hasImage?.(id)) continue
      const image = selected
        ? drawPin(PIN_ON_COLOR, look.path, PIN_W_ON, ratio)
        : drawCirclePin(look.color, look.path, PIN_W, ratio)
      if (image) map.addImage?.(id, image, { pixelRatio: ratio })
    }
  }
  for (const mark of LANDMARKS) {
    const id = landmarkImageId(mark.key)
    if (map.hasImage?.(id)) continue
    const image = drawCirclePin(mark.color, mark.path, PIN_W, ratio)
    if (image) map.addImage?.(id, image, { pixelRatio: ratio })
  }
  const empty = { type: 'FeatureCollection', features: [] }
  // Curated area names under the pins, anchored at the top (below the point)
  // so a pin on the town centre doesn't hide its name.
  map.addSource(SRC_AREAS, {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: labels.map((one) => ({
        type: 'Feature',
        properties: { n: one.name, s: one.sub, z: one.minZoom },
        geometry: { type: 'Point', coordinates: [one.lon, one.lat] },
      })),
    },
  })
  // One layer per minimum zoom (a layer minzoom, not a zoom filter).
  for (const z of [...new Set(labels.map((one) => one.minZoom))].sort((x, y) => x - y)) {
    map.addLayer({
      id: `${L_AREAS}-${z}`,
      type: 'symbol',
      source: SRC_AREAS,
      minzoom: z,
      filter: ['==', ['get', 'z'], z],
      layout: {
        // Tiqets / Apple look (owner, 29 Nov 2026: «exactly Tiqets»): one
        // line in the page language, dark ink on a white halo, a little
        // bolder than the town names under it.
        'text-field': ['get', 'n'],
        'text-font': MAP_FONT_BOLD,
        'text-size': ['interpolate', ['linear'], ['zoom'], 8, 13, 12, 16],
        'text-letter-spacing': 0.02,
        'text-anchor': 'top',
        'text-offset': [0, 0.5],
        'text-padding': 2,
      },
      paint: {
        'text-color': '#1e2a47',
        // Light halo (owner: «lighten the white shadow behind the names»).
        'text-halo-color': 'rgba(255,255,255,0.7)',
        'text-halo-width': 0.9,
      },
    })
  }
  map.addSource(SRC, {
    type: 'geojson',
    data: toFeatureCollection(places),
    // Owner, 29 Nov 2026 (Tiqets): places side by side stay separate pins,
    // never a numbered bubble; the southern pin draws over the northern one.
    cluster: false,
    // Tiqets feel: only pins that truly overlap merge (3+ within ~12px), and
    // nothing clusters once the island fills the screen a little closer.
    clusterRadius: CLUSTER_RADIUS,
    clusterMaxZoom: CLUSTER_MAX_ZOOM,
    clusterMinPoints: CLUSTER_MIN_POINTS,
  })
  map.addSource(SRC_ON, { type: 'geojson', data: empty })
  map.addSource(SRC_ME, { type: 'geojson', data: empty })
  map.addSource(SRC_FAV, { type: 'geojson', data: empty })
  if (!map.hasImage?.(FAV_IMAGE)) {
    const heart = drawHeartBadge(FAV_D, ratio)
    if (heart) map.addImage?.(FAV_IMAGE, heart, { pixelRatio: ratio })
  }
  map.addLayer({
    id: L_CLUSTER,
    type: 'circle',
    source: SRC,
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': PIN_REST,
      'circle-opacity': 0.96,
      // A clear, tappable bubble that reads as «N places here».
      'circle-radius': ['step', ['get', 'point_count'], 14, 10, 16, 30, 19],
      'circle-stroke-width': 2.5,
      'circle-stroke-color': '#ffffff',
    },
  })
  map.addLayer({
    id: L_COUNT,
    type: 'symbol',
    source: SRC,
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': MAP_FONT_BOLD,
      'text-size': 13,
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: { 'text-color': '#ffffff' },
  })
  // Fixed landmarks (the airport), whatever the categories: under the place
  // pins, name under the badge from a closer zoom.
  map.addSource(SRC_MARKS, {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: marks.map((one) => ({
        type: 'Feature',
        properties: { i: landmarkImageId(one.key), n: one.name },
        geometry: { type: 'Point', coordinates: [one.lon, one.lat] },
      })),
    },
  })
  map.addLayer({
    id: L_MARKS,
    type: 'symbol',
    source: SRC_MARKS,
    layout: {
      'icon-image': ['get', 'i'],
      'icon-size': PIN_SIZE_BY_ZOOM,
      'icon-anchor': 'bottom',
      'icon-offset': [0, 1.5],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], '', 10, ['get', 'n']],
      'text-font': MAP_FONT_BOLD,
      'text-size': 12,
      'text-anchor': 'top',
      'text-offset': [0, 0.3],
      'text-optional': true,
    },
    paint: {
      'text-color': '#1e2a47',
      'text-halo-color': 'rgba(255,255,255,0.85)',
      'text-halo-width': 1.2,
    },
  })
  map.addLayer({
    id: L_PIN,
    type: 'symbol',
    source: SRC,
    filter: PIN_FILTER,
    layout: {
      'icon-image': ['concat', 'mx-pin-', ['get', 'k']],
      'icon-size': PIN_SIZE_BY_ZOOM,
      'icon-anchor': 'bottom',
      // The drawn tip sits 1.5px above the image's bottom edge.
      'icon-offset': [0, 1.5],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      // Southern pins drawn over northern ones (they are "closer").
      'symbol-sort-key': ['get', 's'],
    },
  })
  // Saved places: a small heart over the pin's top corner (under the selected pin).
  map.addLayer({
    id: L_FAV,
    type: 'symbol',
    source: SRC_FAV,
    layout: {
      'icon-image': FAV_IMAGE,
      'icon-size': PIN_SIZE_BY_ZOOM,
      'icon-anchor': 'bottom',
      'icon-offset': FAV_OFFSET,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  })
  map.addLayer({
    id: L_ME_HALO,
    type: 'circle',
    source: SRC_ME,
    paint: { 'circle-radius': 16, 'circle-color': '#1a73e8', 'circle-opacity': 0.18 },
  })
  map.addLayer({
    id: L_ME,
    type: 'circle',
    source: SRC_ME,
    paint: {
      'circle-radius': 7,
      'circle-color': '#1a73e8',
      'circle-stroke-width': 3,
      'circle-stroke-color': '#ffffff',
    },
  })
  // The selected pin stands on a soft ring (its «you are here» on the map).
  map.addLayer({
    id: L_ON_RING,
    type: 'circle',
    source: SRC_ON,
    paint: {
      // Tiqets: no ring under the chosen pin (kept as a layer, drawn empty).
      'circle-radius': 11,
      'circle-color': PIN_ON,
      'circle-opacity': 0,
      'circle-stroke-width': 0,
      'circle-stroke-color': PIN_ON,
      'circle-stroke-opacity': 0,
      'circle-pitch-alignment': 'map',
    },
  })
  map.addLayer({
    id: L_ON,
    type: 'symbol',
    source: SRC_ON,
    layout: {
      'icon-image': ['concat', 'mx-on-', ['get', 'k']],
      'icon-size': 1,
      'icon-anchor': 'bottom',
      'icon-offset': [0, 1.5],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  })
}

/** Taps within ~22px of a pin or cluster count (44px target), nearest wins. */
function onMapClick(
  map: MapLike,
  event: unknown,
  onPin: (id: string) => void,
  onEmpty: () => void,
  insets: () => Insets | null,
  selectedId: string | null,
) {
  const point = (event as { point?: { x: number; y: number } } | undefined)?.point
  if (!point || !map.queryRenderedFeatures) return
  const hits = map.queryRenderedFeatures(
    [
      [point.x - 22, point.y - 26],
      [point.x + 22, point.y + 18],
    ],
    { layers: [L_ON, L_PIN, L_CLUSTER] },
  ) as Feature[]
  if (hits.length === 0) {
    onEmpty()
    return
  }
  // The selected pin's larger copy is drawn on top of its twin: on a tie (two
  // places on one spot) the other pin wins, so it can still be opened.
  const ordered = [
    ...hits.filter((hit) => hit.layer?.id !== L_ON),
    ...hits.filter((hit) => hit.layer?.id === L_ON),
  ]
  let best: Feature | null = null
  let bestD = Infinity
  for (const hit of ordered) {
    const coords = hit.geometry?.coordinates
    if (!coords) continue
    const p = map.project(coords)
    // A pin's body sits above its anchor point.
    const isPin = hit.layer?.id !== L_CLUSTER
    const dy = isPin ? point.y - (p.y - 12) : point.y - p.y
    const d = (point.x - p.x) ** 2 + dy ** 2
    if (d < bestD) {
      bestD = d
      best = hit
    }
  }
  if (!best) return
  if (best.layer?.id === L_CLUSTER) {
    const clusterId = Number(best.properties?.cluster_id)
    const coords = best.geometry?.coordinates
    const source = map.getSource(SRC) as GeoSource | undefined
    if (!source || !coords || !Number.isFinite(clusterId)) return
    void source
      .getClusterExpansionZoom(clusterId)
      .then((zoom) => {
        const from = map.getZoom()
        // Just past the split zoom, so the group opens up at once.
        const to = Math.min(REAL_MAX_ZOOM, Math.max(from + 1, zoom + 0.5))
        const pad = insets()
        map.easeTo({
          center: coords,
          zoom: to,
          ...(pad ? { padding: pad } : {}),
          duration: moveDuration(0, to - from, reducedMotion()),
        })
      })
      .catch(() => undefined)
    return
  }
  const id = best.properties?.id
  if (typeof id !== 'string') return
  // Places that share one point: each tap goes to the next of them. The
  // chosen one's normal pin is in the results too, so the same place won
  // every tie and the others could never be opened from the map.
  const [lon, lat] = best.geometry!.coordinates!
  const stack = [
    ...new Set(
      hits
        .filter((hit) => {
          const at = hit.layer?.id === L_CLUSTER ? undefined : hit.geometry?.coordinates
          if (at === undefined) return false
          const a = map.project(at)
          const b = map.project([lon, lat])
          return Math.hypot(a.x - b.x, a.y - b.y) < 2
        })
        .map((hit) => String(hit.properties?.id)),
    ),
  ].sort()
  const now = selectedId === null ? -1 : stack.indexOf(selectedId)
  onPin(now >= 0 && stack.length > 1 ? stack[(now + 1) % stack.length]! : id)
}

/** The whole-island frame: Bali complete, wider still when results need it. */
function openingBounds(
  places: readonly ResultPlace[],
  area: string,
  height: number,
): [[number, number], [number, number]] | null {
  const own = boundsOf(places)
  // A phone on its side is too low for the whole island: the pins alone.
  if (own === null || area !== ALL_AREA || height < 450) return own
  const [[w, s], [e, n]] = OPENING_VIEW as [[number, number], [number, number]]
  return [
    [Math.min(w, own[0][0]), Math.min(s, own[0][1])],
    [Math.max(e, own[1][0]), Math.max(n, own[1][1])],
  ]
}

/** Framing pins: a pin stands above its point, so the top needs its height. */
const fitPad = (pad: Insets): Insets => ({ ...pad, top: pad.top + PIN_HEAD_PX - 12 })

/** Zoom above the whole-island frame within which a swipe never moves the map. */
const ISLAND_SLACK = 0.6

/** The phone cards' height before they are measured (card + gap). */
const CARDS_RESERVE_PX = 150

function ResultsMap({
  ref,
  locale,
  settings,
  places,
  favIds,
  resultKey,
  initialSlug,
  initialView,
  selectedId,
  sheetStop,
  desktop,
  userPos,
  labels,
  onPin,
  onEmpty,
  onSelect,
  onInView,
  onGesture,
}: {
  ref: Ref<ResultsMapHandle>
  locale: string
  settings: MapSettings
  places: ResultPlace[]
  /** Saved places: a small heart on their pin. */
  favIds: ReadonlySet<string>
  resultKey: string
  /** `?place=` deep link: open close on that place instead of framing all. */
  initialSlug: string | null
  /** The view to come back to (a place's page, then Back), read once. */
  initialView: RefObject<MapView | null>
  selectedId: string | null
  /** Where the place sheet is (closed while it shows no place). */
  sheetStop: SheetStop
  desktop: boolean
  userPos: LatLon | null
  labels: AreaLabelPoint[]
  onPin: (id: string) => void
  onEmpty: () => void
  /**
   * The card to show: after new results, or after the visitor panned the
   * selected pin out of view (a pin that is on screen).
   */
  onSelect: (id: string) => void
  /** The places whose pin is on screen, after every move (the cards). */
  onInView: (ids: ReadonlySet<string>) => void
  /** The visitor started a pan / pinch / rotate of their own. */
  onGesture: () => void
}) {
  const t = useTranslations()
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLike | null>(null)
  /** The build whose layers are in place (0: none), so a rebuilt map is filled again. */
  const [styledBuild, setStyled] = useState(0)
  const [failed, setFailed] = useState(false)
  /**
   * Which build of the map this is. It is rebuilt, on the same spot, when the
   * device takes its graphics memory back (phones do, to a tab in the
   * background: the map stayed grey), when its base never arrived and the
   * connection returns, and on «Try again».
   */
  const [build, setBuild] = useState(0)
  const styled = styledBuild === build + 1
  const keep = useRef<MapView | null>(null)
  const latest = useRef({
    places,
    selectedId,
    onPin,
    onEmpty,
    onSelect,
    onInView,
    onGesture,
    labels,
    sheetStop,
    desktop,
  })
  useLayoutEffect(() => {
    latest.current = {
      places,
      selectedId,
      onPin,
      onEmpty,
      onSelect,
      onInView,
      onGesture,
      labels,
      sheetStop,
      desktop,
    }
  })

  /**
   * Room the chrome takes over the map box: the header on top; at the bottom
   * the cards, or the place sheet at the stop it is going to (not where its
   * slide happens to be); on desktop the side panel at the inline start.
   * Null while the full sheet hides the map. One measure for every move, so
   * MapLibre's (sticky) padding never differs between two moves.
   */
  const insets = useCallback((): Insets | null => {
    const el = box.current
    const rect = el?.getBoundingClientRect()
    if (!el || !rect || rect.height === 0) return null
    const main = el.closest('.mx3')
    const head = main?.querySelector('.mx3-head')?.getBoundingClientRect()
    const top = (head ? Math.max(0, head.bottom - rect.top) : 0) + 12
    const { sheetStop: stop, desktop: wide } = latest.current
    let bottom: number
    if (!wide && stop !== 'closed') {
      const cover = sheetCover(stop, window.innerHeight, rect.bottom)
      if (cover === null) return null
      bottom = cover + 12
    } else {
      // A short laptop screen hides the cards while a place is open (bt-map.css).
      const railHidden = wide && stop !== 'closed' && window.innerHeight <= 820
      const cards = railHidden
        ? undefined
        : main?.querySelector('.mx3-bottom')?.getBoundingClientRect()
      // Before the cards are laid out (the first frame), keep their room so
      // no pin starts under them (each such pin cost a nudge on its swipe).
      bottom =
        (cards && cards.height > 0
          ? Math.max(0, rect.bottom - cards.top)
          : wide
            ? 0
            : CARDS_RESERVE_PX) + 12
    }
    const panel = wide && stop !== 'closed' ? PANEL_W + 12 + SIDE_PX : SIDE_PX
    const rtl = document.documentElement.dir === 'rtl'
    return {
      top,
      bottom: Math.round(Math.min(bottom, rect.height * 0.7)),
      left: rtl ? SIDE_PX : panel,
      right: rtl ? panel : SIDE_PX,
    }
  }, [])

  /** The opening frame still stands: nobody has moved the map yet. */
  const opening = useRef(false)
  const reframeRef = useRef<(() => void) | null>(null)

  /** One camera move at a time: a new one replaces the one in flight. */
  const moveTo = useCallback(
    (center: [number, number], zoom: number | undefined, duration: number, pad: Insets) => {
      const map = mapRef.current
      if (!map) return
      opening.current = false
      if (duration === 0)
        map.jumpTo({ center, ...(zoom === undefined ? {} : { zoom }), padding: pad })
      else map.easeTo({ center, ...(zoom === undefined ? {} : { zoom }), padding: pad, duration })
    },
    [],
  )

  const placeById = useCallback(
    (id: string) => latest.current.places.find((one) => one.id === id) ?? null,
    [],
  )

  /** What the map's sources hold (a rebuilt map holds nothing yet). */
  const sentPlaces = useRef<readonly ResultPlace[] | null>(null)
  const sentOn = useRef<string | null>(null)
  const sentFav = useRef('')
  /** The position the map has already been centred on. */
  const sentPos = useRef<LatLon | null>(null)
  /** How many pins the last report had. */
  const reported = useRef(0)

  /** The zoom that shows all the results (a swipe never zooms out past it). */
  const islandZoom = useRef<number | null>(null)
  /** The visitor's finger is moving the map: our own moves wait. */
  const gesture = useRef(false)
  /**
   * The whole-island view as it was before the open place moved it, to go
   * back to when the place closes (the map stayed pushed up, mostly sea, with
   * half the pins gone). Dropped once the visitor moves the map themselves.
   */
  const before = useRef<{ center: [number, number]; zoom: number; pad: Insets } | null>(null)
  const isIsland = (zoom: number) =>
    islandZoom.current !== null && zoom <= islandZoom.current + ISLAND_SLACK

  /**
   * Tells the cards which pins are on the map box — including the ones under
   * the cards or the header (a nudge shows them), so the whole island counts
   * every result, as its title says.
   */
  const reportInView = useCallback(() => {
    const map = mapRef.current
    const el = box.current
    if (!map || !el) return
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const ids = new Set<string>()
    for (const one of latest.current.places) {
      const pt = map.project([one.lon, one.lat])
      if (pt.x >= 0 && pt.x <= rect.width && pt.y >= 0 && pt.y <= rect.height) ids.add(one.id)
    }
    reported.current = ids.size
    latest.current.onInView(ids)
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      show(id) {
        const map = mapRef.current
        const place = placeById(id)
        const el = box.current
        const pad = insets()
        if (!map || !place || !el || !pad) return
        const { width, height } = el.getBoundingClientRect()
        const move = planPinMove({
          point: map.project([place.lon, place.lat]),
          zoom: map.getZoom(),
          view: { width, height },
          insets: pad,
          reducedMotion: reducedMotion(),
        })
        if (!move) return
        if (before.current === null && isIsland(map.getZoom())) {
          const at = map.getCenter()
          const padding = map.getPadding?.()
          before.current = {
            center: [at.lng, at.lat],
            zoom: map.getZoom(),
            pad: {
              top: padding?.top ?? 0,
              bottom: padding?.bottom ?? 0,
              left: padding?.left ?? 0,
              right: padding?.right ?? 0,
            },
          }
        }
        moveTo([place.lon, place.lat], move.zoom, move.duration, pad)
      },
      glide(id) {
        const map = mapRef.current
        const place = placeById(id)
        const el = box.current
        const pad = insets()
        if (!map || !place || !el || !pad || gesture.current) return
        const { width, height } = el.getBoundingClientRect()
        const zoom = map.getZoom()
        // The whole island on screen (owner video, 20 Dec 2026): a swipe only
        // lights the pin up. Nudging to a pin under the header or the cards
        // sent the map racing north and south on a phone.
        // A pin that is not on the map at all (the island was moved) still
        // brings the map to it.
        const point = map.project([place.lon, place.lat])
        const onMap = point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height
        if (onMap && isIsland(zoom)) return
        const move = planGlide({
          point,
          zoom,
          minZoom: islandZoom.current ?? zoom,
          view: { width, height },
          insets: pad,
          others: latest.current.places
            .filter((one) => one.id !== id)
            .map((one) => map.project([one.lon, one.lat])),
          reducedMotion: reducedMotion(),
        })
        if (!move) return
        // From a spot without pins, the cards become the ones it lands among.
        if (reported.current === 0) map.once('moveend', reportInView)
        moveTo([place.lon, place.lat], move.zoom, move.duration, pad)
      },
      view() {
        const map = mapRef.current
        if (!map) return null
        const at = map.getCenter()
        return { center: [at.lng, at.lat], zoom: map.getZoom() }
      },
      instance: () => mapRef.current,
    }),
    [insets, moveTo, placeById, reportInView],
  )

  // Create the map once. Locale / settings are fixed for the page's life.
  useEffect(() => {
    let live = true
    let map: MapLike | null = null
    let wheeled = false
    let broken = false
    const ended = new AbortController()
    void loadMapLibre()
      .then((engine) => {
        if (!live || !box.current) return
        map = createRealMap(engine, box.current, settings, {
          locale,
          flat: true,
          light: true,
          fadeDuration: SYMBOL_FADE_MS,
          ...(keep.current ?? {}),
        })
        mapRef.current = map
        ;(box.current as HTMLDivElement & { __map?: MapLike }).__map = map
        const m = map
        // Pins go in as soon as the style is parsed (not after every tile:
        // 'load'), so they show while the base map is still streaming in.
        let added = false
        let asked = false
        const rebuild = () => {
          if (!live || asked) return
          asked = true
          setBuild((n) => n + 1)
        }
        const canvas = m.getCanvas?.()
        const whenSeen = () => {
          if (document.visibilityState === 'visible') window.setTimeout(rebuild, 800)
        }
        canvas?.addEventListener('webglcontextlost', () => {
          document.addEventListener('visibilitychange', whenSeen, { signal: ended.signal })
          whenSeen()
        })
        // Wheel zooms do not say they are the visitor's: the cards kept
        // listing pins that were no longer in view.
        canvas?.addEventListener(
          'wheel',
          () => {
            wheeled = true
            opening.current = false
            before.current = null
            latest.current.onGesture()
          },
          { passive: true },
        )
        // The base map's own description failed (not one tile): it is never
        // asked for again, and the sea stayed the colour of land.
        m.on('error', (event) => {
          const e = event as { sourceId?: string; tile?: unknown } | undefined
          if (e?.sourceId === undefined || e.tile !== undefined || broken) return
          broken = true
          window.addEventListener('online', rebuild, { signal: ended.signal })
          window.setTimeout(rebuild, 15_000)
        })
        const init = () => {
          if (!live || added) return
          added = true
          addLayers(m, latest.current.places, latest.current.labels, landmarkPoints(locale))
          setStyled(build + 1)
        }
        if (m.isStyleLoaded?.()) init()
        else {
          m.once('style.load', init)
          m.once('load', init)
        }
        m.on('click', (event) =>
          onMapClick(
            m,
            event,
            (id) => latest.current.onPin(id),
            () => latest.current.onEmpty(),
            insets,
            latest.current.selectedId,
          ),
        )
        // The visitor's own pan / pinch: our eases wait for it to end. The
        // chosen place stays chosen even when the pan leaves its pin out of
        // view (owner, 20 Dec 2026: «I choose by hand, it must not move by
        // itself»); the cards become the pins in view, with it among them.
        const fromUser = (event: unknown) =>
          Boolean((event as { originalEvent?: unknown } | undefined)?.originalEvent)
        for (const type of ['dragstart', 'zoomstart', 'rotatestart']) {
          m.on(type, (event) => {
            if (!fromUser(event)) return
            gesture.current = true
            opening.current = false
            before.current = null
            latest.current.onGesture()
          })
        }
        m.on('moveend', (event) => {
          // Only the visitor's own pan / zoom refreshes the cards' pins (and
          // a new frame of results, below); our glide to a card never does —
          // it would reshuffle the cards under the visitor's finger.
          if (!gesture.current && !wheeled && !fromUser(event)) return
          wheeled = false
          reportInView()
          gesture.current = false
        })
        for (const id of [L_PIN, L_ON, L_CLUSTER]) {
          m.on('mouseenter', id, () => {
            const c = m.getCanvas?.()
            if (c) c.style.cursor = 'pointer'
          })
          m.on('mouseleave', id, () => {
            const c = m.getCanvas?.()
            if (c) c.style.cursor = ''
          })
        }
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
      ended.abort()
      if (map) {
        const at = map.getCenter()
        keep.current = { center: [at.lng, at.lat], zoom: map.getZoom() }
        try {
          map.remove()
        } catch {
          // a map without its graphics context may refuse to be tidied up
        }
      }
      mapRef.current = null
      sentPlaces.current = null
      sentOn.current = null
      sentFav.current = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build])

  // Data: swap the source (no re-init), then frame the new results once.
  const framedKey = useRef<string | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!styled || !map) return
    // One setData per new result set (never during movement or re-renders).
    if (sentPlaces.current !== places) {
      sentPlaces.current = places
      const source = map.getSource(SRC) as GeoSource | undefined
      source?.setData(toFeatureCollection(places))
    }
    if (framedKey.current === resultKey || places.length === 0) return
    const first = framedKey.current === null
    const areaChanged = !first && areaOfKey(framedKey.current ?? '') !== areaOfKey(resultKey)
    framedKey.current = resultKey
    before.current = null
    opening.current = false
    const pad = insets() ?? { top: 12, bottom: 12, left: SIDE_PX, right: SIDE_PX }
    const deep =
      first && initialSlug !== null ? places.find((one) => one.slug === initialSlug) : undefined
    const bounds = openingBounds(places, areaOfKey(resultKey), box.current?.clientHeight ?? 0)
    const own = boundsOf(places)
    if (first && bounds) {
      // The zoom that frames every result: the floor for a swipe's zoom-out.
      islandZoom.current = map.cameraForBounds(bounds, { padding: fitPad(pad) })?.zoom ?? null
    }
    if (deep) {
      map.jumpTo({ center: [deep.lon, deep.lat], zoom: 13, padding: pad })
      reportInView()
      return
    }
    if (!bounds || !own) return
    if (first) {
      // Whole island first, without animating: the Tiqets frame when the
      // results cover the island, the results' own box for one area.
      // Every result's pin on screen (owner, 19 Dec 2026): the cards are the
      // pins in view, so the first frame holds all of them.
      map.fitBounds(bounds, { padding: fitPad(pad), maxZoom: 14, duration: 0 })
      islandZoom.current = Math.min(islandZoom.current ?? Infinity, map.getZoom())
      const back = initialView.current
      if (back !== null) map.jumpTo({ center: back.center, zoom: back.zoom, padding: pad })
      // Until the visitor moves the map, whatever the phone still does to the
      // page (Safari's bars, late layout) ends in the same complete frame.
      opening.current = back === null
      if (opening.current) window.setTimeout(() => reframeRef.current?.(), 1200)
      reportInView()
      return
    }
    // A filter change keeps the view while any new pin is already on screen
    // (it used to re-frame every time: the jump back to the whole island),
    // and the card follows to a pin that can be seen (`planFilterView`).
    const el = box.current
    const rect = el?.getBoundingClientRect()
    if (!rect) return
    const plan = planFilterView({
      items: places.map((one) => ({ id: one.id, point: map.project([one.lon, one.lat]) })),
      selectedId: latest.current.selectedId,
      view: { width: rect.width, height: rect.height },
      insets: pad,
      areaChanged,
    })
    if (plan.frame) {
      map.once('moveend', reportInView)
      map.fitBounds(own, {
        padding: fitPad(pad),
        maxZoom: 14,
        duration: reducedMotion() ? 0 : FIT_MS,
      })
      islandZoom.current = map.cameraForBounds(own, { padding: fitPad(pad) })?.zoom ?? null
    }
    if (plan.selectId !== null && plan.selectId !== latest.current.selectedId) {
      latest.current.onSelect(plan.selectId)
    }
    // New results without a move: their pins on screen now.
    if (!plan.frame) reportInView()
  }, [styled, places, resultKey, insets, initialSlug, initialView, reportInView])

  // The place closed: back to the island view it had moved.
  useEffect(() => {
    if (sheetStop !== 'closed') return
    const back = before.current
    before.current = null
    if (back === null || !mapRef.current) return
    moveTo(back.center, back.zoom, reducedMotion() ? 0 : FIT_MS, back.pad)
  }, [sheetStop, moveTo])

  // A turned phone, a resized window: the same results in a new frame. The
  // cards kept listing the pins of the old one, and a swipe left its pin off
  // screen (`islandZoom` was the old frame's). Height alone is Safari's bar
  // coming and going: the map stays still.
  useEffect(() => {
    const map = mapRef.current
    const el = box.current
    if (!styled || !map || !el) return
    let width = el.clientWidth
    let timer = 0
    const reframe = () => {
      if (el.clientWidth === 0) return
      if (!opening.current && Math.abs(el.clientWidth - width) < 2) return
      width = el.clientWidth
      before.current = null
      map.resize()
      const key = framedKey.current ?? ''
      const bounds = openingBounds(latest.current.places, areaOfKey(key), el.clientHeight)
      const pad = insets()
      if (!bounds || !pad) return
      const wasIsland =
        opening.current ||
        (islandZoom.current !== null && map.getZoom() <= islandZoom.current + ISLAND_SLACK)
      islandZoom.current =
        map.cameraForBounds(bounds, { padding: fitPad(pad) })?.zoom ?? islandZoom.current
      if (wasIsland) map.fitBounds(bounds, { padding: fitPad(pad), maxZoom: 14, duration: 0 })
      const chosen = latest.current.selectedId
      const place = chosen === null ? null : placeById(chosen)
      if (place) {
        const move = planPinMove({
          point: map.project([place.lon, place.lat]),
          zoom: map.getZoom(),
          view: { width: el.clientWidth, height: el.clientHeight },
          insets: pad,
          reducedMotion: true,
        })
        if (move) moveTo([place.lon, place.lat], undefined, 0, pad)
      }
      reportInView()
    }
    reframeRef.current = () => {
      if (opening.current) reframe()
    }
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(reframe, 200)
    })
    ro.observe(el)
    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [styled, insets, moveTo, placeById, reportInView])

  // Hearts on saved pins: rebuilt when the results or the saved set change.
  useEffect(() => {
    const map = mapRef.current
    if (!styled || !map) return
    const saved = places.filter((one) => favIds.has(one.id))
    const key = saved.map((one) => one.id).join(',')
    if (sentFav.current === key) return
    sentFav.current = key
    const source = map.getSource(SRC_FAV) as GeoSource | undefined
    source?.setData({
      type: 'FeatureCollection',
      features: saved.map((one) => ({
        type: 'Feature',
        properties: { id: one.id },
        geometry: { type: 'Point', coordinates: [one.lon, one.lat] },
      })),
    })
  }, [styled, places, favIds])

  // Selected pin: its own one-feature source, drawn above the clusters.
  useEffect(() => {
    const map = mapRef.current
    if (!styled || !map) return
    const place = selectedId === null ? null : placeById(selectedId)
    const key = place ? `${place.id}:${place.lon}:${place.lat}:${place.categoryKey}` : ''
    if (sentOn.current === key) return
    sentOn.current = key
    const source = map.getSource(SRC_ON) as GeoSource | undefined
    source?.setData(
      place
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { id: place.id, k: pinKindFor(place.categoryKey) },
                geometry: { type: 'Point', coordinates: [place.lon, place.lat] },
              },
            ],
          }
        : { type: 'FeatureCollection', features: [] },
    )
    // The normal copy hides while its larger selected copy shows.
  }, [styled, selectedId, places, placeById])

  // Locate-me dot, and centre on it once.
  useEffect(() => {
    const map = mapRef.current
    if (!styled || !map || !userPos) return
    const source = map.getSource(SRC_ME) as GeoSource | undefined
    source?.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [userPos.lon, userPos.lat] },
    })
    // A rebuilt map gets its dot back, not a move.
    if (sentPos.current === userPos) return
    sentPos.current = userPos
    const pad = insets()
    if (!pad) return
    const from = map.getZoom()
    const to = Math.max(from, 13)
    // «Near me» is the visitor's own choice of view: the cards become the
    // pins around them once the map gets there.
    map.once('moveend', reportInView)
    moveTo([userPos.lon, userPos.lat], to, moveDuration(400, to - from, reducedMotion()), pad)
  }, [styled, userPos, insets, moveTo, reportInView])

  return (
    <div className="mx-map mx3-map">
      <div ref={box} className="mx-canvas" data-map-ready={styled || undefined} />
      {failed && (
        <div className="mx-status is-map" role="alert">
          <p>{t('c_error')}</p>
          <button
            type="button"
            className="mx3-btn"
            onClick={() => {
              setFailed(false)
              setBuild((n) => n + 1)
            }}
          >
            <Icon name="refresh" size={16} />
            {t('mx3_retry')}
          </button>
        </div>
      )}
    </div>
  )
}
