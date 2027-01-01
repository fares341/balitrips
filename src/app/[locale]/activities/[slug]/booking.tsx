'use client'

import { Money, useDisplayCurrency } from '@/components/currency/currency-context'
import { formatCatalog } from '@/lib/currency/shared'

/**
 * Activity booking — v3 screen 06 (prototype activity.html, booking.js,
 * handoff "Pricing & add-ons").
 *
 * One client state shared by three places on the page through context:
 *   - <PackageCards>  the package cards (swiped sideways), the chosen one's
 *                     details under them + compare table (main column);
 *   - <BookingBox>    the numbered booking form in the sticky aside (#book);
 *   - <MobileBookBar> the bottom bar on phones while the form is off screen.
 *
 * The live price is `priceBooking` from '@/lib/booking/price' — the very
 * function the server uses in `buildQuote` — so the summary and the charge
 * cannot disagree. It is still display only: the action sends ids, dates,
 * people and add-on quantities, and the server prices them again.
 */

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { Calendar, type CalendarRange } from '@/components/booking/calendar'
import { Stepper } from '@/components/shared/stepper'
import { Modal } from '@/components/shared/modal'
import { useToast } from '@/components/shared/toast'
import { CART_CHANGED_EVENT, CART_HREF } from '@/components/layout/routes'
import { useFabAside } from '@/components/layout/fab-aside'
import { BrandIcon } from '@/components/ui/brand-icon'
import { Icon, type IconName } from '@/components/ui/icon'
import { useContact, useWhatsappLink } from '@/components/layout/contact-context'
import type { Locale } from '@/i18n/config'
import { Link, useRouter } from '@/i18n/routing'
import {
  addDays,
  isBookableAt,
  isWithinLeadTime,
  todayInBali,
  type BookingWindow,
  type VehicleClass,
} from '@/lib/booking-rules'
import { FEATURES } from '@/lib/features'
import { showsGroupSize } from '@/lib/content/activity-status'
import type { FromPrice } from '@/lib/content/from-price'
import type { CardPicture } from '@/lib/content/package-pictures'
import { compareRows, normalizeFeature, withoutRepeats } from '@/lib/booking/compare'
import {
  addonState,
  driverDays,
  hasChildPricing,
  priceBooking,
  resolveAddons,
  addonHasQty,
  addonMaxQty,
  addonUnitPriceMinor,
  includedAddons,
  offeredAddons,
  type AddonPriceTier,
  type AddonPricing,
  type AddonRule,
  type PackagePricing,
  type PackageRule,
  type PriceLine,
} from '@/lib/booking/price'
import {
  carHours,
  carsFor,
  HOURLY_OPTIONS,
  sameInEveryZone,
  tripPrice,
  zoneNear,
} from '@/lib/transport/price'
import type { SeasonalPrice } from '@/lib/booking/seasonal'
import {
  checkAvailability,
  isDayUnavailable,
  type AvailabilityRules,
} from '@/lib/availability/rules'

import { bookActivityAction, loadBookingFactsAction, loadTripBookingAction } from './actions'
import { alertPrefillAction, subscribeAlertAction } from './alert-actions'
import type { BookingFacts, BookingField } from './booking-contract'
import { capFor, couplesOnly, isPriced, minFor } from './party'
import { Gallery, SeeMore, type GalleryImage, type GalleryVideo } from './detail-client'

// ---------------------------------------------------------------------------
// Data handed over by the server (already localized)
// ---------------------------------------------------------------------------

export type BookingIncluded = {
  id: string
  name: string
  href: string
  duration: string | null
  timeSlots: string[]
  timing: 'same_slot' | 'own_slot'
}

export type BookingPackage = {
  id: string
  name: string
  tagline: string | null
  priceMinor: number
  pricing: PackagePricing
  groupMax: number | null
  maxGuests: number | null
  minGuests: number | null
  includes: string[]
  excludes: string[]
  includesAddons: string[]
  available: boolean
  popular: boolean
  features: string[]
  highlights: string[]
  details: string[]
  notes: string[]
  /** Other activities this package includes (same date). */
  includedActivities: BookingIncluded[]
  /** Price per child (per-person packages); null = children pay the adult price. */
  childPriceMinor: number | null
  /** Couples packages: the price for one person alone; null = the couple price. */
  singlePriceMinor: number | null
  /** Seasonal prices; the travel date picks one. */
  seasons: SeasonalPrice[]
  /** v2: reference price (only when above the price), ribbon, picture, duration, text. */
  compareAtPriceMinor: number | null
  badge: { label: string | null; color: string | null } | null
  imageUrl: string | null
  /** The picture on its card: its own, else borrowed from the activity (lib/content/package-pictures). */
  picture: CardPicture | null
  /** The package's own photos; when not empty they replace the page gallery while it is chosen. */
  gallery: PackagePhoto[]
  duration: string | null
  description: string | null
}

export type PackagePhoto = GalleryImage

/** A list line of the activity; `pkg` = shown with that package only. */
export type ScopedLine = { text: string; pkg: string | null }

export type BookingAddon = {
  id: string
  name: string
  description: string | null
  priceMinor: number
  currency: string
  pricing: AddonPricing
  maxQty: number | null
  onlyPackages: string[]
  requiresAddonId: string | null
  available: boolean
  /** Always added and charged. */
  required: boolean
  /** Library add-ons: picture and unit line for the add-on card. */
  imageUrl: string | null
  unitLabel: string | null
  /** v2: unit price by quantity (`tiered`) and add-ons it cannot be combined with. */
  priceTiers: AddonPriceTier[]
  incompatibleWith: string[]
}

export type BookingVehicle = {
  vehicleClass: VehicleClass
  label: string
  dayRateMinor: number
  currency: string
}

/** A car with a driver offered in the activity's zone (Dec 2026). Prices in SAR halalas. */
export type BookingCar = {
  id: string
  /** Studio code (standard, alphard, alphard-hybrid, hiace, classic): picks the icon. */
  key: string
  name: string
  imageUrl: string | null
  capacity: number
  pricing: 'day' | 'hours'
  status: 'active' | 'soon' | 'hidden'
  dayMinor: number | null
  hourMinor: Partial<Record<number, number>>
  overtimeMinor: number | null
  /** In «السيارات الفاخرة»: one party per car, never picked automatically. */
  luxury?: boolean
  /** Prices in every zone (`{ zone: { hours: minor } }`, 0 = a day), for the trip price. */
  byZone: Record<string, Partial<Record<number, number>>>
}

export type BookingData = {
  activityId: string
  currency: string
  /** Price of the activity itself, used when it has no packages. */
  basePriceMinor: number
  maxGuests: number
  leadTimeHours: number
  /** «أقرب موعد للحجز» (Bali days ahead). Null = hours rule only. */
  minAdvanceDays?: number | null
  /** 'HH:MM' Bali; after it today, the earliest day moves one later. */
  bookingCutoff?: string | null
  timeSlots: string[]
  multiDay: boolean
  /** Smallest party for the activity (a package may ask for more). */
  minGuests: number
  /** False for an `unavailable` activity: the box becomes a contact panel. */
  bookable: boolean
  /** Activity name, for the WhatsApp message of an unavailable activity. */
  name: string
  /**
   * The «from» price with its unit, by the one rule cards and structured data
   * use too (lib/content/from-price). Null = nothing to sell.
   */
  from: Pick<FromPrice, 'priceMinor' | 'pricing' | 'groupMax'> | null
  packages: BookingPackage[]
  addons: BookingAddon[]
  vehicles: BookingVehicle[]
  /** Cars with a driver for this activity's zone (Dec 2026). Null = none offered. */
  transport: {
    /** The activity's own zone. */
    zone: string
    /** Every zone, for «where do you stay?». */
    zones: { key: string; label: string }[]
    cars: BookingCar[]
  } | null
  /** Activity-level facts the package panel and the four boxes show. */
  info: BookingInfo
  /** Child age band (e.g. 4–11); younger = infant, free. Null = no child pricing. */
  /**
   * `explicit: false` = the site default band, not set for this activity: the
   * steppers then name no ages (the activity's own age rules are on the page),
   * so «children 3–11» never contradicts «children 2–12 pay the child price».
   */
  childAges: { min: number; max: number; explicit?: boolean } | null
  /**
   * Bali's date when the page was rendered. The page is cached, so after
   * midnight in Bali a stale copy can reach the browser: the first render
   * uses this (the same value the HTML was made with, so hydration matches)
   * and an effect then moves to the browser's own Bali date.
   */
  renderedToday?: string
}

export type BookingInfo = {
  instantConfirmation: boolean
  freeCancellationHours: number | null
  place: string | null
  duration: string | null
  /** Activity-level lists; a line with `pkg` shows with that package only. */
  included: ScopedLine[]
  excluded: ScopedLine[]
  suitableFor: ScopedLine[]
  importantNotes: ScopedLine[]
  /** Hero picture: the selected-package card's picture when the package has none. */
  heroUrl: string | null
  /** First line of the activity's own cancellation rule, in full (null = none set). */
  cancelShort: string | null
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

type State = {
  pkg: string | null
  date: string | null
  endDate: string | null
  time: string | null
  people: number
  /** Of `people`: children and infants (child-priced packages only). */
  children: number
  infants: number
  /** Selected add-ons → quantity (1 unless per_qty). */
  addons: Record<string, number>
  /** Included activity (own slot) → time picked. */
  included: Record<string, string>
  driver: boolean
  /** A car with a driver (Dec 2026): on, the car picked (null = picked for the party), hours. */
  car: CarState
}

type CarState = {
  on: boolean
  id: string | null
  hours: number
  /** Where the traveller stays (a transport zone); null = the activity's own. */
  stay: string | null
  /** Hotel or address the driver picks them up at (the meeting point). */
  pickup: string
}
// 10 hours: a full day, the length every everyday car is sold for (1 Jan 2027).
const NO_CAR: CarState = { on: false, id: null, hours: 10, stay: null, pickup: '' }

/** The car the booking carries now: the one picked, else the cheapest that fits the party. */
type CarChoice = {
  car: BookingCar
  cars: number
  unitMinor: number
  hours: number
  auto: boolean
  /** The car the traveller picked, which does not seat the party. */
  tooSmall: BookingCar | null
}

/** A car's price for this trip: the farther of where they stay and the activity (`tripPrice`). */
function carPrice(
  car: BookingCar,
  data: BookingData,
  stay: string | null,
  hours: number,
): number | null {
  if (!data.transport) return null
  return tripPrice((zone) => car.byZone[zone]?.[hours], data.transport.zone, stay)
}

function carChoice(state: Pick<State, 'car' | 'people'>, data: BookingData): CarChoice | null {
  if (!state.car.on || !data.transport) return null
  const people = Math.max(1, state.people)
  const priced = (car: BookingCar): CarChoice | null => {
    if (car.status !== 'active') return null
    const cars = carsFor(car, people)
    if (cars === null) return null
    const hours = car.pricing === 'hours' ? state.car.hours : 0
    const unit = carPrice(car, data, state.car.stay, hours)
    if (unit === null) return null
    return { car, cars, unitMinor: unit, hours, auto: false, tooSmall: null }
  }
  const picked = state.car.id ? data.transport.cars.find((c) => c.id === state.car.id) : undefined
  const own = picked ? priced(picked) : null
  if (own) return own
  // Picked for the party: the cheapest everyday car that seats everyone
  // (since 1 Jan 2027 the everyday cars are hired for 6 or 10 hours; a
  // luxury car is never picked for them).
  let best: CarChoice | null = null
  for (const car of data.transport.cars) {
    if (car.luxury) continue
    const choice = priced(car)
    if (choice && (!best || choice.unitMinor * choice.cars < best.unitMinor * best.cars)) {
      best = choice
    }
  }
  // A picked car that no longer seats everyone (QA, 21 Dec 2026: the
  // classic car for 2 silently became a regular car at 3) is named, and the
  // booking waits for the traveller to pick the replacement themselves.
  const tooSmall = picked && carsFor(picked, people) === null ? picked : null
  return best ? { ...best, auto: true, tooSmall } : null
}

type Errors = Partial<Record<BookingField, string>>

type Ctx = {
  data: BookingData
  state: State
  errors: Errors
  busy: boolean
  bump: number
  today: string
  price: ReturnType<typeof priceBooking>
  pkg: PackageRule
  pkgInfo: BookingPackage | null
  cap: number
  /** Smallest party for the chosen package. */
  min: number
  driverAvailable: boolean
  /** Adults / children / infants steppers are shown (child price on the chosen package). */
  childMode: boolean
  setParty: (adults: number, children: number, infants: number) => void
  /** Closed dates and places (phase 2); null = unlimited / not loaded. */
  rules: AvailabilityRules | null
  /** How the booking will be confirmed; null = no supplier terms set up. */
  promise: ConfirmPromise | null
  setPackage: (id: string, el?: HTMLElement | null) => void
  /** Pick a package and the party size on its card in one step. */
  choosePackage: (id: string, people: number) => void
  setDate: (value: string) => void
  setRange: (value: CalendarRange) => void
  setTime: (value: string) => void
  setPeople: (value: number) => void
  setIncludedTime: (activityId: string, time: string) => void
  toggleAddon: (id: string, on: boolean) => void
  setAddonQty: (id: string, qty: number) => void
  setDriver: (on: boolean) => void
  /** The car with a driver: on/off, the car picked, the hours of an hourly one. */
  setCar: (patch: Partial<CarState>) => void
  car: CarChoice | null
  submit: (mode: 'trip' | 'book') => void
  confirmDriver: (withDriver: boolean) => void
  modalOpen: boolean
  closeModal: () => void
  /** Editing a My Trip line (`?edit=<itemId>`): saving replaces it. */
  editing: boolean
  /** A catalogue price; `parts` (unit × qty) for a total that must equal its rows. */
  money: (minor: number, parts?: readonly (readonly [number, number])[]) => React.ReactNode
  moneyText: (minor: number) => string
}

/** "Instant" or "the supplier confirms within N hours". */
type ConfirmPromise = { instant: true } | { instant: false; hours: number }

/**
 * The confirmation the customer is promised, from the supplier offers' terms
 * (same rules as the server's `confirmationPromise`, using its ranking).
 */
function promiseFor(
  facts: BookingFacts | null,
  pkg: string | null,
  date: string | null,
  time: string | null,
): ConfirmPromise | null {
  if (!facts || facts.offers.length === 0) return null
  const fit = facts.offers
    .filter((offer) => offer.tierId === null || offer.tierId === pkg)
    .filter((offer) => !time || offer.timeSlots.length === 0 || offer.timeSlots.includes(time))
    .filter(
      (offer) =>
        !date ||
        offer.leadTimeHours === null ||
        offer.leadTimeHours <= 0 ||
        isWithinLeadTime(date, time ?? '00:00', offer.leadTimeHours),
    )
    .sort((a, b) => a.rank - b.rank)
  const chosen = fit[0]
  if (!chosen) {
    return { instant: false, hours: Math.max(1, ...facts.offers.map((o) => o.confirmWithinHours)) }
  }
  return chosen.instant ? { instant: true } : { instant: false, hours: chosen.confirmWithinHours }
}

/** The notice rules of the activity, as the server's quote applies them. */
function bookingWindow(data: BookingData): BookingWindow {
  return {
    leadTimeHours: data.leadTimeHours,
    minAdvanceDays: data.minAdvanceDays ?? null,
    bookingCutoff: data.bookingCutoff ?? null,
  }
}

const BookingContext = createContext<Ctx | null>(null)

export function useBooking(): Ctx {
  const ctx = useContext(BookingContext)
  if (!ctx) throw new Error('useBooking outside <BookingProvider>')
  return ctx
}

const STEP_ID: Record<BookingField, string> = {
  package: 'bk-s-pkg',
  date: 'bk-s-date',
  time: 'bk-s-time',
  included: 'bk-s-inc',
  people: 'bk-s-ppl',
  addons: 'bk-s-add',
  driver: 'bk-s-drv',
  form: 'bk-form',
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function toRule(pkg: BookingPackage | null, data: BookingData): PackageRule {
  if (!pkg) {
    return {
      id: null,
      priceMinor: data.basePriceMinor,
      currency: data.currency,
      pricing: 'per_person',
      groupMax: null,
      includesAddons: [],
    }
  }
  return {
    id: pkg.id,
    priceMinor: pkg.priceMinor,
    currency: data.currency,
    pricing: pkg.pricing,
    groupMax: pkg.groupMax,
    includesAddons: pkg.includesAddons,
    childPriceMinor: pkg.childPriceMinor,
    singlePriceMinor: pkg.singlePriceMinor,
    seasons: pkg.seasons,
  }
}

/** Adults / children / infants are asked for: a child price on the package (on that date). */
function childModeFor(state: Pick<State, 'pkg' | 'date'>, data: BookingData): boolean {
  if (data.childAges === null) return false
  const pkgInfo = data.packages.find((p) => p.id === state.pkg) ?? null
  if (!pkgInfo) return false
  return hasChildPricing(toRule(pkgInfo, data), state.date)
}

function addonRules(data: BookingData): AddonRule[] {
  return data.addons.map((a) => ({
    id: a.id,
    priceMinor: a.priceMinor,
    currency: a.currency,
    pricing: a.pricing,
    maxQty: a.maxQty,
    onlyPackages: a.onlyPackages,
    requiresAddonId: a.requiresAddonId,
    available: a.available,
    required: a.required,
    priceTiers: a.priceTiers,
    incompatibleWith: a.incompatibleWith,
  }))
}

/** The lines of an activity list that show with this package. */
export function forPackage(lines: readonly ScopedLine[], pkg: string | null): string[] {
  return [...new Set(lines.filter((l) => l.pkg === null || l.pkg === pkg).map((l) => l.text))]
}

/** Drop every pick the rules no longer allow (package change, prerequisite off). */
function prune(state: State, data: BookingData): State {
  const pkgInfo = data.packages.find((p) => p.id === state.pkg) ?? null
  const picks = Object.entries(state.addons)
    .map(([id, qty]) => ({ id, qty }))
    // Named in the package's own text: part of it, never charged on top.
    .filter((pick) => {
      const addon = data.addons.find((a) => a.id === pick.id)
      return !addon || !coveredByText(pkgInfo, addon)
    })
  const { accepted } = resolveAddons(addonRules(data), toRule(pkgInfo, data), picks)
  return { ...state, addons: Object.fromEntries(accepted.map((p) => [p.id, p.qty])) }
}

/**
 * Extras the chosen package already contains: ticked on it in the Studio, or
 * named in its own «includes» text (an extra typed as text is not sold again).
 */
function coveredByText(pkg: BookingPackage | null, addon: BookingAddon): boolean {
  if (!pkg || pkg.includes.length === 0) return false
  return withoutRepeats([addon.name], pkg.includes).length === 0
}

/** The extras offered with a package, and the ones it already contains. */
function packageExtras(data: BookingData, pkg: BookingPackage | null) {
  const typed = data.addons.filter((addon) => coveredByText(pkg, addon))
  const typedIds = new Set(typed.map((addon) => addon.id))
  const ticked = includedAddons(data.addons, pkg)
  const tickedIds = new Set(ticked.map((addon) => addon.id))
  return {
    offered: offeredAddons(data.addons, pkg).filter((addon) => !typedIds.has(addon.id)),
    included: [...ticked, ...typed.filter((addon) => !tickedIds.has(addon.id))],
  }
}

/** «2–6 people», or «2 people» when a booking is always that many. */
function partyText(
  t: ReturnType<typeof useTranslations>,
  range: { min: number; max: number },
): string {
  return range.min >= range.max
    ? t('act_qf_group_one', { n: range.max })
    : t('act_qf_group_v', { min: range.min, max: range.max })
}

/** People within the package's bounds (and even for a couples package). */
function clampPeople(people: number, pkg: BookingPackage | null, data: BookingData): number {
  const cap = capFor(pkg, data)
  const min = Math.min(minFor(pkg, data), cap)
  let next = Math.min(cap, Math.max(min, Math.round(people)))
  if (couplesOnly(pkg) && next % 2 === 1) next = next + 1 > cap ? next - 1 : next + 1
  return Math.max(1, next)
}

/** Own-slot included activities of a package that need a time picked. */
function ownSlotIncluded(pkg: BookingPackage | null): BookingIncluded[] {
  return (pkg?.includedActivities ?? []).filter(
    (a) => a.timing === 'own_slot' && a.timeSlots.length > 0,
  )
}

function priceOf(state: State, data: BookingData) {
  const pkgInfo = data.packages.find((p) => p.id === state.pkg) ?? null
  const days = state.date ? driverDays(data.multiDay, state.date, state.endDate) : 1
  return priceBooking({
    pkg: toRule(pkgInfo, data),
    addons: addonRules(data),
    picks: Object.entries(state.addons).map(([id, qty]) => ({ id, qty })),
    people: Math.max(1, state.people),
    travelDate: state.date,
    children: state.children,
    infants: state.infants,
    included: (pkgInfo?.includedActivities ?? []).map((a) => ({
      activityId: a.id,
      time: a.timing === 'own_slot' ? (state.included[a.id] ?? null) : null,
    })),
    driver: state.driver ? { vehicles: data.vehicles, days } : null,
    transport: (() => {
      const choice = carChoice(state, data)
      return choice
        ? {
            refId: choice.car.id,
            unitMinor: choice.unitMinor,
            cars: choice.cars,
            ...(choice.hours > 0 ? { hours: choice.hours } : {}),
          }
        : null
    })(),
  })
}

const storeKey = (activityId: string) => `bt:booking:${activityId}`

/**
 * The selection saved for this activity in this tab, checked against today's
 * data: a package no longer on sale, a past date, a slot or an extra that is
 * gone are dropped rather than restored.
 */
function readSaved(data: BookingData): Partial<State> | null {
  let raw: unknown
  try {
    raw = JSON.parse(window.sessionStorage.getItem(storeKey(data.activityId)) ?? 'null')
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const saved = raw as Partial<Record<keyof State, unknown>>
  const out: Partial<State> = {}
  const pkg = data.packages.find((p) => p.id === saved.pkg && p.available && isPriced(p)) ?? null
  if (data.packages.length > 0 && !pkg) return null
  if (pkg) out.pkg = pkg.id
  const isDate = (value: unknown): value is string =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= todayInBali()
  if (isDate(saved.date)) {
    out.date = saved.date
    if (data.multiDay && isDate(saved.endDate) && saved.endDate >= saved.date) {
      out.endDate = saved.endDate
    }
    if (typeof saved.time === 'string' && data.timeSlots.includes(saved.time)) {
      out.time = saved.time
    }
  }
  const whole = (value: unknown) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
  const people = whole(saved.people)
  if (people > 0) {
    out.people = clampPeople(people, pkg, data)
    out.children = Math.min(whole(saved.children), Math.max(0, out.people - 1))
    out.infants = Math.min(whole(saved.infants), Math.max(0, out.people - 1 - out.children))
  }
  if (typeof saved.addons === 'object' && saved.addons !== null) {
    const known = new Set(data.addons.map((a) => a.id))
    out.addons = Object.fromEntries(
      Object.entries(saved.addons as Record<string, unknown>)
        .filter(([id, qty]) => known.has(id) && whole(qty) > 0)
        .map(([id, qty]) => [id, whole(qty)]),
    )
  }
  if (typeof saved.included === 'object' && saved.included !== null) {
    out.included = Object.fromEntries(
      Object.entries(saved.included as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    )
  }
  return out
}

export function BookingProvider({ data, children }: { data: BookingData; children: ReactNode }) {
  const t = useTranslations()
  const locale = useLocale() as Locale
  const router = useRouter()
  const { toast } = useToast()

  const firstPkg =
    data.packages.find((p) => p.available && isPriced(p) && p.popular) ??
    data.packages.find((p) => p.available && isPriced(p)) ??
    null
  const [state, setState] = useState<State>(() => ({
    pkg: firstPkg?.id ?? null,
    date: null,
    endDate: null,
    time: data.timeSlots.length === 1 ? (data.timeSlots[0] ?? null) : null,
    // One person by default (owner, Dec 2026); a couples package clamps it up.
    people: clampPeople(1, firstPkg, data),
    children: 0,
    infants: 0,
    addons: {},
    included: {},
    driver: false,
    car: NO_CAR,
  }))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [bump, setBump] = useState(0)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [today, setToday] = useState(() => data.renderedToday ?? todayInBali())
  useEffect(() => {
    const now = todayInBali()
    // A stale cached page after Bali midnight: move to the real day once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (now !== today) setToday(now)
  }, [today])
  const [facts, setFacts] = useState<BookingFacts | null>(null)

  // Places and confirmation terms are read live, never from the cached page.
  useEffect(() => {
    let alive = true
    loadBookingFactsAction(data.activityId)
      .then((loaded) => {
        if (alive) setFacts(loaded)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [data.activityId])

  // "Edit" on My Trip opens this page with `?edit=<itemId>`: load that line
  // (the server checks it is the caller's own) back into the box.
  useEffect(() => {
    const itemId = new URLSearchParams(window.location.search).get('edit')
    if (!itemId) return
    let alive = true
    loadTripBookingAction(itemId)
      .then((booking) => {
        if (!alive || booking === null || booking.activityId !== data.activityId) return
        const loaded: State = {
          pkg: booking.packageId,
          date: booking.date,
          endDate: data.multiDay ? booking.endDate : null,
          time: booking.time,
          people: booking.people,
          children: booking.children,
          infants: booking.infants,
          addons: Object.fromEntries(booking.addons.map((a) => [a.id, a.qty])),
          included: Object.fromEntries(
            booking.included.flatMap((a): [string, string][] =>
              a.time ? [[a.activityId, a.time]] : [],
            ),
          ),
          driver: booking.driver,
          car: booking.transport
            ? {
                on: true,
                id: booking.transport.vehicleId,
                hours: booking.transport.hours ?? 8,
                stay: booking.transport.stayZone ?? null,
                pickup: booking.transport.pickup ?? '',
              }
            : NO_CAR,
        }
        setState(prune(loaded, data))
        setEditing(booking.itemId)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [data])

  // Phase 3: an itinerary's "book this day" link opens the box with the date
  // of that day of the trip (`?date=YYYY-MM-DD`). Ignored when malformed or
  // already past; everything else is still picked here.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('edit')) return
    const date = params.get('date')
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayInBali()) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the URL after mount
    setState((current) => ({ ...current, date }))
  }, [])

  // The choices survive a trip to checkout and back (flow audit L18: «Book
  // now» → Back used to reset the date and the party). Kept for this tab only,
  // per activity; an edit link (`?edit=`) or a dated link (`?date=`) wins.
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const saved = params.get('edit') || params.get('date') ? null : readSaved(data)
    /* eslint-disable react-hooks/set-state-in-effect -- read once from sessionStorage after mount */
    if (saved) setState((current) => prune({ ...current, ...saved }, data))
    setRestored(true)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [data])
  useEffect(() => {
    if (!restored) return
    try {
      window.sessionStorage.setItem(storeKey(data.activityId), JSON.stringify(state))
    } catch {
      // Private mode or a full store: the form simply starts fresh next time.
    }
  }, [restored, state, data.activityId])

  const pkgInfo = data.packages.find((p) => p.id === state.pkg) ?? null
  const pkg = toRule(pkgInfo, data)
  const cap = capFor(pkgInfo, data)
  const min = Math.min(minFor(pkgInfo, data), cap)
  const price = useMemo(() => priceOf(state, data), [state, data])
  const vehicle = data.vehicles.find(
    (v) => v.vehicleClass === price.vehicleClass && v.currency === data.currency,
  )
  // No driver step or suggestion while the service is off (lib/features.ts).
  const driverAvailable = FEATURES.driver && vehicle !== undefined
  const childMode = childModeFor(state, data)
  const rules: AvailabilityRules | null = facts?.availability ?? null
  const promise = promiseFor(facts, state.pkg, state.date, state.time)

  // Primary prices: SAR in the HTML, shown in the visitor's display currency
  // before first paint by the money runtime — whole and rounded up, never
  // «≈» (owner, Dec 2026). `moneyText` is for the few places that need a
  // plain string (an <option>, a sentence).
  const display = useDisplayCurrency()
  const money = (minor: number, parts?: readonly (readonly [number, number])[]) => (
    <Money minor={minor} currency={data.currency} parts={parts} />
  )
  const moneyText = (minor: number) =>
    formatCatalog(minor, data.currency, display.currency, locale, display.rates)

  /** Every change goes through here: prune add-ons, clamp people, bump the total. */
  function update(patch: Partial<State>, clear?: BookingField) {
    let next = prune({ ...state, ...patch }, data)
    const nextPkg = data.packages.find((p) => p.id === next.pkg) ?? null
    const people = clampPeople(next.people, nextPkg, data)
    if (people !== next.people) next = { ...next, people }
    // Children and infants only on a child-priced package, and always ≥ 1 adult.
    if (!childModeFor(next, data)) {
      if (next.children !== 0 || next.infants !== 0) next = { ...next, children: 0, infants: 0 }
    } else {
      const children = Math.min(next.children, next.people - 1)
      const infants = Math.min(next.infants, next.people - 1 - children)
      if (children !== next.children || infants !== next.infants) {
        next = { ...next, children, infants }
      }
    }
    // Handoff motion: the total "bumps" only when it actually changes.
    if (priceOf(next, data).totalMinor !== price.totalMinor) setBump((n) => n + 1)
    setState(next)
    if (clear) setErrors((e) => ({ ...e, [clear]: undefined }))
  }

  function validate(): Errors {
    const next: Errors = {}
    if (!state.date) next.date = t('act_err_date')
    else if (data.multiDay && !state.endDate) next.date = t('act_err_range')
    if (data.timeSlots.length > 0 && !state.time) next.time = t('act_err_time')
    if (ownSlotIncluded(pkgInfo).some((a) => !state.included[a.id])) {
      next.included = t('act_err_included')
    }
    if (!(state.people > 0)) next.people = t('act_err_people')
    const pickedCar = carChoice(state, data)
    if (pickedCar?.tooSmall) {
      next.driver = t('act_trn_too_small', {
        car: pickedCar.tooSmall.name,
        n: pickedCar.tooSmall.capacity,
      })
    } else if (pickedCar && !state.car.pickup.trim()) next.driver = t('act_err_pickup')
    if (rules && state.date && !next.date && !next.time) {
      const verdict = checkAvailability(rules, state.date, state.time, state.people)
      if (!verdict.ok) {
        const message =
          verdict.reason === 'closed'
            ? t('act_err_closed')
            : verdict.remaining > 0
              ? t('act_err_places_left', { n: verdict.remaining })
              : t('act_err_sold_out')
        if (data.timeSlots.length > 0 && verdict.reason === 'full') next.time = message
        else next.date = message
      }
    }
    return next
  }

  function showErrors(next: Errors) {
    setErrors(next)
    const first = (
      ['package', 'date', 'time', 'included', 'people', 'addons', 'driver', 'form'] as const
    ).find((field) => next[field])
    if (!first) return
    document
      .getElementById(STEP_ID[first])
      ?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' })
  }

  const SERVER_MESSAGE: Record<string, string> = {
    missing_date: 'act_err_date',
    date_in_past: 'act_err_past',
    invalid_date_range: 'act_err_range',
    missing_time: 'act_err_time',
    invalid_time_slot: 'act_err_time',
    lead_time_passed: 'act_err_lead',
    guests_exceed_max: 'act_err_people_max',
    guests_below_min: 'act_err_people_min',
    included_missing_time: 'act_err_included',
    included_invalid_time: 'act_err_included',
    invalid_quantity: 'act_err_people',
    invalid_addon: 'act_err_addon',
    transport_unavailable: 'act_err_transport',
    missing_pickup: 'act_err_pickup',
    package_unavailable: 'act_err_package',
    unknown_item: 'act_err_package',
    driver_full: 'act_err_driver_full',
    closed: 'bk_closed_t',
    date_closed: 'act_err_closed',
    sold_out: 'act_err_sold_out',
  }

  async function save(mode: 'trip' | 'book', withDriver: boolean) {
    setBusy(true)
    try {
      const result = await bookActivityAction({
        activityId: data.activityId,
        packageId: state.pkg,
        date: state.date,
        endDate: data.multiDay ? state.endDate : null,
        time: state.time,
        people: state.people,
        children: state.children,
        infants: state.infants,
        addons: Object.entries(state.addons).map(([id, qty]) => ({ id, qty })),
        included: ownSlotIncluded(pkgInfo).map((a) => ({
          activityId: a.id,
          time: state.included[a.id] ?? null,
        })),
        driver: withDriver,
        transport: (() => {
          const choice = carChoice(state, data)
          return choice
            ? {
                vehicleId: choice.car.id,
                hours: choice.car.pricing === 'hours' ? choice.hours : null,
                stayZone: state.car.stay,
                pickup: state.car.pickup.trim(),
              }
            : null
        })(),
        replaceItemId: editing,
      })
      if (!result.ok) {
        const message = t(SERVER_MESSAGE[result.code] ?? 'c_error')
        if (result.field === 'form') toast(message, { error: true })
        else showErrors({ [result.field]: message })
        return
      }
      window.dispatchEvent(new Event(CART_CHANGED_EVENT))
      if (mode === 'book') {
        router.push('/checkout')
        return
      }
      if (editing !== null) {
        setEditing(null)
        toast(t('trip_updated'))
        router.push(CART_HREF)
        return
      }
      toast(t('act_added'), { link: { href: CART_HREF, label: t('bt_my_trip') } })
    } catch {
      toast(t('c_error'), { error: true })
    } finally {
      setBusy(false)
    }
  }

  function submit(mode: 'trip' | 'book') {
    const next = validate()
    if (Object.keys(next).length > 0) {
      // The step that is missing says so itself and is scrolled into view; no
      // generic «date, time and travelers» toast naming fields this activity
      // may not even have.
      showErrors(next)
      return
    }
    setErrors({})
    // "Book now" offers a driver once, when none is chosen and one exists.
    if (mode === 'book' && !state.driver && driverAvailable) {
      setModalOpen(true)
      return
    }
    void save(mode, state.driver)
  }

  /** Switching package drops add-ons it does not allow: say which. */
  function notifyDropped(nextPkg: string) {
    if (nextPkg === state.pkg) return
    const kept = prune({ ...state, pkg: nextPkg }, data).addons
    const nextInfo = data.packages.find((p) => p.id === nextPkg) ?? null
    const nextIncludes = [
      ...(nextInfo?.includesAddons ?? []),
      ...data.addons.filter((a) => coveredByText(nextInfo, a)).map((a) => a.id),
    ]
    const gone = Object.keys(state.addons).filter((id) => kept[id] === undefined)
    const label = (ids: string[]) =>
      ids
        .map((id) => data.addons.find((a) => a.id === id)?.name)
        .filter((name): name is string => !!name)
        .join(locale === 'ar' ? '، ' : ', ')
    // Now part of the package: dropped from the selection and the price.
    const nowIncluded = gone.filter((id) => nextIncludes.includes(id))
    const dropped = gone.filter((id) => !nextIncludes.includes(id))
    if (nowIncluded.length > 0) toast(t('act_addon_now_included', { names: label(nowIncluded) }))
    if (dropped.length > 0) toast(t('act_addon_dropped', { names: label(dropped) }))
  }

  const ctx: Ctx = {
    data,
    state,
    errors,
    busy,
    bump,
    today,
    price,
    pkg,
    pkgInfo,
    cap,
    min,
    driverAvailable,
    childMode,
    rules,
    promise,
    setParty: (adults, children, infants) =>
      update(
        {
          people: Math.max(1, adults) + Math.max(0, children) + Math.max(0, infants),
          children: Math.max(0, children),
          infants: Math.max(0, infants),
        },
        'people',
      ),
    money,
    moneyText,
    modalOpen,
    closeModal: () => setModalOpen(false),
    editing: editing !== null,
    choosePackage: (id, people) => {
      const target = data.packages.find((p) => p.id === id)
      if (!target || !target.available || !isPriced(target)) return
      notifyDropped(id)
      update({ pkg: id, people }, 'people')
    },
    setPackage: (id, el) => {
      const target = data.packages.find((p) => p.id === id)
      if (!target || !target.available || !isPriced(target)) return
      notifyDropped(id)
      update({ pkg: id }, 'package')
      if (el && typeof el.animate === 'function' && !reducedMotion()) {
        el.animate([{ transform: 'scale(.97)' }, { transform: 'translateY(-2px)' }], {
          duration: 260,
          easing: 'cubic-bezier(.22,.8,.24,1)',
        })
      }
    },
    setDate: (value) => {
      // A slot that the lead time closes on the new day is dropped.
      const keep =
        state.time !== null && isBookableAt(value, state.time, bookingWindow(data))
          ? state.time
          : data.timeSlots.length === 1
            ? state.time
            : null
      update({ date: value, endDate: null, time: keep }, 'date')
    },
    setRange: ([start, end]) => update({ date: start, endDate: end }, end ? 'date' : undefined),
    setTime: (value) => update({ time: value }, 'time'),
    setPeople: (value) => update({ people: value }, 'people'),
    setIncludedTime: (activityId, time) =>
      update({ included: { ...state.included, [activityId]: time } }, 'included'),
    toggleAddon: (id, on) => {
      const addons = { ...state.addons }
      if (on) addons[id] = 1
      else delete addons[id]
      update({ addons }, 'addons')
    },
    setAddonQty: (id, qty) => update({ addons: { ...state.addons, [id]: qty } }, 'addons'),
    setDriver: (on) => update({ driver: on }, 'driver'),
    setCar: (patch) => update({ car: { ...state.car, ...patch } }, 'driver'),
    car: carChoice(state, data),
    submit,
    confirmDriver: (withDriver) => {
      setModalOpen(false)
      if (withDriver) update({ driver: true }, 'driver')
      void save('book', withDriver)
    },
  }

  return <BookingContext.Provider value={ctx}>{children}</BookingContext.Provider>
}

// ---------------------------------------------------------------------------
// Packages (main column)
// ---------------------------------------------------------------------------

function perLabel(
  t: ReturnType<typeof useTranslations>,
  pkg: Pick<BookingPackage, 'pricing' | 'groupMax'>,
) {
  if (pkg.pricing === 'per_couple') return t('act_per_couple')
  if (pkg.pricing === 'fixed') return t('act_per_fixed')
  return pkg.pricing === 'per_group'
    ? pkg.groupMax
      ? t('act_per_group_max', { n: pkg.groupMax })
      : t('act_per_group')
    : t('act_per_person')
}

/**
 * «From 100 SAR per person» under the title (full QA, Nov 2026): the first
 * screen of a phone showed the photos, the title and the facts but no price
 * at all; it first appeared ~1,000px down, in the package cards. Unpriced
 * stays «Price on request» (never an invented figure).
 */
export function HeroPrice() {
  const t = useTranslations()
  const { data, money } = useBooking()
  if (!data.bookable) return null
  const from = data.from
  const minor = from?.priceMinor ?? data.basePriceMinor
  return (
    <a className="ahero-price" href="#book">
      {/* «From» is a small label above the amount (owner, Dec 2026). */}
      <small className="ahp-lbl">{t('act_from')}</small>
      {minor > 0 ? (
        <span className="ahp-line">
          <b className="price" dir="ltr">
            {money(minor)}
          </b>{' '}
          <small>{from ? perLabel(t, from) : t('act_per_person')}</small>
        </span>
      ) : (
        <b className="price price-ask">{t('act_price_on_request')}</b>
      )}
    </a>
  )
}

/**
 * The party-size stepper: people, or couples for a couples package (the
 * state always holds people; a couple is two).
 */
export function PartyStepper({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const t = useTranslations()
  const { state, data, pkgInfo, cap, min, setPeople, childMode, setParty } = useBooking()
  if (childMode) {
    // Adults here; children and infants have their own steppers in the box.
    const kids = state.children + state.infants
    return (
      <Stepper
        size={size}
        value={state.people - kids}
        onChange={(value) => setParty(value, state.children, state.infants)}
        min={Math.max(1, min - kids)}
        max={Math.max(1, cap - kids)}
        label={adultsLabel(t, data.childAges)}
        decreaseLabel={t('c_qty_dec')}
        increaseLabel={t('c_qty_inc')}
      />
    )
  }
  const couples = couplesOnly(pkgInfo)
  const label = couples ? t('act_qty_couples') : t('act_qty_people')
  return (
    <Stepper
      size={size}
      value={couples ? Math.max(1, Math.round(state.people / 2)) : state.people}
      onChange={(value) => setPeople(couples ? value * 2 : value)}
      min={couples ? Math.max(1, Math.round(min / 2)) : min}
      max={couples ? Math.max(1, Math.floor(cap / 2)) : cap}
      label={label}
      decreaseLabel={t('c_qty_dec')}
      increaseLabel={t('c_qty_inc')}
    />
  )
}

/**
 * The party size of the chosen package, wherever the page states it outside
 * the booking box (the fact beside the title): the same numbers the steppers
 * enforce, so the header can never say «2–20» above a box that says «2».
 */
export function PartySizeText() {
  const t = useTranslations()
  const { cap, min } = useBooking()
  return <>{partyText(t, { min, max: cap })}</>
}

/** «Minimum / maximum per booking» lines of the information card, same source. */
export function PartyLimitLines() {
  const t = useTranslations()
  const { cap, min } = useBooking()
  if (!showsGroupSize(cap, min)) return null
  return (
    <>
      {min > 1 ? (
        <li>
          <Icon name="check" size={15} stroke={2.4} />
          <span>{t('act_info_min', { n: min })}</span>
        </li>
      ) : null}
      <li>
        <Icon name="check" size={15} stroke={2.4} />
        <span>{t('act_info_max', { n: cap })}</span>
      </li>
    </>
  )
}

/** "Adults (12+)": the age after the child band. */
function adultsLabel(
  t: ReturnType<typeof useTranslations>,
  ages: { min: number; max: number; explicit?: boolean } | null,
): string {
  return ages && ages.explicit !== false
    ? t('act_s_adults_from', { min: ages.max + 1 })
    : t('act_s_adults')
}

/** Children and infants steppers (child-priced packages). */
function ChildSteppers() {
  const t = useTranslations()
  const { state, cap, data, pkgInfo, setParty, money } = useBooking()
  const ages = data.childAges
  if (!ages) return null
  const adults = state.people - state.children - state.infants
  const room = Math.max(0, cap - state.people)
  const named = ages.explicit !== false
  const childrenLabel = named
    ? t('act_s_children', { min: ages.min, max: ages.max })
    : t('act_s_children_plain')
  const infantsLabel = named ? t('act_s_infants', { min: ages.min }) : t('act_s_infants_plain')
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row between" style={{ flexWrap: 'nowrap' }}>
        <small>
          <b>{childrenLabel}</b>
          {pkgInfo?.childPriceMinor !== null && pkgInfo?.childPriceMinor !== undefined ? (
            <>
              <br />
              <span className="muted" dir="ltr">
                {money(pkgInfo.childPriceMinor)}
              </span>
            </>
          ) : null}
        </small>
        <Stepper
          size="sm"
          value={state.children}
          onChange={(value) => setParty(adults, value, state.infants)}
          min={0}
          max={state.children + room}
          label={childrenLabel}
          decreaseLabel={t('c_qty_dec')}
          increaseLabel={t('c_qty_inc')}
        />
      </div>
      {ages.min > 0 ? (
        <div className="row between" style={{ flexWrap: 'nowrap' }}>
          <small>
            <b>{infantsLabel}</b>
            <br />
            <span className="muted">{t('act_infants_free')}</span>
          </small>
          <Stepper
            size="sm"
            value={state.infants}
            onChange={(value) => setParty(adults, state.children, value)}
            min={0}
            max={state.infants + room}
            label={infantsLabel}
            decreaseLabel={t('c_qty_dec')}
            increaseLabel={t('c_qty_inc')}
          />
        </div>
      ) : null}
      {named ? null : <small className="muted">{t('act_ages_note')}</small>}
    </div>
  )
}

/**
 * The condition chips of a package («per person», «minimum two»): never ticks.
 * Empty when they already stand in for a missing list of inclusions.
 */
function cardChips(p: BookingPackage, unit: string): string[] {
  if (p.includes.length === 0) return []
  // «Per person» typed as a feature repeats the unit under the price.
  const said = normalizeFeature(unit)
  return [...new Set(p.features)].filter((line) => normalizeFeature(line) !== said)
}

/** Ribbon palette (Studio `badge_color`); anything else reads as the default orange. */
const BADGE_COLORS = new Set(['sun', 'palm', 'forest', 'coral', 'sky', 'ink'])

/** The ribbon of a package: its own label, else «Most popular» when flagged. */
export function PackageBadge({
  p,
  className = 'pbadge',
}: {
  p: BookingPackage
  className?: string
}) {
  const t = useTranslations()
  const label = p.badge?.label ?? (p.popular ? t('act_pkg_popular') : null)
  if (!label) return null
  const color = p.badge?.color && BADGE_COLORS.has(p.badge.color) ? p.badge.color : 'sun'
  return <span className={`${className} bdg-${color}`}>{label}</span>
}

/** «US$ 240.00» with the reference price struck through and the saving, when valid. */
function PackagePrice({ p }: { p: BookingPackage }) {
  const t = useTranslations()
  const { money } = useBooking()
  const compare = p.compareAtPriceMinor
  const off = compare !== null && compare > p.priceMinor ? compare - p.priceMinor : 0
  if (!isPriced(p)) {
    return (
      <p className="pprice">
        <b className="price price-ask">{t('act_price_on_request')}</b>
      </p>
    )
  }
  if (p.pricing === 'per_couple' && p.singlePriceMinor !== null) {
    // One person / two people (owner, Dec 2026): both prices, the couple's
    // marked as the better deal.
    return (
      <p className="pprice pprice2">
        <span className="pp-row">
          <small>{t('act_one_person')}</small>
          <b className="price" dir="ltr">
            {money(p.singlePriceMinor)}
          </b>
        </span>
        <span className="pp-row pp-best">
          <small>{t('act_two_people')}</small>
          <b className="price" dir="ltr">
            {money(p.priceMinor)}
          </b>
        </span>
      </p>
    )
  }
  return (
    <p className="pprice">
      <b className="price" dir="ltr">
        {money(p.priceMinor)}
      </b>
      {off > 0 && compare !== null ? (
        <>
          {' '}
          <s className="pcompare" dir="ltr">
            {money(compare)}
          </s>{' '}
          <span className="poff">
            {t('act_pkg_save_pct', { n: Math.round((off / compare) * 100) })}
          </span>
        </>
      ) : null}
    </p>
  )
}

export function PackageCards() {
  const t = useTranslations()
  const { data } = useBooking()
  const [compare, setCompare] = useState(false)
  const cmpRef = useRef<HTMLDivElement>(null)
  useFabAside(cmpRef, compare)

  const rows = useMemo(
    () =>
      compareRows(
        data.packages.map((p) => ({
          id: p.id,
          includes: [
            ...p.includes,
            ...data.info.included.filter((l) => l.pkg === p.id).map((l) => l.text),
          ],
          includesAddons: p.includesAddons,
        })),
        data.addons.map((a) => ({ id: a.id, name: a.name })),
        data.info.included.filter((l) => l.pkg === null).map((l) => l.text),
      ),
    [data],
  )

  // The table opens where the customer tapped: it is brought into view (it
  // sits below the list, which can be a screen and a half away on a phone).
  useEffect(() => {
    if (!compare) return
    cmpRef.current?.scrollIntoView({
      behavior: reducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    })
    cmpRef.current?.focus({ preventScroll: true })
  }, [compare])

  // One package (the luxury yacht day, owner 23 Dec 2026): nothing to choose,
  // so no package card — the panel below says what it includes.
  const single = data.packages.length === 1

  return (
    <>
      <div className="sec-head">
        <h2 className="a4-h">
          {data.multiDay
            ? t('act_choose_t')
            : single
              ? t('act_choose_date')
              : t('act_choose_date_pkg')}
        </h2>
        {/* A table where every package ticks the same rows compares nothing. */}
        {data.packages.length > 1 && rows.some((row) => row.differs) ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm cmp-toggle"
            aria-expanded={compare}
            aria-controls="act-cmp"
            onClick={() => setCompare((value) => !value)}
          >
            <Icon name="list" size={16} /> {compare ? t('act_cmp_hide') : t('act_pkgs_compare')}
          </button>
        ) : null}
      </div>
      {data.bookable && !data.multiDay ? <DateChips /> : null}
      {single ? null : <PackageRow />}
      <ChosenPackage />
      {compare ? <CompareTable ref={cmpRef} rows={rows} /> : null}
    </>
  )
}

/**
 * The packages side by side, swiped sideways (owner, Dec 2026): picture, name,
 * condition chips, price. The chosen one's details open right under the row.
 * Showcase packages keep their full-width card above it, and an activity with
 * a single ordinary package keeps the plain row card: nothing to swipe.
 */
function PackageRow() {
  const t = useTranslations()
  const { data, state, setPackage } = useBooking()
  const showcases = data.packages.filter(isShowcase)
  const ordinary = data.packages.filter((p) => !isShowcase(p))
  const swipe = ordinary.length > 1
  const railRef = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)

  // «Swipe for more» and the arrows only when some cards are off the edge.
  useEffect(() => {
    const el = railRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setOverflows(el.scrollWidth > el.clientWidth + 4))
    observer.observe(el)
    return () => observer.disconnect()
  }, [swipe])

  // The chosen card is brought to the middle of the row, whether it was tapped
  // here or picked in the booking form. Only the row moves, never the page.
  const settled = useRef(false)
  useEffect(() => {
    const el = railRef.current
    const card = el?.querySelector<HTMLElement>('[aria-checked="true"]')
    const behavior = settled.current && !reducedMotion() ? 'smooth' : 'auto'
    settled.current = true
    if (!el || !card) return
    const rail = el.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    // Never past either end: iPhones really scroll there, leave an empty gap
    // beside the first card and bounce back (owner's photo, 20 Dec 2026).
    // In Arabic the row runs from 0 down to -max.
    const max = el.scrollWidth - el.clientWidth
    const rtl = getComputedStyle(el).direction === 'rtl'
    const wanted = el.scrollLeft + box.left + box.width / 2 - (rail.left + rail.width / 2)
    const left = rtl ? Math.min(0, Math.max(-max, wanted)) : Math.max(0, Math.min(max, wanted))
    if (Math.abs(left - el.scrollLeft) > 1) el.scrollTo({ left, behavior })
  }, [state.pkg])

  const scroll = (direction: 1 | -1) => {
    const el = railRef.current
    if (!el) return
    const rtl = document.documentElement.dir === 'rtl'
    el.scrollBy({
      left: direction * (rtl ? -1 : 1) * Math.max(200, el.clientWidth * 0.7),
      behavior: reducedMotion() ? 'auto' : 'smooth',
    })
  }

  return (
    <>
      <div className="pk-lblrow">
        <p className="a4-lbl" id="plist-label">
          {overflows ? t('act_pkg_swipe', { n: ordinary.length }) : t('act_pkg_kind')}
        </p>
        {overflows ? (
          <span className="pk-arrows">
            <button
              type="button"
              className="icon-btn"
              aria-label={t('c_prev')}
              onClick={() => scroll(-1)}
            >
              <Icon name="chevronr" size={18} className="flip-ltr" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('c_next')}
              onClick={() => scroll(1)}
            >
              <Icon name="chevronr" size={18} className="flip" />
            </button>
          </span>
        ) : null}
      </div>
      <div className="plist" role="radiogroup" aria-labelledby="plist-label">
        {showcases.map((p) => (
          <ShowcaseRow
            key={p.id}
            p={p}
            on={state.pkg === p.id}
            chips={cardChips(p, perLabel(t, p)).filter(
              (line) => !normalizeFeature(line).includes(normalizeFeature(perLabel(t, p))),
            )}
            onPick={(target) => setPackage(p.id, target)}
          />
        ))}
        {swipe ? (
          <div className="pk-rail" ref={railRef}>
            {ordinary.map((p) => (
              <PackageCard
                key={p.id}
                p={p}
                on={state.pkg === p.id}
                pictured={ordinary.some((other) => other.picture !== null)}
                onPick={() => setPackage(p.id)}
              />
            ))}
          </div>
        ) : (
          ordinary.map((p) => (
            <PlainRow
              key={p.id}
              p={p}
              on={state.pkg === p.id}
              onPick={(target) => setPackage(p.id, target)}
            />
          ))
        )}
      </div>
    </>
  )
}

/** One card of the swiped row. */
function PackageCard({
  p,
  on,
  pictured,
  onPick,
}: {
  p: BookingPackage
  on: boolean
  /** Some card of the row has a picture: one without keeps its place. */
  pictured: boolean
  onPick: () => void
}) {
  const t = useTranslations()
  const sellable = p.available && isPriced(p)
  const twoPrices = p.pricing === 'per_couple' && p.singlePriceMinor !== null
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={!sellable}
      className={`pk-card${on ? ' on' : ''}${sellable ? '' : ' off'}`}
      onClick={onPick}
    >
      {pictured ? (
        <span className="pk-pic" aria-hidden="true">
          {p.picture ? (
            <picture>
              {p.picture.srcSetAvif ? (
                <source type="image/avif" srcSet={p.picture.srcSetAvif} sizes="220px" />
              ) : null}
              {p.picture.srcSetWebp ? (
                <source type="image/webp" srcSet={p.picture.srcSetWebp} sizes="220px" />
              ) : null}
              <img src={p.picture.url} alt="" loading="lazy" decoding="async" />
            </picture>
          ) : null}
        </span>
      ) : null}
      <PackageBadge p={p} />
      <span className="prow-ck" aria-hidden="true">
        {on ? <Icon name="check" size={13} stroke={3} /> : null}
      </span>
      <span className="pk-body">
        <b className="prow-name">{p.name}</b>
        <PackageChips p={p} />
        {!sellable ? <small className="why">{t('act_pkg_unavailable')}</small> : null}
        <span className="prow-price">
          <PackagePrice p={p} />
          {isPriced(p) && !twoPrices ? <small className="punit">{perLabel(t, p)}</small> : null}
        </span>
      </span>
    </button>
  )
}

/** The first two condition chips of a package, then how many more there are. */
function PackageChips({ p }: { p: BookingPackage }) {
  const t = useTranslations()
  const chips = cardChips(p, perLabel(t, p))
  const shown = chips.slice(0, 2)
  if (shown.length === 0) return null
  return (
    <span className="prow-chips">
      {shown.map((line) => (
        <span key={line}>{line}</span>
      ))}
      {chips.length > shown.length ? <span dir="ltr">+{chips.length - shown.length}</span> : null}
    </span>
  )
}

/** The only ordinary package of an activity: a full-width row. */
function PlainRow({
  p,
  on,
  onPick,
}: {
  p: BookingPackage
  on: boolean
  onPick: (target: HTMLElement) => void
}) {
  const t = useTranslations()
  const sellable = p.available && isPriced(p)
  const twoPrices = p.pricing === 'per_couple' && p.singlePriceMinor !== null
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={!sellable}
      className={`prow${on ? ' on' : ''}${sellable ? '' : ' off'}`}
      onClick={(event) => onPick(event.currentTarget)}
    >
      <PackageBadge p={p} />
      <span className="prow-ck" aria-hidden="true">
        {on ? <Icon name="check" size={13} stroke={3} /> : null}
      </span>
      <span className="prow-txt">
        <b className="prow-name">{p.name}</b>
        {p.tagline ? <small className="prow-tag">{p.tagline}</small> : null}
        <PackageChips p={p} />
        {!sellable ? <small className="why">{t('act_pkg_unavailable')}</small> : null}
      </span>
      <span className="prow-price">
        <PackagePrice p={p} />
        {isPriced(p) && !twoPrices ? <small className="punit">{perLabel(t, p)}</small> : null}
      </span>
    </button>
  )
}

/** What the chosen package includes and does not: its own lists, the activity's general lines, its extras. */
function chosenLists(data: BookingData, pkgInfo: BookingPackage | null, pkg: string | null) {
  const { included, excluded } = data.info
  const only = (lines: readonly ScopedLine[]) =>
    lines.filter((l) => l.pkg !== null && l.pkg === pkg).map((l) => l.text)
  const general = (lines: readonly ScopedLine[]) =>
    lines.filter((l) => l.pkg === null).map((l) => l.text)
  // The package's own inclusions (never its condition chips), the lines tied
  // to it, then the extras it contains — each thing once, however it was typed.
  const own = pkgInfo ? pkgInfo.includes : []
  const typed = [
    ...new Set([
      ...own,
      // The activity's general lines hold for every package.
      ...withoutRepeats(general(included), own),
      ...only(included),
    ]),
  ]
  return {
    includes: [
      ...typed,
      ...withoutRepeats(
        packageExtras(data, pkgInfo).included.map((a) => a.name),
        typed,
      ),
    ],
    excludes: [
      ...new Set([
        ...(pkgInfo && pkgInfo.excludes.length > 0 ? pkgInfo.excludes : general(excluded)),
        ...only(excluded),
      ]),
    ],
  }
}

/**
 * The chosen package's details, right under the cards on every screen (owner,
 * Dec 2026): a tap on a package changes this panel, with one short tab per
 * question — what it includes, what it does not, more about it, the prices.
 * Every tab is in the page (hidden), so nothing is lost to search engines.
 */
function ChosenPackage() {
  const t = useTranslations()
  const uid = useId()
  const { data, state, pkgInfo: p } = useBooking()
  const [tab, setTab] = useState('inc')
  const panelRef = useRef<HTMLElement>(null)
  useFabAside(panelRef)
  if (!p) return null

  const { includes, excludes } = chosenLists(data, p, state.pkg)
  const chips = cardChips(p, perLabel(t, p))
  // A package with no inclusions typed falls back to its features.
  const checks = includes.length > 0 ? includes : [...new Set(p.features)]
  const list = (items: readonly string[], icon: IconName) => (
    <ul className="pk-list">
      {items.map((line) => (
        <li key={line}>
          <Icon name={icon} size={16} stroke={2.4} />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  )
  const hasMore =
    p.description !== null || p.highlights.length + p.details.length + p.notes.length > 0
  const tabs: { key: string; label: string; body: ReactNode }[] = [
    ...(checks.length + chips.length + p.includedActivities.length > 0
      ? [
          {
            key: 'inc',
            label: t('act_pkg_tab_inc'),
            body: (
              <>
                {chips.length > 0 ? <div className="pk-key">{list(chips, 'check')}</div> : null}
                {list(checks, 'check')}
                {p.includedActivities.length > 0 ? (
                  <>
                    <b className="pk-sub">{t('act_detail_included_acts')}</b>
                    <IncludedList items={p.includedActivities} />
                  </>
                ) : null}
              </>
            ),
          },
        ]
      : []),
    ...(excludes.length > 0
      ? [{ key: 'exc', label: t('act_pkg_tab_exc'), body: list(excludes, 'cross') }]
      : []),
    ...(hasMore
      ? [
          {
            key: 'more',
            label: t('act_sec_details'),
            body: (
              <>
                {p.description ? <p className="pk-text">{p.description}</p> : null}
                {p.highlights.length > 0 ? list(p.highlights, 'sparkle') : null}
                {p.details.length > 0 ? list(p.details, 'check') : null}
                {p.notes.length > 0 ? (
                  <>
                    <b className="pk-sub">{t('act_box_notes')}</b>
                    {list(p.notes, 'info')}
                  </>
                ) : null}
              </>
            ),
          },
        ]
      : []),
    { key: 'price', label: t('act_pkg_tab_price'), body: <ChosenPrices p={p} /> },
  ]
  const active = tabs.find((item) => item.key === tab) ?? tabs[0]
  return (
    <section
      ref={panelRef}
      className={`pk-panel${isShowcase(p) ? '' : ' under-rail'}`}
      aria-labelledby={`${uid}-h`}
      id="pkg-detail"
    >
      {/* Keyed inside the section: the floating buttons watch the section itself. */}
      <div key={p.id} className="pk-in">
        <div className="pk-head">
          <div>
            <h3 id={`${uid}-h`}>{p.name}</h3>
            {p.tagline || p.duration ? (
              <small>{[p.tagline, p.duration].filter(Boolean).join(' · ')}</small>
            ) : null}
          </div>
          <PackagePrice p={p} />
        </div>
        <div className="pk-tabs" role="tablist" aria-labelledby={`${uid}-h`}>
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`${uid}-t-${item.key}`}
              aria-selected={item === active}
              aria-controls={`${uid}-p-${item.key}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {/*
         * All tabs share one cell, so the panel is as tall as its tallest tab
         * and switching «includes / excludes / prices» never moves the page
         * (owner, 27 Dec 2026: «they go up and down»). The others are
         * invisible and inert, not removed.
         */}
        <div className="pk-panes">
          {tabs.map((item) => (
            <div
              key={item.key}
              role="tabpanel"
              id={`${uid}-p-${item.key}`}
              aria-labelledby={`${uid}-t-${item.key}`}
              className={item === active ? 'pk-tabpanel is-on' : 'pk-tabpanel'}
              aria-hidden={item === active ? undefined : true}
              inert={item !== active}
            >
              {item.body}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/** The prices of the chosen package by who pays, its price rule and the cancellation line. */
function ChosenPrices({ p }: { p: BookingPackage }) {
  const t = useTranslations()
  const { data, childMode, money } = useBooking()
  const ages = data.childAges
  const named = ages !== null && ages.explicit !== false
  const cells: { label: string; value: ReactNode }[] = []
  if (childMode && ages && p.childPriceMinor !== null) {
    cells.push(
      { label: adultsLabel(t, ages), value: money(p.priceMinor) },
      {
        label: named
          ? t('act_s_children', { min: ages.min, max: ages.max })
          : t('act_s_children_plain'),
        value: money(p.childPriceMinor),
      },
    )
    if (ages.min > 0) {
      cells.push({
        label: named ? t('act_s_infants', { min: ages.min }) : t('act_s_infants_plain'),
        value: t('act_infants_free'),
      })
    }
  } else if (p.pricing === 'per_couple' && p.singlePriceMinor !== null) {
    cells.push(
      { label: t('act_one_person'), value: money(p.singlePriceMinor) },
      { label: t('act_two_people'), value: money(p.priceMinor) },
    )
  } else if (isPriced(p)) {
    cells.push({ label: perLabel(t, p), value: money(p.priceMinor) })
  }
  return (
    <>
      <dl className="pk-prices">
        {cells.map((cell) => (
          <div key={cell.label}>
            <dt>{cell.label}</dt>
            <dd>{cell.value}</dd>
          </div>
        ))}
      </dl>
      {p.pricing === 'per_group' ? (
        <p className="pk-text">{t('act_ppl_note_group', { n: p.groupMax ?? capFor(p, data) })}</p>
      ) : null}
      {childMode && !named ? <p className="pk-text">{t('act_ages_note')}</p> : null}
      <CancelLine />
    </>
  )
}

/** Free cancellation, or the first line of the activity's own rule. */
function CancelLine() {
  const t = useTranslations()
  const { info } = useBooking().data
  if (info.freeCancellationHours !== null) {
    return (
      <p className="ppanel-cancel ok">
        <Icon name="shield" size={16} />
        <span>{t('act_detail_free_cancel', { n: info.freeCancellationHours })}</span>
      </p>
    )
  }
  if (!info.cancelShort) return null
  return (
    <p className="ppanel-cancel">
      <Icon name="shield" size={16} />
      <span>
        <b>{t('act_spec_cancel')}:</b> {info.cancelShort}{' '}
        <a className="link" href="#acc-cancel">
          {t('act_cancel_read')}
        </a>
      </span>
    </p>
  )
}

/**
 * A package with photos of its own is a showcase (owner, Dec 2026: the First
 * Class yacht inside the Nusa Penida tour must stand out from the ordinary
 * packages): a full-width card with its cover photo, at the top of the list.
 * With the dark («ink») ribbon it takes the night-and-gold look.
 */
function isShowcase(p: BookingPackage): boolean {
  return p.gallery.length > 0
}

function ShowcaseRow({
  p,
  on,
  chips,
  onPick,
}: {
  p: BookingPackage
  on: boolean
  chips: string[]
  onPick: (target: HTMLElement) => void
}) {
  const t = useTranslations()
  const sellable = p.available && isPriced(p)
  const twoPrices = p.pricing === 'per_couple' && p.singlePriceMinor !== null
  const cover = p.gallery[0]
  const label = p.badge?.label ?? (p.popular ? t('act_pkg_popular') : null)
  const lux = p.badge?.color === 'ink'
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={!sellable}
      className={`prow prow-show${lux ? ' lux' : ''}${on ? ' on' : ''}${sellable ? '' : ' off'}`}
      onClick={(event) => onPick(event.currentTarget)}
    >
      {cover ? (
        <span className="show-media" aria-hidden="true">
          <picture>
            {cover.srcSetAvif ? (
              <source
                type="image/avif"
                srcSet={cover.srcSetAvif}
                sizes="(max-width: 1023px) 100vw, 360px"
              />
            ) : null}
            {cover.srcSetWebp ? (
              <source
                type="image/webp"
                srcSet={cover.srcSetWebp}
                sizes="(max-width: 1023px) 100vw, 360px"
              />
            ) : null}
            <img src={cover.url} alt="" loading="lazy" decoding="async" />
          </picture>
          {p.gallery.length > 1 ? (
            <span className="show-count">
              <Icon name="camera" size={13} /> {p.gallery.length}
            </span>
          ) : null}
        </span>
      ) : null}
      <span className="show-body">
        <span className="show-top">
          {label ? (
            <span className="show-badge">
              <Icon name="gem" size={13} /> {label}
            </span>
          ) : null}
          <span className="prow-ck" aria-hidden="true">
            {on ? <Icon name="check" size={13} stroke={3} /> : null}
          </span>
        </span>
        <b className="prow-name">{p.name}</b>
        {p.tagline ? <small className="prow-tag">{p.tagline}</small> : null}
        {chips.length > 0 ? (
          <span className="show-chips">
            {chips.slice(0, 4).map((line) => (
              <span key={line}>
                <Icon name="sparkle" size={12} /> {line}
              </span>
            ))}
          </span>
        ) : null}
        {!sellable ? <small className="why">{t('act_pkg_unavailable')}</small> : null}
        <span className="show-foot">
          <span className="prow-price">
            <PackagePrice p={p} />
            {isPriced(p) && !twoPrices ? <small className="punit">{perLabel(t, p)}</small> : null}
          </span>
          {sellable ? (
            <span className="show-cta">
              {on ? (
                <>
                  <Icon name="check" size={14} stroke={3} /> {t('act_pkg_show_on')}
                </>
              ) : (
                t('act_pkg_show_pick')
              )}
            </span>
          ) : null}
        </span>
      </span>
    </button>
  )
}

/** Open days shown as chips before «All dates» (the full calendar). */
const DATE_CHIPS = 6

/**
 * The next open days as chips above the packages (owner's Klook reference,
 * Dec 2026): weekday over «5 December», the month written out. «All dates»
 * goes to the calendar of the booking form; both set the same date.
 */
export function DateChips() {
  const t = useTranslations()
  const locale = useLocale() as Locale
  const b = useBooking()
  const { data, state } = b
  const win = bookingWindow(data)
  const rules = b.rules
  const days: string[] = []
  for (let i = 0; i < 120 && days.length < DATE_CHIPS; i++) {
    const day = addDays(b.today, i)
    const open =
      (data.timeSlots.length > 0
        ? data.timeSlots.some((slot) => isBookableAt(day, slot, win))
        : isBookableAt(day, '00:00', win)) &&
      !(rules !== null && isDayUnavailable(rules, day, data.timeSlots))
    if (open) days.push(day)
  }
  if (days.length === 0) return null
  const intlLocale = locale === 'ar' ? 'ar-EG-u-nu-latn' : locale
  const fmt = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(intlLocale, { ...options, timeZone: 'UTC' }).format(
      new Date(`${value}T00:00:00Z`),
    )
  const first = days[0] ?? null
  return (
    <div className="dchips-wrap">
      <p className="a4-lbl" id="dchips-label">
        {t('act_s_date')}
      </p>
      <div className="dchips" role="group" aria-labelledby="dchips-label" suppressHydrationWarning>
        {days.map((day) => (
          <button
            key={day}
            type="button"
            className="dchip"
            aria-pressed={state.date === day}
            onClick={() => b.setDate(day)}
          >
            <small>{fmt(day, { weekday: 'long' })}</small>
            <b>{fmt(day, { day: 'numeric', month: 'long' })}</b>
          </button>
        ))}
        <button
          type="button"
          className="dchip dchip-all"
          aria-pressed={state.date !== null && !days.includes(state.date)}
          onClick={() =>
            document.getElementById(STEP_ID.date)?.scrollIntoView({
              behavior: reducedMotion() ? 'auto' : 'smooth',
              block: 'center',
            })
          }
        >
          <Icon name="cal" size={17} />
          <b>
            {state.date !== null && !days.includes(state.date)
              ? fmt(state.date, { day: 'numeric', month: 'long' })
              : t('act_all_dates')}
          </b>
        </button>
      </div>
      {first ? (
        <p className="a4-hint" suppressHydrationWarning>
          <Icon name="info" size={15} />{' '}
          {t('act_earliest', { date: fmt(first, { day: 'numeric', month: 'long' }) })}
        </p>
      ) : null}
    </div>
  )
}

/**
 * The comparison table. It scrolls sideways inside its own box (the page
 * never grows wider than the screen) with the feature column pinned, so on a
 * phone every tick is still read against its feature.
 */
function CompareTable({
  rows,
  ref,
}: {
  rows: ReturnType<typeof compareRows>
  ref: React.Ref<HTMLDivElement>
}) {
  const t = useTranslations()
  const { data, money, state } = useBooking()
  const differs = rows.some((row) => row.differs)
  return (
    <div
      id="act-cmp"
      ref={ref}
      className="cmp-box"
      tabIndex={-1}
      role="region"
      aria-label={t('act_pkgs_compare')}
    >
      <div className="cmp-wrap" tabIndex={0} role="group" aria-label={t('act_cmp_scroll')}>
        <table className="cmp">
          <thead>
            <tr>
              <th scope="col">{t('act_cmp_feature')}</th>
              {data.packages.map((p) => (
                <th key={p.id} scope="col" className={state.pkg === p.id ? 'on' : undefined}>
                  <span className="cmp-name">{p.name}</span>
                  {isPriced(p) ? (
                    <span className="num cmp-price" dir="ltr">
                      {money(p.priceMinor)}
                    </span>
                  ) : (
                    <span className="cmp-price cmp-ask">{t('act_price_on_request')}</span>
                  )}
                  {!p.available || !isPriced(p) ? (
                    <small className="cmp-off">{t('act_pkg_unavailable')}</small>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.differs ? 'diff' : undefined}>
                <th scope="row">{row.label}</th>
                {row.has.map((yes, i) => (
                  <td key={data.packages[i]?.id ?? i} className={yes ? 'y' : 'n'}>
                    <Icon name={yes ? 'check' : 'minus'} size={18} stroke={2.4} />
                    <span className="sr-only">
                      {yes ? t('act_included') : t('act_not_included')}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">{t('act_cmp_pricing')}</th>
              {data.packages.map((p) => (
                <td key={p.id}>{isPriced(p) ? perLabel(t, p) : '—'}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <small className="muted cmp-hint">
        {differs ? `${t('act_cmp_hint')} ` : ''}
        <span className="cmp-swipe">{t('act_cmp_swipe')}</span>
      </small>
    </div>
  )
}

function IncludedList({ items }: { items: BookingIncluded[] }) {
  const t = useTranslations()
  return (
    <ul className="tincl">
      {items.map((a) => (
        <li key={a.id}>
          <Icon name="ticket" size={16} />
          <span>
            <Link href={a.href} className="link">
              {a.name}
            </Link>
            <small className="muted">
              {a.timing === 'own_slot' && a.timeSlots.length > 0
                ? t('act_inc_own_time')
                : t('act_inc_same_time')}
              {a.duration ? ` · ${a.duration}` : ''}
            </small>
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * The page gallery. A package with photos of its own takes the gallery over
 * while it is chosen (its boat, its restaurant…); any other package shows the
 * activity's photos and video. Remounted on the switch so it opens on the
 * package's first photo.
 */
export function PackageGallery({
  images,
  mobileHero = null,
  video = null,
}: {
  images: GalleryImage[]
  mobileHero?: GalleryImage | null
  video?: GalleryVideo | null
}) {
  const { pkgInfo } = useBooking()
  const own = pkgInfo && pkgInfo.gallery.length > 0 ? pkgInfo : null
  if (own) return <Gallery key={own.id} images={own.gallery} />
  return <Gallery key="activity" images={images} mobileHero={mobileHero} video={video} />
}

/**
 * An activity sold without packages: its own price, the party stepper and the
 * cancellation line. `spot="after"` is the phone copy under the booking form,
 * without the stepper and «Book now», which the form right above already has;
 * the other copy shows on wide screens only (CSS). With packages, the chosen
 * one is explained by <ChosenPackage>.
 */
export function PackagePanel({ spot = 'pick' }: { spot?: 'pick' | 'after' }) {
  const after = spot === 'after'
  const hid = after ? 'ppanel-h-after' : 'ppanel-h'
  const t = useTranslations()
  const { data, money, moneyText } = useBooking()
  const panelRef = useRef<HTMLElement>(null)
  useFabAside(panelRef)
  return (
    <section
      ref={panelRef}
      className={`ppanel ppanel-${spot}`}
      aria-labelledby={hid}
      id={after ? 'pkg-info' : 'pkg-detail'}
    >
      <h3 id={hid} className="ppanel-h">
        {t('act_base_line')}
      </h3>
      {!after && data.bookable ? (
        <div className="ppanel-qty">
          <span>
            <b>{t('act_qty_people')}</b>
            {data.basePriceMinor > 0 ? (
              <small className="muted">
                {t('act_ppl_note_person', { price: moneyText(data.basePriceMinor) })}
              </small>
            ) : null}
          </span>
          <PartyStepper size="sm" />
        </div>
      ) : null}
      {data.basePriceMinor > 0 ? (
        <p className="pprice">
          <b className="price" dir="ltr">
            {money(data.basePriceMinor)}
          </b>
        </p>
      ) : null}
      <CancelLine />
      {!after && data.bookable ? (
        <a
          className="btn btn-primary btn-block ppanel-book"
          href="#book"
          onClick={(event) => {
            event.preventDefault()
            document.getElementById('bk-form')?.scrollIntoView({
              behavior: reducedMotion() ? 'auto' : 'smooth',
              block: 'start',
            })
          }}
        >
          {t('act_book_now')}
        </a>
      ) : null}
    </section>
  )
}

/**
 * تشمل الباقة / لا تشمل الباقة / مناسبة لـ / ملاحظات مهمة — for the chosen
 * package: its own lists (or the activity's general lines when it has none),
 * plus the activity lines the Studio tied to this package. The first two are
 * in the package's own panel (<ChosenPackage>) when the activity has packages,
 * so they are not said twice.
 */
export function InfoBoxes() {
  const t = useTranslations()
  const { data, pkgInfo, state } = useBooking()
  const info = data.info
  const { includes, excludes } = pkgInfo
    ? { includes: [], excludes: [] }
    : chosenLists(data, null, state.pkg)
  const notes = [
    ...new Set([...(pkgInfo?.notes ?? []), ...forPackage(info.importantNotes, state.pkg)]),
  ]
  const boxes: { key: string; title: string; items: string[]; icon: IconName; tone: string }[] = [
    { key: 'inc', title: t('act_box_inc'), items: includes, icon: 'check', tone: 'ok' },
    { key: 'exc', title: t('act_box_exc'), items: excludes, icon: 'cross', tone: 'no' },
    {
      key: 'suit',
      title: t('act_box_suits'),
      items: forPackage(info.suitableFor, state.pkg),
      icon: 'heart',
      tone: 'info',
    },
    { key: 'notes', title: t('act_box_notes'), items: notes, icon: 'bell', tone: 'warn' },
  ]
  const shown = boxes.filter((box) => box.items.length > 0)
  if (shown.length === 0) return null
  // Owner, Dec 2026: «تشمل الباقة» stays open (its start, then «عرض المزيد»);
  // the other lists fold away like the rows under them.
  const [first, ...rest] = shown[0]?.key === 'inc' ? shown : [null, ...shown]
  const icon = (box: (typeof boxes)[number]): IconName =>
    box.key === 'suit' ? 'users' : box.key === 'notes' ? 'alert' : box.icon
  return (
    <>
      {first ? (
        <div className="iboxes4 n1">
          <div className={`panel ibox4 ibox-${first.tone}`}>
            <b className="ibox-h">
              <span className="ibox-ico" aria-hidden="true">
                <Icon name={icon(first)} size={18} />
              </span>{' '}
              {first.title}
            </b>
            <SeeMore height={128}>
              <ul className="ibox-cols">
                {first.items.map((line) => (
                  <li key={line}>
                    <BrandIcon name="check" size={17} />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </SeeMore>
          </div>
        </div>
      ) : null}
      {rest.length > 0 ? (
        <div className="a4-folds a4-folds-info">
          {rest.map((box) =>
            box ? (
              <details key={box.key} className={`a4-fold ibox-fold ibox-${box.tone}`}>
                <summary>
                  <span className="a4-ic" aria-hidden="true">
                    <Icon name={icon(box)} size={17} />
                  </span>
                  {box.title}
                </summary>
                <div className="a4-fold-body">
                  <ul className="clist">
                    {box.items.map((line) => (
                      <li key={line}>
                        <Icon name={box.icon} size={15} stroke={2.4} />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            ) : null,
          )}
        </div>
      ) : null}
    </>
  )
}

/**
 * Optional extras as cards with a + button (same picks as the booking box):
 * only those that can be booked with the chosen package.
 */
export function AddonStrip() {
  const t = useTranslations()
  const b = useBooking()
  const { data, state, money } = b
  if (data.addons.length === 0 || !data.bookable) return null
  const selected = new Set(Object.keys(state.addons))
  const byId = new Map(data.addons.map((a) => [a.id, a]))
  const rows = data.addons
    .map((a) => {
      const rule = addonRules({ ...data, addons: [a] })[0]
      const st = rule ? addonState(rule, b.pkg, selected) : ({ kind: 'unavailable' } as const)
      return { a, st }
    })
    .filter(
      ({ st }) =>
        st.kind !== 'not_for_package' && st.kind !== 'unavailable' && st.kind !== 'included',
    )
  if (rows.length === 0) return null
  return (
    <section className="panel addsec" aria-labelledby="addsec-h">
      <div className="sec-head">
        <span className="sec-ico" aria-hidden="true">
          <Icon name="box" size={20} />
        </span>
        <div className="stack" style={{ gap: 2 }}>
          <h2 id="addsec-h" className="h3">
            {t('act_addons_t')}
          </h2>
          <p className="muted">{t('act_addons_sub')}</p>
        </div>
      </div>
      <div className="astrip2" role="list">
        {rows.map(({ a, st }) => {
          const included = st.kind === 'included'
          const required = st.kind === 'required'
          const on = included || required || state.addons[a.id] !== undefined
          const locked = st.kind !== 'selectable'
          const qty = state.addons[a.id]
          const why =
            st.kind === 'incompatible'
              ? t('act_addon_incompatible', { name: byId.get(st.withAddonId)?.name ?? '' })
              : st.kind === 'requires'
                ? t('act_addon_requires', { name: byId.get(st.requiresAddonId)?.name ?? '' })
                : required
                  ? t('act_addon_required')
                  : null
          return (
            <div key={a.id} role="listitem" className={`acard2${on ? ' on' : ''}`}>
              {a.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- CMS media, already-sized derivative
                <img src={a.imageUrl} alt="" loading="lazy" decoding="async" />
              ) : (
                <span className="acard-ph" aria-hidden="true">
                  <Icon name="sparkle" size={22} />
                </span>
              )}
              <span className="acard-txt">
                <b>{a.name}</b>
                <span className="price" dir="ltr">
                  {included ? t('act_included') : money(a.priceMinor)}
                </span>
                <small className="muted">{a.unitLabel ?? perAddon(t, a)}</small>
                {why ? <small className="why">{why}</small> : null}
              </span>
              {on && qty !== undefined && addonHasQty(a.pricing) ? (
                <Stepper
                  size="sm"
                  value={qty}
                  onChange={(value) => b.setAddonQty(a.id, value)}
                  min={1}
                  max={addonMaxQty(a)}
                  label={a.name}
                  decreaseLabel={t('c_qty_dec')}
                  increaseLabel={t('c_qty_inc')}
                />
              ) : null}
              <button
                type="button"
                className={on ? 'icon-btn acard-btn on' : 'icon-btn acard-btn'}
                aria-pressed={on}
                aria-label={
                  on
                    ? t('act_addon_remove', { name: a.name })
                    : t('act_addon_add', { name: a.name })
                }
                disabled={locked && !(st.kind === 'incompatible' && on)}
                onClick={() => b.toggleAddon(a.id, !on)}
              >
                <Icon name={on ? 'check' : 'plus'} size={18} stroke={2.4} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/**
 * An extra's name as a short title and a note: «Glass boat (per boat: 2 adults
 * + 2 children)» reads as the title with the bracket in small print under it.
 */
function addonTitle(name: string): { title: string; note: string | null } {
  const match = /^(.{3,}?)\s*[(（]([^()（）]{12,})[)）]\s*$/.exec(name)
  if (!match || !match[1] || !match[2]) return { title: name, note: null }
  return { title: match[1].trim(), note: match[2].trim() }
}

/**
 * A total as its priced rows (list unit × qty): each unit is rounded up in
 * the visitor's currency before it is multiplied, so the total equals the
 * rows ($50, as the package says — not the $51 of the 188 ر.س charged).
 * None when the rows do not add up to the total (the plain total then).
 */
function totalParts(price: {
  totalMinor: number
  lines: readonly PriceLine[]
}): [number, number][] | undefined {
  const rows = price.lines.filter((l) => l.totalMinor > 0)
  const sum = rows.reduce((s, l) => s + l.totalMinor, 0)
  if (sum !== price.totalMinor || rows.some((l) => l.unitMinor * l.quantity !== l.totalMinor)) {
    return undefined
  }
  return rows.map((l) => [lineUnit(l), l.quantity])
}

/** The unit a line is shown from: its list price, before whole-riyal rounding. */
function lineUnit(line: PriceLine): number {
  return line.listUnitMinor ?? line.unitMinor
}

/** A line the package already contains: listed, never priced. */
function isFreeInclusion(line: { included?: boolean; totalMinor: number }): boolean {
  return line.included === true && line.totalMinor === 0
}

/** How an add-on is charged, for its card and the booking box. */
function perAddon(t: ReturnType<typeof useTranslations>, a: BookingAddon): string {
  switch (a.pricing) {
    case 'per_person':
      return t('act_addon_pp')
    case 'per_qty':
      return t('act_addon_unit')
    case 'per_hour':
      return t('act_addon_hour')
    case 'tiered': {
      const best = a.priceTiers.reduce<number>(
        (low, tier) => Math.min(low, addonUnitPriceMinor(a, tier.minQty)),
        a.priceMinor,
      )
      return best < a.priceMinor ? t('act_addon_tiered') : t('act_addon_unit')
    }
    default:
      return t('act_addon_booking')
  }
}

// ---------------------------------------------------------------------------
// Booking box (aside)
// ---------------------------------------------------------------------------

function StepError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null
  return (
    <span className="err" id={id} role="alert">
      <Icon name="alert" size={16} /> {message}
    </span>
  )
}

export function BookingBox() {
  const t = useTranslations()
  const locale = useLocale() as Locale
  const uid = useId()
  const b = useBooking()
  const { data, state, errors, price, money, moneyText, pkgInfo } = b
  // The form needs the whole width of a phone: the floating chat buttons step
  // aside while it is on screen (it has its own «questions? contact us» link).
  const formRef = useRef<HTMLFormElement>(null)
  useFabAside(formRef, data.bookable)

  // Western digits, as prices and steppers use (never «١٦ نوفمبر» beside «2026»).
  const intlLocale = locale === 'ar' ? 'ar-EG-u-nu-latn' : locale
  const fmtDate = (value: string) =>
    new Intl.DateTimeFormat(intlLocale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${value}T00:00:00Z`),
    )

  // The «from» price heads the box: the same package the cards print.
  const from = data.from

  const rules = b.rules
  const win = bookingWindow(data)
  const slotOpen = (slot: string) => !state.date || isBookableAt(state.date, slot, win)
  /** Places for this departure on the chosen date (phase 2). */
  const slotPlaces = (slot: string) =>
    rules && state.date ? checkAvailability(rules, state.date, slot, state.people) : null
  const dayUnavailable = (day: string) =>
    (data.timeSlots.length > 0
      ? data.timeSlots.every((slot) => !isBookableAt(day, slot, win))
      : !isBookableAt(day, '00:00', win)) ||
    (rules !== null && isDayUnavailable(rules, day, data.timeSlots))

  // «أقرب موعد متاح»: the first day the notice rules leave open (Bali calendar).
  const firstOpen = (() => {
    for (let i = 0; i < 400; i++) {
      const day = addDays(b.today, i)
      const open =
        data.timeSlots.length > 0
          ? data.timeSlots.some((slot) => isBookableAt(day, slot, win))
          : isBookableAt(day, '00:00', win)
      if (open) return day
    }
    return null
  })()

  const vehicle = data.vehicles.find(
    (v) => v.vehicleClass === price.vehicleClass && v.currency === data.currency,
  )
  const days = state.date ? driverDays(data.multiDay, state.date, state.endDate) : 1

  let n = 0
  const step = () => ++n
  const hasPackages = data.packages.length > 0

  const addonById = new Map(data.addons.map((a) => [a.id, a]))
  const includedById = new Map((pkgInfo?.includedActivities ?? []).map((a) => [a.id, a]))
  const lineLabel = (line: (typeof price.lines)[number]) => {
    if (line.kind === 'package') {
      const name = pkgInfo?.name ?? t('act_base_line')
      return pkgInfo?.pricing === 'per_group'
        ? t('act_line_groups', { name, n: line.quantity })
        : pkgInfo?.pricing === 'per_couple'
          ? t('act_line_couples', { name, n: line.quantity })
          : t('act_line_people', { name, n: line.quantity })
    }
    if (line.kind === 'single') {
      return t('act_line_single', { name: pkgInfo?.name ?? t('act_base_line') })
    }
    if (line.kind === 'child') {
      return t('act_line_children', { name: pkgInfo?.name ?? t('act_base_line'), n: line.quantity })
    }
    if (line.kind === 'included') {
      const name = (line.refId ? includedById.get(line.refId)?.name : undefined) ?? ''
      return `${t('act_line_included', { name })}${line.time ? ` · ${line.time}` : ''}`
    }
    if (line.kind === 'driver') {
      return t('act_line_driver', { vehicle: vehicle?.label ?? '', n: line.quantity })
    }
    if (line.kind === 'transport') {
      const car = data.transport?.cars.find((c) => c.id === line.refId)
      const name = `${line.quantity > 1 ? `${line.quantity} × ` : ''}${car?.name ?? ''}`
      return line.hours
        ? t('act_line_transport_hours', { car: name, n: line.hours })
        : t('act_line_transport', { car: name })
    }
    const addon = line.refId ? addonById.get(line.refId) : undefined
    const name = addon?.name ?? ''
    if (line.included) return `${name} · ${t('act_included')}`
    return line.quantity > 1 ? `${name} (${line.quantity} × ${moneyText(lineUnit(line))})` : name
  }

  const selected = new Set(Object.keys(state.addons))
  // Add-ons the chosen package already includes are not offered again.
  const { offered, included: inPackage } = packageExtras(data, pkgInfo)
  const ownSlots = ownSlotIncluded(pkgInfo)

  if (!data.bookable) return <UnavailableBox />

  return (
    <form
      ref={formRef}
      className="panel bk"
      id="bk-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        b.submit('book')
      }}
      aria-labelledby={`${uid}-h`}
    >
      <div className="bk-head">
        <span id={`${uid}-h`}>{t('act_from')}</span>
        {/* L8: price before its unit, so the text reads "From US$22 per person". */}
        <span className="bk-price">
          <b className="price" dir="ltr">
            {money(from?.priceMinor ?? data.basePriceMinor)}
          </b>
          <small>{from ? perLabel(t, from) : t('act_per_person')}</small>
        </span>
      </div>

      <div className="bk-body">
        {hasPackages ? (
          <div className={`bstep ok${errors.package ? ' has-error' : ''}`} id={STEP_ID.package}>
            <label className="lbl" htmlFor={`${uid}-pkg`}>
              <span className="n">{step()}</span>
              {t('act_s_package')}
            </label>
            <select
              id={`${uid}-pkg`}
              className="select"
              value={state.pkg ?? ''}
              onChange={(event) => b.setPackage(event.target.value)}
            >
              {data.packages.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.available || !isPriced(p)}>
                  {`${isShowcase(p) ? '✦ ' : ''}${p.name} — ${
                    isPriced(p)
                      ? `${moneyText(p.priceMinor)} ${perLabel(t, p)}`
                      : t('act_price_on_request')
                  }`}
                </option>
              ))}
            </select>
            {/* The closed <select> cuts «name — price unit» on a 320px phone
                (the price was left as «6.67 —»): the chosen package's price
                is repeated in full under it. */}
            {(() => {
              const chosen = data.packages.find((p) => p.id === state.pkg)
              return chosen && isPriced(chosen) ? (
                <p className="bk-pkg-price">
                  <b className="price" dir="ltr">
                    {money(chosen.priceMinor)}
                  </b>{' '}
                  <small>{perLabel(t, chosen)}</small>
                </p>
              ) : null
            })()}
            <StepError id={`${uid}-pkg-err`} message={errors.package} />
          </div>
        ) : null}

        <div
          className={`bstep${state.date && (!data.multiDay || state.endDate) ? ' ok' : ''}${errors.date ? ' has-error' : ''}`}
          id={STEP_ID.date}
        >
          <span className="lbl">
            <span className="n">{step()}</span>
            {data.multiDay ? t('act_s_dates') : t('act_s_date')}
            {state.date ? (
              <span className="muted lbl-out">
                {state.endDate
                  ? `${fmtDate(state.date)} – ${fmtDate(state.endDate)}`
                  : fmtDate(state.date)}
              </span>
            ) : null}
          </span>
          {data.multiDay ? (
            <Calendar
              mode="range"
              today={b.today}
              value={[state.date, state.endDate]}
              onChange={b.setRange}
              isUnavailable={dayUnavailable}
              label={t('act_s_dates')}
              invalid={Boolean(errors.date)}
            />
          ) : (
            <Calendar
              mode="single"
              today={b.today}
              value={state.date}
              onChange={b.setDate}
              isUnavailable={dayUnavailable}
              label={t('act_s_date')}
              invalid={Boolean(errors.date)}
            />
          )}
          {firstOpen && firstOpen > b.today ? (
            <p className="muted earliest-note" data-testid="earliest-note" suppressHydrationWarning>
              {t('act_earliest', { date: fmtDate(firstOpen) })}
            </p>
          ) : null}
          <StepError id={`${uid}-date-err`} message={errors.date} />
        </div>

        {data.timeSlots.length > 0 ? (
          <div
            className={`bstep${state.time ? ' ok' : ''}${errors.time ? ' has-error' : ''}`}
            id={STEP_ID.time}
          >
            <span className="lbl" id={`${uid}-time`}>
              <span className="n">{step()}</span>
              {t('act_s_time')}
            </span>
            <div className="slots" role="group" aria-labelledby={`${uid}-time`}>
              {data.timeSlots.map((slot) => {
                const open = slotOpen(slot)
                const places = slotPlaces(slot)
                const shut = places !== null && !places.ok && places.remaining <= 0
                return (
                  <button
                    key={slot}
                    type="button"
                    className="slot"
                    dir="ltr"
                    aria-pressed={state.time === slot}
                    disabled={!open || shut}
                    onClick={() => b.setTime(slot)}
                  >
                    {slot}
                    {!open ? (
                      <small>{t('act_slot_closed')}</small>
                    ) : shut ? (
                      <small>{t('act_slot_full')}</small>
                    ) : places !== null && places.remaining !== null && places.remaining <= 5 ? (
                      <small>{t('act_places_left', { n: places.remaining })}</small>
                    ) : null}
                  </button>
                )
              })}
            </div>
            <StepError id={`${uid}-time-err`} message={errors.time} />
          </div>
        ) : null}

        {ownSlots.length > 0 ? (
          <div
            className={`bstep${ownSlots.every((a) => state.included[a.id]) ? ' ok' : ''}${errors.included ? ' has-error' : ''}`}
            id={STEP_ID.included}
          >
            <span className="lbl">
              <span className="n">{step()}</span>
              {t('act_s_included')}
            </span>
            {ownSlots.map((a) => (
              <div key={a.id} className="stack" style={{ gap: 6 }}>
                <small id={`${uid}-inc-${a.id}`}>
                  <b>{a.name}</b>
                </small>
                <div className="slots" role="group" aria-labelledby={`${uid}-inc-${a.id}`}>
                  {a.timeSlots.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      className="slot"
                      dir="ltr"
                      aria-pressed={state.included[a.id] === slot}
                      onClick={() => b.setIncludedTime(a.id, slot)}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <StepError id={`${uid}-inc-err`} message={errors.included} />
          </div>
        ) : null}

        <div
          className={`bstep${state.people > 0 ? ' ok' : ''}${errors.people ? ' has-error' : ''}`}
          id={STEP_ID.people}
        >
          <span className="lbl">
            <span className="n">{step()}</span>
            {couplesOnly(pkgInfo) ? t('act_qty_couples') : t('act_s_people')}
          </span>
          {b.childMode ? (
            <div className="row between" style={{ flexWrap: 'nowrap' }}>
              <small>
                <b>{adultsLabel(t, b.data.childAges)}</b>
              </small>
              <PartyStepper size="sm" />
            </div>
          ) : null}
          {b.childMode ? <ChildSteppers /> : null}
          <div className="row between" style={{ flexWrap: 'nowrap' }}>
            {b.childMode ? null : <PartyStepper />}
            <small className="muted">
              {pkgInfo?.pricing === 'per_group'
                ? t('act_ppl_note_group', { n: pkgInfo.groupMax ?? b.cap })
                : pkgInfo?.pricing === 'per_couple' && pkgInfo.singlePriceMinor !== null
                  ? t('act_ppl_note_single', {
                      single: moneyText(pkgInfo.singlePriceMinor),
                      couple: moneyText(pkgInfo.priceMinor),
                    })
                  : pkgInfo?.pricing === 'per_couple'
                    ? t('act_ppl_note_couple', { price: moneyText(pkgInfo.priceMinor) })
                    : t('act_ppl_note_person', {
                        price: moneyText(pkgInfo?.priceMinor ?? data.basePriceMinor),
                      })}
            </small>
          </div>
          <StepError id={`${uid}-ppl-err`} message={errors.people} />
        </div>

        {offered.length > 0 || inPackage.length > 0 ? (
          <div className={`bstep${errors.addons ? ' has-error' : ''}`} id={STEP_ID.addons}>
            <span className="lbl">
              <span className="n">{step()}</span>
              {t('act_s_addons')}
            </span>
            {/* Owner, Dec 2026: ten extras were the longest block of the page;
                the first ones show, the rest behind «عرض المزيد». */}
            <SeeMore height={250}>
              <div className="stack" style={{ gap: 8 }}>
                {offered.map((a) => {
                  const rule = addonRules({ ...data, addons: [a] })[0]
                  const st = rule
                    ? addonState(rule, b.pkg, selected)
                    : { kind: 'unavailable' as const }
                  const included = st.kind === 'included'
                  const locked = st.kind !== 'selectable'
                  const checked =
                    included || st.kind === 'required' || state.addons[a.id] !== undefined
                  const why =
                    st.kind === 'required'
                      ? t('act_addon_required')
                      : st.kind === 'included'
                        ? t('act_addon_included')
                        : st.kind === 'not_for_package'
                          ? t('act_addon_not_pkg')
                          : st.kind === 'unavailable'
                            ? t('act_addon_unavailable')
                            : st.kind === 'requires'
                              ? t('act_addon_requires', {
                                  name: addonById.get(st.requiresAddonId)?.name ?? '',
                                })
                              : st.kind === 'incompatible'
                                ? t('act_addon_incompatible', {
                                    name: addonById.get(st.withAddonId)?.name ?? '',
                                  })
                                : null
                  return (
                    <label
                      key={a.id}
                      className={`check addon-row${included ? ' is-included' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked}
                        onChange={(event) => b.toggleAddon(a.id, event.target.checked)}
                      />
                      <span className="addon">
                        <b>{addonTitle(a.name).title}</b>
                        {addonTitle(a.name).note ? <small>{addonTitle(a.name).note}</small> : null}
                        {a.description ? <small>{a.description}</small> : null}
                        {why ? <small className="why">{why}</small> : null}
                        {addonHasQty(a.pricing) && state.addons[a.id] !== undefined ? (
                          <span
                            className="addon-qty"
                            onClick={(event) => event.preventDefault()}
                            role="presentation"
                          >
                            <Stepper
                              size="sm"
                              value={state.addons[a.id] ?? 1}
                              onChange={(qty) => b.setAddonQty(a.id, qty)}
                              min={1}
                              max={addonMaxQty(a)}
                              label={a.name}
                              decreaseLabel={t('c_qty_dec')}
                              increaseLabel={t('c_qty_inc')}
                            />
                          </span>
                        ) : null}
                      </span>
                      {/* No «+0» beside an extra that is off sale or not priced. */}
                      {st.kind === 'unavailable' || (!included && a.priceMinor <= 0) ? null : (
                        <span className="ad-price">
                          <span dir="ltr">{included ? '—' : <>+{money(a.priceMinor)}</>}</span>
                          <br />
                          <small className="muted">{a.unitLabel ?? perAddon(t, a)}</small>
                        </span>
                      )}
                    </label>
                  )
                })}
              </div>
            </SeeMore>
            {inPackage.length > 0 ? (
              <small
                className="muted addon-in-pkg"
                data-testid="addon-in-pkg"
                style={{ display: 'block', marginTop: 8 }}
              >
                {t('act_addon_in_pkg', {
                  names: inPackage.map((a) => a.name).join(locale === 'ar' ? '، ' : ', '),
                })}
              </small>
            ) : null}
            <StepError id={`${uid}-add-err`} message={errors.addons} />
          </div>
        ) : null}

        {b.driverAvailable && vehicle ? (
          <div className={`bstep${errors.driver ? ' has-error' : ''}`} id={STEP_ID.driver}>
            <span className="lbl">
              <span className="n">{step()}</span>
              {t('act_s_driver')}
            </span>
            <label className="drv-toggle">
              <span className="switch">
                <input
                  type="checkbox"
                  checked={state.driver}
                  onChange={(event) => b.setDriver(event.target.checked)}
                />
                <span />
              </span>
              <span className="addon">
                <b>{t('act_driver_add')}</b>
                <small>
                  {data.multiDay && days > 1
                    ? t('act_driver_info_days', { vehicle: vehicle.label, n: state.people, days })
                    : t('act_driver_info', { vehicle: vehicle.label, n: state.people })}
                </small>
              </span>
              <span className="ad-price" dir="ltr">
                +{money(vehicle.dayRateMinor * days)}
              </span>
            </label>
            <StepError id={`${uid}-drv-err`} message={errors.driver} />
          </div>
        ) : null}

        <TransportStep />

        <div className="sum" aria-live="polite">
          <div className="sum-row">
            <span>{data.timeSlots.length > 0 ? t('act_sum_when') : t('act_sum_date')}</span>
            <span>
              {state.date
                ? state.endDate
                  ? `${fmtDate(state.date)} – ${fmtDate(state.endDate)}`
                  : fmtDate(state.date)
                : '—'}
              {data.timeSlots.length > 0 ? (
                <>
                  {' · '}
                  <span className="num" dir="ltr">
                    {state.time ?? '—'}
                  </span>
                </>
              ) : null}
            </span>
          </div>
          {price.lines
            .filter((line) => !isFreeInclusion(line))
            .map((line) => (
              <div className="sum-row" key={`${line.kind}-${line.refId ?? ''}`}>
                <span>{lineLabel(line)}</span>
                <span className="price" dir="ltr">
                  {money(line.totalMinor, [[lineUnit(line), line.quantity]])}
                </span>
              </div>
            ))}
          {/* What the package already contains: one line, no «0» prices. */}
          {price.lines.some(isFreeInclusion) ? (
            <div className="sum-row sum-inc">
              <span>
                {t('act_sum_in_pkg')}
                <small className="muted">
                  {price.lines
                    .filter(isFreeInclusion)
                    .map((line) =>
                      line.kind === 'included'
                        ? ((line.refId ? includedById.get(line.refId)?.name : undefined) ?? '')
                        : ((line.refId ? addonById.get(line.refId)?.name : undefined) ?? ''),
                    )
                    .filter((name) => name !== '')
                    .join(locale === 'ar' ? '، ' : ', ')}
                </small>
              </span>
              <span className="sum-inc-v">{t('act_included')}</span>
            </div>
          ) : null}
          <div className="sum-total">
            <span>{t('act_sum_total')}</span>
            <b key={b.bump} className={b.bump > 0 ? 'price bump' : 'price'} dir="ltr">
              {money(price.totalMinor, totalParts(price))}
            </b>
          </div>
          {/* What the card is charged, for a visitor browsing in another
              currency (hidden for SAR visitors: html[data-cur=SAR]). */}
          {data.currency === 'SAR' ? (
            <small className="bk-paysar">
              {t('act_sum_pay_sar')}{' '}
              <bdi className="price">{formatCatalog(price.totalMinor, 'SAR', 'SAR', locale)}</bdi>
            </small>
          ) : null}
          {price.seasonLabel ? (
            <small className="muted">{t('act_season_price', { label: price.seasonLabel })}</small>
          ) : null}
          {b.promise !== null ? (
            <small className={b.promise.instant ? 'bk-confirm ok' : 'bk-confirm'}>
              <Icon name={b.promise.instant ? 'bolt' : 'clock'} size={15} />{' '}
              {b.promise.instant
                ? t('act_confirm_instant')
                : t('act_confirm_hours', { n: b.promise.hours })}
            </small>
          ) : null}
          <small className="muted">
            {data.currency === 'SAR' ? (
              <span className="bk-sarnote">{t('act_sum_charged_sar')} · </span>
            ) : (
              <>{t('act_sum_currency', { currency: data.currency })} · </>
            )}
            {t('act_sum_note')}
          </small>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <button
            className="btn btn-primary btn-block btn-lg"
            type="submit"
            disabled={b.busy}
            aria-busy={b.busy || undefined}
          >
            {t('act_book_now')}
          </button>
          <button
            className="btn btn-ghost btn-block"
            type="button"
            disabled={b.busy}
            onClick={() => b.submit('trip')}
          >
            <Icon name={b.editing ? 'check' : 'suitcase'} size={18} />{' '}
            {b.editing ? t('trip_save_changes') : t('act_add_trip')}
          </button>
          {b.editing && <small className="muted center">{t('trip_editing_note')}</small>}
        </div>
        <Link className="muted center bk-help" href="/contact">
          <Icon name="chat" size={15} /> {t('act_questions')}
        </Link>
      </div>

      <DriverModal />
    </form>
  )
}

// ---------------------------------------------------------------------------
// Driver suggestion (confirmation before checkout)
// ---------------------------------------------------------------------------

function DriverModal() {
  const t = useTranslations()
  const titleId = useId()
  const b = useBooking()
  const vehicle = b.data.vehicles.find(
    (v) => v.vehicleClass === b.price.vehicleClass && v.currency === b.data.currency,
  )
  const days = b.state.date ? driverDays(b.data.multiDay, b.state.date, b.state.endDate) : 1
  const addRef = useRef<HTMLButtonElement>(null)
  if (!vehicle) return null
  return (
    <Modal
      open={b.modalOpen}
      onClose={b.closeModal}
      labelledBy={titleId}
      scrimClassName="modal-scrim open"
      panelClassName="modal stack drv-modal"
      initialFocus={addRef}
      showClose={false}
    >
      <span className="drv-ill" aria-hidden="true">
        <Icon name="car" size={30} />
      </span>
      <h2 className="h3" id={titleId}>
        {t('act_drv_modal_t')}
      </h2>
      <p className="muted">{t('act_drv_modal_b', { vehicle: vehicle.label })}</p>
      <div className="sum-row drv-modal-row">
        <span>
          {vehicle.label} · {t('act_days_n', { n: days })}
        </span>
        <b className="price" dir="ltr">
          +{b.money(vehicle.dayRateMinor * days)}
        </b>
      </div>
      <div className="row">
        <button
          ref={addRef}
          type="button"
          className="btn btn-primary"
          onClick={() => b.confirmDriver(true)}
        >
          {t('act_drv_modal_add')}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => b.confirmDriver(false)}>
          {t('act_drv_modal_skip')}
        </button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Mobile bottom bar
// ---------------------------------------------------------------------------

export function MobileBookBar() {
  const t = useTranslations()
  const { price, money, data, pkgInfo, state } = useBooking()
  const [show, setShow] = useState(false)

  useEffect(() => {
    const target = document.getElementById('bk-form')
    if (!target || typeof IntersectionObserver === 'undefined') return
    // The observer only fires when the form enters or leaves the screen, so
    // on its own the bar stayed hidden all the way down to the form: the
    // «scrolled past 300px» half is re-checked on scroll (full QA, Nov 2026).
    let formInView = false
    let frame = 0
    let shown = false
    const update = () => {
      frame = 0
      const next = !formInView && window.scrollY > 300
      // Only on a change: no React work on the other frames of a fling.
      if (next !== shown) {
        shown = next
        setShow(next)
      }
    }
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update)
    }
    const observer = new IntersectionObserver(([entry]) => {
      formInView = entry !== undefined && entry.isIntersecting
      update()
    })
    observer.observe(target)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
      if (frame !== 0) window.cancelAnimationFrame(frame)
    }
  }, [])

  if (!data.bookable) return null

  return (
    <div className={show ? 'mbar show' : 'mbar'} aria-hidden={!show || undefined}>
      {/* The package on its own line (cut when long), then the total with the
          party beside it: the name no longer pushes the people count off
          (owner, 21 Dec 2026). */}
      <div className="from">
        {pkgInfo ? <small className="mbar-pkg">{pkgInfo.name}</small> : null}
        <span className="mbar-line">
          <b key={price.totalMinor} className="price mbar-total" dir="ltr">
            {money(price.totalMinor, totalParts(price))}
          </b>
          <small className="mbar-n">{t('act_people_n', { n: state.people })}</small>
        </span>
      </div>
      <a
        className="btn btn-primary"
        href="#book"
        tabIndex={show ? undefined : -1}
        onClick={(event) => {
          event.preventDefault()
          document
            .getElementById('bk-form')
            ?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
        }}
      >
        {t('act_book_now')}
      </a>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Unavailable activity: a contact panel instead of the booking form
// ---------------------------------------------------------------------------

function UnavailableBox() {
  const t = useTranslations()
  const locale = useLocale()
  const { data } = useBooking()
  const wa = useWhatsappLink(t('act_unavailable_wa_msg', { name: data.name }))
  const contact = useContact()
  const uid = useId()
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Signed-in visitors: their own email / phone, filled in (the page is cached).
  useEffect(() => {
    let alive = true
    alertPrefillAction()
      .then((prefill) => {
        if (!alive) return
        setEmail((value) => value || prefill.email)
        setPhone((value) => value || prefill.phone)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await subscribeAlertAction({
        activityId: data.activityId,
        email,
        phone,
        locale,
      })
      if (result.ok) setDone(true)
      else setError(t(`act_alert_err_${result.error}`))
    } catch {
      setError(t('act_alert_err_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel bk bk-off" id="bk-form">
      <div className="bk-body">
        <span className="bk-off-ill" aria-hidden="true">
          <Icon name="info" size={26} />
        </span>
        <h2 className="h3">{t('act_unavailable_t')}</h2>
        <p className="muted">{t('act_unavailable_b')}</p>
        {done ? (
          <p className="bk-alert-ok" role="status">
            <Icon name="check" size={18} /> {t('act_alert_ok')}
          </p>
        ) : (
          <form className="stack bk-alert" style={{ gap: 10 }} onSubmit={submit} noValidate>
            <h3 className="h4" style={{ margin: 0 }}>
              <Icon name="bell" size={18} /> {t('act_alert_t')}
            </h3>
            <small className="muted">{t('act_alert_b')}</small>
            <div className="bt-field" style={{ marginBottom: 0 }}>
              <label className="bt-flabel" htmlFor={`${uid}-email`}>
                {t('act_alert_email')}
              </label>
              <input
                id={`${uid}-email`}
                className="bt-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                dir="ltr"
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="bt-field" style={{ marginBottom: 0 }}>
              <label className="bt-flabel" htmlFor={`${uid}-phone`}>
                {t('act_alert_phone')}
              </label>
              <input
                id={`${uid}-phone`}
                className="bt-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
                maxLength={24}
                placeholder="+62"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
            <small className="muted">{t('act_alert_consent')}</small>
            {error ? (
              <p className="bt-errmsg" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            ) : null}
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {t('act_alert_submit')}
            </button>
          </form>
        )}
        <small className="muted center">{t('act_alert_or_contact')}</small>
        <div className="stack" style={{ gap: 8 }}>
          {wa ? (
            <a
              className="btn btn-ghost btn-block"
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="whatsapp" size={18} /> {t('act_unavailable_wa')}
            </a>
          ) : null}
          <Link className="btn btn-ghost btn-block" href="/contact">
            <Icon name="mail" size={18} /> {t('act_unavailable_contact')}
          </Link>
          <small className="muted center" dir="ltr">
            <a href={`mailto:${contact.email}`}>{contact.email}</a>
          </small>
        </div>
      </div>
    </div>
  )
}

/** The car-with-driver icon: a car with a soft fill and orange lights (owner's pick, Dec 2026). */
function CarIcon() {
  return (
    <svg className="trn-ic" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="trn-ic-fill"
        d="M3.5 12.6a1.6 1.6 0 0 1 1.6-1.6h13.8a1.6 1.6 0 0 1 1.6 1.6v3.8a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1Z"
      />
      <path
        className="trn-ic-line"
        d="M4.5 11 6.4 6.6A2 2 0 0 1 8.2 5.4h7.6a2 2 0 0 1 1.8 1.2L19.5 11M3.5 12.6a1.6 1.6 0 0 1 1.6-1.6h13.8a1.6 1.6 0 0 1 1.6 1.6v3.8a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1ZM6 17.4v1.8M18 17.4v1.8"
      />
      <circle cx="7.4" cy="14.2" r="1" fill="#ff9000" />
      <circle cx="16.6" cy="14.2" r="1" fill="#ff9000" />
    </svg>
  )
}

type CarShape = 'standard' | 'alphard' | 'hybrid' | 'hiace' | 'classic' | 'sedan'

/** Which side view a car gets: by its Studio code, else by its seats. */
function carShape(car: Pick<BookingCar, 'key' | 'pricing' | 'capacity'>): CarShape {
  const key = car.key.toLowerCase()
  if (key.includes('classic')) return 'classic'
  // A saloon (Mercedes S400, Jan 2027): hourly like the classic, not its shape.
  if (/s400|mercedes|benz|sedan/.test(key)) return 'sedan'
  // An hourly car with no known code keeps the classic's side view.
  if (car.pricing === 'hours' && !key.includes('avanza')) return 'classic'
  if (key.includes('hiace') || car.capacity > 8) return 'hiace'
  if (key.includes('hybrid')) return 'hybrid'
  if (key.includes('alphard') || car.capacity > 5) return 'alphard'
  return 'standard'
}

const VAN_BODY =
  'M4 18v-4.4c0-1.2.8-2.2 2-2.5l4.2-1.1 3.7-4.7c.6-.8 1.6-1.3 2.6-1.3H40.4c1.4 0 2.5 1 2.6 2.4l.6 4.8c.3.6.4 1.2.4 1.8V18Z'
const VAN_GLASS = 'M11.6 10.2 14.7 6.4H21v3.8Zm11.4 0V6.4h8v3.8Zm10 0V6.4h7c.6 0 1 .4 1 1l.3 2.8Z'

function Wheels({ at }: { at: [number, number] }) {
  return (
    <>
      {at.map((x) => (
        <g key={x}>
          <circle cx={x} cy="18" r="3.3" className="w" />
          <circle cx={x} cy="18" r="1" fill="#ff9000" />
        </g>
      ))}
    </>
  )
}

/** A small side view of the car (owner, Dec 2026: «ايكونز بشكل كل سيارة»). */
function CarKindIcon({ shape }: { shape: CarShape }) {
  return (
    <svg className="trn-ci" viewBox="0 0 48 23" aria-hidden="true">
      {shape === 'standard' ? (
        <>
          <path
            className="b"
            d="M4 18v-3.4c0-1.1.7-1.9 1.8-2.2l4.7-1.4 4.4-3.7c.7-.6 1.6-.8 2.5-.8h20.8c1.3 0 2.3.9 2.5 2.1l.8 4.4c1.4.4 2.5 1.6 2.5 3V18Z"
          />
          <path className="g" d="M12.6 11 16.3 8H24v3Zm13.4 0V8h8.4v3Zm10.4 0V8h3.2l.6 3Z" />
          <Wheels at={[12, 36]} />
        </>
      ) : shape === 'alphard' || shape === 'hybrid' ? (
        <>
          <path className="b" d={VAN_BODY} />
          <path className="g" d={VAN_GLASS} />
          {shape === 'hybrid' ? (
            <path
              className="leaf"
              d="M21.5 16.4c0-2.6 2-4.2 5.3-4.2 0 3-1.9 4.5-4.8 4.5m0 0 2.6-2.4"
            />
          ) : null}
          <Wheels at={[12, 36]} />
        </>
      ) : shape === 'sedan' ? (
        <>
          <path
            className="b"
            d="M3 18v-3.2c0-1 .7-1.9 1.7-2.1l6.8-1.5 5.2-3.9c.8-.6 1.8-.9 2.8-.9h9.4c1.1 0 2.1.4 2.9 1.1l4.6 3.8 5.6 1c1.5.3 2.5 1.5 2.5 3V18Z"
          />
          <path
            className="g"
            d="M13.6 11.1 17.6 8.2H23.6v2.9Zm12 0V8.2h3.6c.6 0 1.1.2 1.5.5l3 2.4Z"
          />
          <Wheels at={[12, 36]} />
        </>
      ) : shape === 'hiace' ? (
        <>
          <path
            className="b"
            d="M2 18v-7c0-1.4.5-2.7 1.5-3.7L5.8 5c.7-.7 1.6-1 2.6-1H44c1.1 0 2 .9 2 2v12Z"
          />
          <path
            className="g"
            d="M6.4 9.6 8.3 6.6H13v3Zm8.6 0v-3h5.4v3Zm7 0v-3h5.4v3Zm7 0v-3h5.4v3Zm7 0v-3h5v3Z"
          />
          <path className="l" d="M13.9 6.6V17" />
          <Wheels at={[10, 38]} />
        </>
      ) : (
        <>
          <path
            className="b"
            d="M5 17.5V15c0-1.7 1.4-3 3.1-3H20l3-2.6h3l1.6 2.6H39c2.2 0 4 1.8 4 4v1.5Z"
          />
          <path
            className="l"
            d="M7 17.5c0-3 2.2-4.8 5-4.8s4.6 1.6 5 4M31 16.7c.4-2.4 2.3-4 5-4 2.8 0 5 1.8 5 4.8M23 9.4 21.4 6.3"
          />
          <circle cx="44.6" cy="13.6" r="2.3" className="w" />
          <Wheels at={[12, 36]} />
        </>
      )}
    </svg>
  )
}

/**
 * «Transport» (owner, Dec 2026): no driver / with a driver. With one, the
 * traveller says where they stay and the hotel the driver picks them up at;
 * the car is picked for the party (the cheapest that seats everyone, more
 * cars for a bigger group) and priced for the farther of where they stay and
 * the activity. They can pick another car, or the classic car by the hour.
 */
function TransportStep() {
  const t = useTranslations()
  const uid = useId()
  const { data, state, setCar, car, money, errors } = useBooking()
  const [geo, setGeo] = useState<'idle' | 'asking' | 'ok' | 'denied' | 'far'>('idle')
  const transport = data.transport
  if (!transport || !data.bookable) return null
  // «Use my location»: their zone from where they are, and the spot as the
  // pickup when they have not typed a hotel.
  const locate = () => {
    if (!navigator.geolocation) {
      setGeo('denied')
      return
    }
    setGeo('asking')
    // A browser that never answers (no prompt shown, e.g. inside a frame)
    // must not leave the button spinning: after 15 s, pick from the list.
    let settled = false
    const giveUp = window.setTimeout(() => {
      if (settled) return
      settled = true
      setGeo('denied')
    }, 15_000)
    const settle = () => {
      if (settled) return false
      settled = true
      window.clearTimeout(giveUp)
      return true
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!settle()) return
        const { latitude: lat, longitude: lon } = pos.coords
        const zone = zoneNear(lat, lon)
        if (!zone) {
          setGeo('far')
          return
        }
        setGeo('ok')
        setCar({
          stay: zone === transport.zone ? null : zone,
          ...(state.car.pickup.trim()
            ? {}
            : {
                pickup: `${t('act_trn_my_spot')}: https://maps.google.com/?q=${lat.toFixed(5)},${lon.toFixed(5)}`,
              }),
        })
      },
      () => {
        if (settle()) setGeo('denied')
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }
  const people = Math.max(1, state.people)
  const shown = transport.cars.filter(
    (c) => c.status === 'soon' || (c.status === 'active' && carsFor(c, people) !== null),
  )
  const on = state.car.on
  const stay = state.car.stay ?? transport.zone
  const pickedHours = car?.car.pricing === 'hours' ? car.hours : null
  const zoneLabel = (key: string) => transport.zones.find((z) => z.key === key)?.label ?? key
  // One price for all Bali (2 Jan 2027): the traveller isn't asked where they stay.
  const flat = sameInEveryZone(transport.cars.filter((c) => c.status === 'active'))
  // The car's price from the cheapest hours it is sold for (an hourly car).
  const lowest = (c: BookingCar): { minor: number; hours: number } | null => {
    if (c.pricing !== 'hours') {
      const minor = carPrice(c, data, state.car.stay, 0)
      return minor === null ? null : { minor, hours: 0 }
    }
    for (const h of HOURLY_OPTIONS) {
      const minor = carPrice(c, data, state.car.stay, h)
      if (minor !== null) return { minor, hours: h }
    }
    return null
  }
  return (
    <div
      className={`bstep trn${on ? ' on' : ''}${errors.driver ? ' has-error' : ''}`}
      id={STEP_ID.driver}
    >
      <span className="lbl">{t('act_trn_title')}</span>
      <div className="trn-switch" role="radiogroup" aria-label={t('act_trn_title')}>
        <button type="button" role="radio" aria-checked={!on} onClick={() => setCar({ on: false })}>
          {t('act_trn_none')}
        </button>
        <button type="button" role="radio" aria-checked={on} onClick={() => setCar({ on: true })}>
          <CarIcon /> {t('act_trn_with')}
        </button>
      </div>
      {on ? (
        <div className="trn-stay">
          {flat ? null : (
            <>
              <label className="trn-h" htmlFor={`${uid}-stay`}>
                {t('act_trn_stay')}
              </label>
              <select
                id={`${uid}-stay`}
                className="trn-in"
                value={stay}
                onChange={(event) =>
                  setCar({
                    stay: event.target.value === transport.zone ? null : event.target.value,
                  })
                }
              >
                {transport.zones.map((zone) => (
                  <option key={zone.key} value={zone.key}>
                    {zone.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="trn-loc"
                onClick={locate}
                disabled={geo === 'asking'}
                aria-describedby={geo !== 'idle' && geo !== 'asking' ? `${uid}-geo` : undefined}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"
                    fill="currentColor"
                    fillOpacity=".18"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <circle cx="12" cy="10" r="2.4" fill="currentColor" />
                </svg>
                {geo === 'asking' ? t('act_trn_locating') : t('act_trn_locate')}
              </button>
            </>
          )}
          <label className="trn-h" htmlFor={`${uid}-pickup`}>
            {t('act_trn_pickup')}
          </label>
          <input
            id={`${uid}-pickup`}
            className="trn-in"
            value={state.car.pickup}
            maxLength={160}
            autoComplete="off"
            placeholder={t('act_trn_pickup_ph')}
            aria-invalid={errors.driver && !state.car.pickup.trim() ? true : undefined}
            onChange={(event) => setCar({ pickup: event.target.value })}
          />
          {!flat && (geo === 'ok' || geo === 'denied' || geo === 'far') ? (
            <small
              id={`${uid}-geo`}
              className={`trn-note${geo === 'ok' ? '' : ' warn'}`}
              role="status"
            >
              {t(
                geo === 'ok'
                  ? 'act_trn_loc_ok'
                  : geo === 'far'
                    ? 'act_trn_loc_far'
                    : 'act_trn_loc_denied',
              )}
            </small>
          ) : null}
          {flat ? null : (
            <small className="trn-note">
              {stay === transport.zone
                ? t('act_trn_stay_same')
                : t('act_trn_stay_far', { stay: zoneLabel(stay), zone: zoneLabel(transport.zone) })}
            </small>
          )}
        </div>
      ) : null}
      {on && car ? (
        <div className="trn-body">
          <div className="trn-car">
            <span className={`trn-ph${car.car.pricing === 'hours' ? ' photo' : ''}`}>
              {car.car.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a small product shot from /public
                <img key={car.car.id} src={car.car.imageUrl} alt={car.car.name} />
              ) : null}
            </span>
            <div className="trn-t">
              {car.tooSmall ? (
                <span className="trn-auto" role="alert">
                  {t('act_trn_too_small', { car: car.tooSmall.name, n: car.tooSmall.capacity })}
                </span>
              ) : car.auto ? (
                <span className="trn-auto">✦ {t('act_trn_auto')}</span>
              ) : null}
              <b>
                {car.cars > 1 ? `${car.cars} × ` : ''}
                {car.car.name}
              </b>
              <small>{t('act_trn_cap', { n: car.car.capacity })}</small>
            </div>
            <div className="trn-p">
              <b className="price" dir="ltr">
                {money(car.unitMinor * car.cars, [[car.unitMinor, car.cars]])}
              </b>
              <small>
                {pickedHours ? t('act_trn_hours', { n: pickedHours }) : t('act_trn_per_day')}
              </small>
            </div>
          </div>
          {car.car.pricing === 'hours' ? (
            <div>
              <small className="trn-h">{t('act_trn_duration')}</small>
              <div className="trn-opts trn-opts3">
                {carHours(car.car).map((h) => {
                  const minor = carPrice(car.car, data, state.car.stay, h)
                  return (
                    <button
                      key={h}
                      type="button"
                      className="trn-opt"
                      disabled={minor === null}
                      aria-pressed={minor !== null && pickedHours === h}
                      onClick={() => setCar({ hours: h })}
                    >
                      <b>{t('act_trn_hours', { n: h })}</b>
                      <span>
                        {minor === null ? (
                          t('act_trn_price_soon')
                        ) : (
                          <span className="price" dir="ltr">
                            {money(minor)}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
              {car.car.overtimeMinor ? (
                <small className="trn-note">
                  {t('act_trn_overtime_hour')}{' '}
                  <span className="price" dir="ltr">
                    {money(car.car.overtimeMinor)}
                  </span>
                </small>
              ) : null}
            </div>
          ) : null}
          {shown.length > 1 ? (
            <div>
              <small className="trn-h">{t('act_trn_pick')}</small>
              <div className="trn-opts">
                {shown.map((c) => {
                  const n = carsFor(c, people) ?? 1
                  const from = lowest(c)
                  const soon = c.status !== 'active' || from === null
                  const count = c.pricing === 'hours' ? 1 : n
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`trn-opt has-ic${soon || c.pricing === 'hours' ? ' wide' : ''}`}
                      disabled={soon}
                      aria-pressed={!soon && car.car.id === c.id}
                      onClick={() =>
                        setCar(
                          c.pricing === 'hours' && from
                            ? { id: c.id, hours: from.hours }
                            : { id: c.id },
                        )
                      }
                    >
                      <CarKindIcon shape={carShape(c)} />
                      <b>{c.name.split(' — ')[0]}</b>
                      <span>
                        {soon || !from ? (
                          t('act_trn_soon')
                        ) : (
                          <>
                            {c.pricing === 'hours' ? `${t('act_from')} ` : ''}
                            <span className="price" dir="ltr">
                              {money(from.minor * count, [[from.minor, count]])}
                            </span>
                            {' · '}
                            {c.pricing === 'hours'
                              ? t('act_trn_hours', { n: from.hours })
                              : n > 1
                                ? t('act_trn_cars', { n })
                                : t('act_trn_per_day')}
                          </>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
          <ul className="trn-incl">
            <li>
              {car.car.pricing === 'hours'
                ? t('act_trn_incl_hours', { n: pickedHours ?? HOURLY_OPTIONS[0] })
                : t('act_trn_incl_day')}
            </li>
            <li>{t('act_trn_incl_hotel')}</li>
          </ul>
        </div>
      ) : on ? (
        <small className="trn-note">{t('act_trn_no_fit')}</small>
      ) : null}
      {errors.driver ? <small className="err">{errors.driver}</small> : null}
    </div>
  )
}
