/**
 * Activity booking price — the v3 handoff formula, in one pure module.
 *
 *   total        = packageCost + Σ addonCost + driverCost
 *   packageCost  = per_group  ? ceil(people / group_max) × price
 *                : per_couple ? ceil(people / 2) × price     // "للزوجين"
 *                               — or, with a single price, floor(people / 2)
 *                               × price + single for the odd person
 *                : fixed      ? price                        // one price, any party
 *                :              people × price
 *   addonCost    = per_person ? price × paying people (free infants excluded)
 *                : per_qty    ? price × min(qty, max_qty)
 *                : per_hour   ? price × min(hours, max_qty)
 *                : tiered     ? tierPrice(qty) × min(qty, max_qty)
 *                :              price                      // per_booking
 *   driverCost   = vehicleFor(people).day_rate × days      // days = 1 unless multi-day
 *
 * Add-on rules:
 *   - in the package's `includes_addons` → included: shown, locked, not charged;
 *   - `only_packages` set and without the chosen package → rejected;
 *   - `requires_addon_id` not selected (or included) → rejected, and anything
 *     that depended on a rejected add-on is dropped with it;
 *   - `required` (a library add-on linked as required) → always added and
 *     charged when the package allows it, picked or not.
 *
 * Activities a package includes (`tier_included_activities`) are listed at
 * zero (`kind: 'included'`), one line each, so the order shows them.
 *
 * Phase 2:
 *   - seasons: the package (and child) price is the one in force on the
 *     travel date (`./seasonal`), when the caller passes `travelDate`;
 *   - children: a `per_person` package with a child price charges
 *       adults × price + children × childPrice, infants free
 *     (`kind: 'child'` line). `per_group` / `per_couple` packages price the
 *     whole party by units and ignore the split — a family boat for four is
 *     one price whoever is on it. Without a child price everyone is an adult.
 *     Add-ons priced per person count every paying guest, children included;
 *     free infants are not counted (`payingPartySize`).
 *
 * Used by three callers so they cannot disagree:
 *   - `buildQuote` (cart + checkout) — the copy that decides what is charged;
 *   - add-to-cart validation (`addActivityBooking`), which refuses a booking
 *     whose add-ons break a rule instead of storing it;
 *   - the activity page's live summary, for display only.
 *
 * Whole units (owner, Dec 2026: «no decimals, and never round a price
 * down»): every unit price — package, child, single, add-on, driver day — is
 * rounded UP to a whole riyal (`wholeUp`) before it is multiplied, so what
 * is charged is exactly the whole figure the page shows (187.50 → 188).
 *
 * No I/O, no Date.now(), no floats: amounts are integer minor units.
 */

import { daysBetweenInclusive, vehicleForPassengers, type VehicleClass } from '@/lib/booking-rules'

import { minorUnitExponent } from '@/lib/money'

import { priceOn, type SeasonalPrice } from './seasonal'

export type PackagePricing = 'per_person' | 'per_group' | 'per_couple' | 'fixed'
export type AddonPricing = 'per_person' | 'per_booking' | 'per_qty' | 'per_hour' | 'tiered'

export const PACKAGE_PRICINGS: readonly PackagePricing[] = [
  'per_person',
  'per_group',
  'per_couple',
  'fixed',
]
export const ADDON_PRICINGS: readonly AddonPricing[] = [
  'per_person',
  'per_booking',
  'per_qty',
  'per_hour',
  'tiered',
]

/** One step of a `tiered` add-on: from `minQty` units on, each costs `priceMinor`. */
export interface AddonPriceTier {
  minQty: number
  priceMinor: number
}

/**
 * A stored `activity_tiers.pricing_mode`, read tolerantly. Rows written before
 * migration 0013 said `per_guest` / `flat`; `flat` was one price for the whole
 * party, which is a `per_group` package whose group is the party.
 */
export function tierPricing(mode: string | null | undefined): PackagePricing {
  if (mode === 'per_couple') return 'per_couple'
  if (mode === 'fixed') return 'fixed'
  return mode === 'per_group' || mode === 'flat' ? 'per_group' : 'per_person'
}

/** People one unit of a `per_couple` package covers. */
export const COUPLE_SIZE = 2

export function addonPricing(mode: string | null | undefined): AddonPricing {
  return mode === 'per_person' || mode === 'per_qty' || mode === 'per_hour' || mode === 'tiered'
    ? mode
    : 'per_booking'
}

/** Add-on pricings where the traveller picks a quantity (units or hours). */
export function addonHasQty(pricing: AddonPricing): boolean {
  return pricing === 'per_qty' || pricing === 'per_hour' || pricing === 'tiered'
}

/** What pricing needs to know about the chosen package. */
export interface PackageRule {
  /** `activity_tiers.id`; null for an activity sold at its own base price. */
  id: string | null
  priceMinor: number
  currency: string
  pricing: PackagePricing
  /** People one `per_group` unit covers. Null/invalid = the whole party is one unit. */
  groupMax: number | null
  /** Add-on ids that come with this package. */
  includesAddons: readonly string[]
  /** Price per child (`per_person` only). Null/absent = children pay the adult price. */
  childPriceMinor?: number | null
  /** Seasonal prices of this package. Applied when the booking passes `travelDate`. */
  seasons?: readonly SeasonalPrice[]
  /**
   * `per_couple` only (migration 0064): what one person travelling alone pays
   * (owner, Dec 2026: «الفرد أغلى من الفردين» — one person $50, two $86.67).
   * The odd person of a party pays it instead of a whole couple. Null/absent =
   * a lone traveller pays the couple price, as before. Not seasonal.
   */
  singlePriceMinor?: number | null
}

export interface AddonRule {
  id: string
  priceMinor: number
  currency: string
  pricing: AddonPricing
  /** Ceiling for `per_qty`. Null = 1. */
  maxQty: number | null
  /** Package ids this add-on may be bought with. Empty = every package. */
  onlyPackages: readonly string[]
  requiresAddonId: string | null
  available: boolean
  /** Always added and charged (library link marked required). Absent = optional. */
  required?: boolean
  /** `tiered` only: unit price by quantity. */
  priceTiers?: readonly AddonPriceTier[] | null
  /** Add-ons that cannot be booked with this one (checked both ways). */
  incompatibleWith?: readonly string[] | null
}

export interface VehicleRate {
  vehicleClass: VehicleClass
  dayRateMinor: number
  currency: string
}

export interface AddonPick {
  id: string
  qty: number
}

export type AddonState =
  | { kind: 'selectable' }
  /** Comes with the package: checked, locked, free. */
  | { kind: 'included' }
  /** Switched off in the admin. */
  | { kind: 'unavailable' }
  /** `only_packages` excludes the chosen package. */
  | { kind: 'not_for_package' }
  /** Needs another add-on selected first. */
  | { kind: 'requires'; requiresAddonId: string }
  /** Always part of the booking and charged: checked, locked. */
  | { kind: 'required' }
  /** Cannot be combined with an add-on already selected. */
  | { kind: 'incompatible'; withAddonId: string }

export type AddonRejection =
  | 'unknown'
  | 'duplicate'
  | 'invalid_qty'
  | 'currency'
  | 'unavailable'
  | 'not_for_package'
  | 'requires'
  | 'incompatible'

export interface PriceLine {
  /**
   * `child`: the children of a per-person package, at the child price.
   * `single`: the odd person of a couples package, at its single price.
   * `transport`: a car with a driver (Dec 2026): `refId` the car, `quantity`
   * the cars, `hours` set on an hourly car.
   */
  kind: 'package' | 'child' | 'single' | 'addon' | 'driver' | 'included' | 'transport'
  /**
   * Package / add-on id; the included activity's id; null for a base-price
   * activity and for the driver.
   */
  refId: string | null
  /** Included activity with its own slot: the time picked. */
  time?: string | null
  /** What is charged per unit: the list price rounded up to a whole unit. */
  unitMinor: number
  quantity: number
  totalMinor: number
  /**
   * The list price, when rounding changed it (187.50 → `unitMinor` 188):
   * other currencies are shown from it ($50, not the $51 of 188 ر.س).
   */
  listUnitMinor?: number
  /** An add-on that comes with the package: listed at zero. */
  included?: boolean
  vehicleClass?: VehicleClass
  /** `transport` on an hourly car: the hire length. */
  hours?: number
}

function positiveInt(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null
}

function assertPeople(people: number): void {
  if (!Number.isInteger(people) || people < 1) {
    throw new RangeError(`people must be a positive integer, got ${people}`)
  }
}

// ---------------------------------------------------------------------------
// Package
// ---------------------------------------------------------------------------

/** Units charged: people for per_person, groups for per_group, couples for per_couple. */
export function packageUnits(
  pkg: Pick<PackageRule, 'pricing' | 'groupMax'>,
  people: number,
): number {
  assertPeople(people)
  if (pkg.pricing === 'per_person') return people
  if (pkg.pricing === 'per_couple') return Math.ceil(people / COUPLE_SIZE)
  if (pkg.pricing === 'fixed') return 1
  const groupMax = positiveInt(pkg.groupMax)
  return groupMax === null ? 1 : Math.ceil(people / groupMax)
}

/**
 * The single price of a couples package, when it has a usable one (an integer
 * above zero); null otherwise, and for every other pricing.
 */
export function singlePrice(pkg: Pick<PackageRule, 'pricing' | 'singlePriceMinor'>): number | null {
  const single = pkg.singlePriceMinor
  return pkg.pricing === 'per_couple' &&
    typeof single === 'number' &&
    Number.isInteger(single) &&
    single > 0
    ? single
    : null
}

/**
 * How a couples party is charged: whole couples, plus the odd person alone
 * at the single price when the package has one (else the odd person makes a
 * couple of their own, as before).
 */
export function coupleSplit(
  pkg: Pick<PackageRule, 'pricing' | 'singlePriceMinor'>,
  people: number,
): { couples: number; singles: number } {
  assertPeople(people)
  const odd = people % COUPLE_SIZE
  if (odd === 1 && singlePrice(pkg) !== null) {
    return { couples: (people - 1) / COUPLE_SIZE, singles: 1 }
  }
  return { couples: Math.ceil(people / COUPLE_SIZE), singles: 0 }
}

export function packageCostMinor(
  pkg: Pick<PackageRule, 'pricing' | 'groupMax' | 'priceMinor' | 'singlePriceMinor'>,
  people: number,
): number {
  const single = singlePrice(pkg)
  if (single !== null) {
    const split = coupleSplit(pkg, people)
    return pkg.priceMinor * split.couples + single * split.singles
  }
  return pkg.priceMinor * packageUnits(pkg, people)
}

// ---------------------------------------------------------------------------
// Add-ons
// ---------------------------------------------------------------------------

/** Most units a quantity add-on may be booked for. `tiered` without a cap: 99. */
export function addonMaxQty(addon: Pick<AddonRule, 'pricing' | 'maxQty'>): number {
  return positiveInt(addon.maxQty) ?? (addon.pricing === 'tiered' ? 99 : 1)
}

/** The multiplier an add-on is charged at. */
export function addonUnits(
  addon: Pick<AddonRule, 'pricing' | 'maxQty'>,
  people: number,
  qty: number,
): number {
  assertPeople(people)
  if (addon.pricing === 'per_person') return people
  if (addon.pricing === 'per_booking') return 1
  const wanted = positiveInt(qty) ?? 1
  return Math.min(wanted, addonMaxQty(addon))
}

/**
 * Price of one unit. For `tiered`, the step with the highest `minQty` not
 * above the quantity (invalid steps ignored); below every step, the base price.
 */
export function addonUnitPriceMinor(
  addon: Pick<AddonRule, 'pricing' | 'priceMinor' | 'priceTiers'>,
  units: number,
): number {
  if (addon.pricing !== 'tiered' || !addon.priceTiers) return addon.priceMinor
  let best: AddonPriceTier | null = null
  for (const tier of addon.priceTiers) {
    if (positiveInt(tier.minQty) === null) continue
    if (!Number.isInteger(tier.priceMinor) || tier.priceMinor < 0) continue
    if (tier.minQty <= units && (best === null || tier.minQty > best.minQty)) best = tier
  }
  return best?.priceMinor ?? addon.priceMinor
}

export function addonCostMinor(
  addon: Pick<AddonRule, 'pricing' | 'maxQty' | 'priceMinor' | 'priceTiers'>,
  people: number,
  qty: number,
): number {
  const units = addonUnits(addon, people, qty)
  return addonUnitPriceMinor(addon, units) * units
}

/** Whether two add-ons exclude each other (either side may say so). */
export function addonsClash(
  a: Pick<AddonRule, 'id' | 'incompatibleWith'>,
  b: Pick<AddonRule, 'id' | 'incompatibleWith'>,
): boolean {
  return (a.incompatibleWith ?? []).includes(b.id) || (b.incompatibleWith ?? []).includes(a.id)
}

/**
 * The state of one add-on given the package and what else is selected.
 * `selected` should contain the picked ids; included ones count as selected
 * for `requires` (a prerequisite that comes with the package is satisfied).
 */
export function addonState(
  addon: AddonRule,
  pkg: Pick<PackageRule, 'id' | 'includesAddons'>,
  selected: ReadonlySet<string>,
): AddonState {
  if (pkg.includesAddons.includes(addon.id)) return { kind: 'included' }
  if (!addon.available) return { kind: 'unavailable' }
  if (addon.onlyPackages.length > 0 && (pkg.id === null || !addon.onlyPackages.includes(pkg.id))) {
    return { kind: 'not_for_package' }
  }
  if (
    addon.requiresAddonId !== null &&
    !selected.has(addon.requiresAddonId) &&
    !pkg.includesAddons.includes(addon.requiresAddonId)
  ) {
    return { kind: 'requires', requiresAddonId: addon.requiresAddonId }
  }
  if (addon.required === true) return { kind: 'required' }
  const clash = (addon.incompatibleWith ?? []).find((id) => id !== addon.id && selected.has(id))
  if (clash !== undefined) return { kind: 'incompatible', withAddonId: clash }
  return { kind: 'selectable' }
}

/**
 * Add-ons a customer may still be offered with this package: those the
 * package already includes are left out (owner request, Nov 2026 — no
 * duplicate purchase of e.g. a banana boat that comes with Package B).
 */
export function offeredAddons<T extends { id: string }>(
  catalog: readonly T[],
  pkg: Pick<PackageRule, 'includesAddons'> | null,
): T[] {
  const included = new Set(pkg?.includesAddons ?? [])
  return catalog.filter((addon) => !included.has(addon.id))
}

/** The add-ons of `catalog` that come with this package, in catalog order. */
export function includedAddons<T extends { id: string }>(
  catalog: readonly T[],
  pkg: Pick<PackageRule, 'includesAddons'> | null,
): T[] {
  const included = new Set(pkg?.includesAddons ?? [])
  return catalog.filter((addon) => included.has(addon.id))
}

export interface AddonResolution {
  /** Charged add-ons, quantities normalised (1 unless per_qty, clamped to max). */
  accepted: AddonPick[]
  /** Picked or not, these come with the package. */
  included: string[]
  rejected: { id: string; reason: AddonRejection }[]
}

/**
 * Apply every rule to a requested selection.
 *
 * Runs to a fixed point so a chain collapses completely: rejecting "photos"
 * drops "video" (requires photos), which drops "video edit" (requires video).
 */
export function resolveAddons(
  catalog: readonly AddonRule[],
  pkg: PackageRule,
  picks: readonly AddonPick[],
): AddonResolution {
  const byId = new Map(catalog.map((addon) => [addon.id, addon]))
  const rejected: AddonResolution['rejected'] = []
  const seen = new Set<string>()
  let candidates: { addon: AddonRule; qty: number }[] = []

  for (const pick of picks) {
    if (seen.has(pick.id)) {
      rejected.push({ id: pick.id, reason: 'duplicate' })
      continue
    }
    seen.add(pick.id)
    const addon = byId.get(pick.id)
    if (!addon) {
      rejected.push({ id: pick.id, reason: 'unknown' })
      continue
    }
    if (pkg.includesAddons.includes(addon.id)) continue // included, never charged
    if (!Number.isInteger(pick.qty) || pick.qty < 1) {
      rejected.push({ id: pick.id, reason: 'invalid_qty' })
      continue
    }
    if (addon.currency !== pkg.currency) {
      rejected.push({ id: pick.id, reason: 'currency' })
      continue
    }
    candidates.push({ addon, qty: pick.qty })
  }

  // Required add-ons join the booking whether or not they were picked; the
  // fixed point below still drops one the package does not allow.
  for (const addon of catalog) {
    if (addon.required !== true || seen.has(addon.id)) continue
    if (pkg.includesAddons.includes(addon.id) || addon.currency !== pkg.currency) continue
    const state = addonState(addon, pkg, new Set())
    if (state.kind !== 'required') continue
    candidates.push({ addon, qty: 1 })
  }

  // Incompatible pairs: the first in the request (required ones count as
  // earlier) wins, the later one is rejected.
  candidates.sort((a, b) => Number(b.addon.required === true) - Number(a.addon.required === true))
  const kept: typeof candidates = []
  for (const candidate of candidates) {
    const clash = kept.find((other) => addonsClash(other.addon, candidate.addon))
    if (clash) rejected.push({ id: candidate.addon.id, reason: 'incompatible' })
    else kept.push(candidate)
  }
  candidates = kept

  for (;;) {
    const selected = new Set(candidates.map((c) => c.addon.id))
    const next: typeof candidates = []
    for (const candidate of candidates) {
      const state = addonState(candidate.addon, pkg, selected)
      // Clashes were settled above; what remains of the pair is kept.
      if (state.kind === 'selectable' || state.kind === 'required' || state.kind === 'incompatible')
        next.push(candidate)
      else
        rejected.push({
          id: candidate.addon.id,
          reason: state.kind === 'requires' ? 'requires' : (state.kind as AddonRejection),
        })
    }
    if (next.length === candidates.length) break
    candidates = next
  }

  return {
    accepted: candidates.map(({ addon, qty }) => ({
      id: addon.id,
      qty: addonHasQty(addon.pricing) ? Math.min(qty, addonMaxQty(addon)) : 1,
    })),
    included: catalog.filter((a) => pkg.includesAddons.includes(a.id)).map((a) => a.id),
    rejected,
  }
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------

/** The handoff's `vehicleFor(n)`: 1-4 sedan, 5-7 SUV, 8+ van. */
export function vehicleFor(people: number): VehicleClass {
  return vehicleForPassengers(people)
}

/** Days a driver is hired for an activity: 1, or the whole range when multi-day. */
export function driverDays(multiDay: boolean, start: string, end: string | null): number {
  if (!multiDay || end === null || end === '') return 1
  return daysBetweenInclusive(start, end)
}

export function driverCostMinor(vehicle: Pick<VehicleRate, 'dayRateMinor'>, days: number): number {
  if (!Number.isInteger(days) || days < 1) throw new RangeError(`days must be ≥ 1, got ${days}`)
  return vehicle.dayRateMinor * days
}

// ---------------------------------------------------------------------------
// Whole booking
// ---------------------------------------------------------------------------

export interface BookingPriceInput {
  pkg: PackageRule
  addons: readonly AddonRule[]
  picks: readonly AddonPick[]
  people: number
  /**
   * Activities that come with the package, in display order. Listed at zero;
   * `time` is the slot picked for one with its own time (else null).
   */
  included?: readonly { activityId: string; time: string | null }[]
  /** Omit or null when no driver is wanted. */
  driver?: { vehicles: readonly VehicleRate[]; days: number } | null
  /**
   * A car with a driver from the activity page (Dec 2026), already priced
   * from the catalogue (`lib/transport/price.ts`): one line, `cars` × unit.
   */
  transport?: { refId: string; unitMinor: number; cars: number; hours?: number } | null
  /** Travel date (`YYYY-MM-DD`): picks the seasonal price. Absent = the base price. */
  travelDate?: string | null
  /** How many of `people` are children / infants. Absent = all adults. */
  children?: number
  infants?: number
}

export interface BookingPrice {
  lines: PriceLine[]
  /** Package price per unit actually used (the season's on the travel date). */
  unitPriceMinor: number
  /** The season label in force, or null. */
  seasonLabel: string | null
  packageMinor: number
  addonsMinor: number
  driverMinor: number
  totalMinor: number
  currency: string
  resolution: AddonResolution
  /** The class `vehicleFor(people)` picked, whether or not a driver is on. */
  vehicleClass: VehicleClass
  /** A driver was asked for but no rate exists in the package's currency. */
  driverUnavailable: boolean
}

function count(value: number | undefined): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0
}

/**
 * A valid party split: whole numbers, at least one adult. Callers that accept
 * a split from a client (`buildQuote`) refuse an invalid one; `priceBooking`
 * itself clamps rather than throws.
 */
export function isValidParty(people: number, children = 0, infants = 0): boolean {
  if (!Number.isInteger(people) || people < 1) return false
  if (!Number.isInteger(children) || children < 0) return false
  if (!Number.isInteger(infants) || infants < 0) return false
  return children + infants < people
}

/** Does this package charge children separately (on `day`)? */
export function hasChildPricing(pkg: PackageRule, day?: string | null): boolean {
  if (pkg.pricing !== 'per_person') return false
  return (
    priceOn(
      { priceMinor: pkg.priceMinor, childPriceMinor: pkg.childPriceMinor ?? null },
      pkg.seasons,
      day,
    ).childPriceMinor !== null
  )
}

/**
 * The party members who pay: everyone, minus the infants of a child-priced
 * package (they are free there, and nowhere else is an infant a notion).
 * The one place this is decided — the package line, per-person add-ons, the
 * booking box, the cart and checkout all read it from `priceBooking`.
 */
export function payingPartySize(
  pkg: PackageRule,
  people: number,
  party: { travelDate?: string | null; children?: number; infants?: number },
): number {
  assertPeople(people)
  if (!hasChildPricing(pkg, party.travelDate)) return people
  const children = Math.min(count(party.children), people - 1)
  const infants = Math.min(count(party.infants), people - 1 - children)
  return people - infants
}

/** A unit price rounded up to a whole major unit (18_750 → 18_800 halalas). */
export function wholeUp(minor: number, currency = 'SAR'): number {
  const step = 10 ** minorUnitExponent(currency)
  return Math.ceil(minor / step) * step
}

export function priceBooking(input: BookingPriceInput): BookingPrice {
  const { pkg, people } = input
  assertPeople(people)

  const effective = priceOn(
    { priceMinor: pkg.priceMinor, childPriceMinor: pkg.childPriceMinor ?? null },
    pkg.seasons,
    input.travelDate,
  )
  const lines: PriceLine[] = []
  let packageMinor: number
  const splitChildren = pkg.pricing === 'per_person' && effective.childPriceMinor !== null
  // People a per-person add-on is charged for. Infants exist only on a
  // child-priced package, where they travel free: an extra "per person" must
  // not bill them either (2 adults + 1 infant + a boat = 2 × the boat).
  const payingPeople = payingPartySize(pkg, people, input)
  if (splitChildren) {
    // At least one adult; anything beyond the party is ignored, never charged.
    const children = Math.min(count(input.children), people - 1)
    const infants = Math.min(count(input.infants), people - 1 - children)
    const adults = people - children - infants
    const childPrice = effective.childPriceMinor ?? 0
    packageMinor = effective.priceMinor * adults + childPrice * children
    lines.push({
      kind: 'package',
      refId: pkg.id,
      unitMinor: effective.priceMinor,
      quantity: adults,
      totalMinor: effective.priceMinor * adults,
    })
    if (children > 0) {
      lines.push({
        kind: 'child',
        refId: pkg.id,
        unitMinor: childPrice,
        quantity: children,
        totalMinor: childPrice * children,
      })
    }
  } else if (singlePrice(pkg) !== null && coupleSplit(pkg, people).singles > 0) {
    // A couples package with a single price, odd party: the couples, then the
    // person alone (a party of one is the single line only).
    const { couples, singles } = coupleSplit(pkg, people)
    const single = singlePrice(pkg) ?? 0
    packageMinor = effective.priceMinor * couples + single * singles
    if (couples > 0) {
      lines.push({
        kind: 'package',
        refId: pkg.id,
        unitMinor: effective.priceMinor,
        quantity: couples,
        totalMinor: effective.priceMinor * couples,
      })
    }
    lines.push({
      kind: 'single',
      refId: pkg.id,
      unitMinor: single,
      quantity: singles,
      totalMinor: single * singles,
    })
  } else {
    const units = packageUnits(pkg, people)
    packageMinor = effective.priceMinor * units
    lines.push({
      kind: 'package',
      refId: pkg.id,
      unitMinor: effective.priceMinor,
      quantity: units,
      totalMinor: packageMinor,
    })
  }

  for (const included of input.included ?? []) {
    lines.push({
      kind: 'included',
      refId: included.activityId,
      unitMinor: 0,
      quantity: people,
      totalMinor: 0,
      included: true,
      time: included.time,
    })
  }

  const resolution = resolveAddons(input.addons, pkg, input.picks)
  const byId = new Map(input.addons.map((addon) => [addon.id, addon]))

  for (const id of resolution.included) {
    const addon = byId.get(id)
    if (!addon) continue
    lines.push({
      kind: 'addon',
      refId: id,
      unitMinor: 0,
      quantity: 1,
      totalMinor: 0,
      included: true,
    })
  }

  let addonsMinor = 0
  for (const pick of resolution.accepted) {
    const addon = byId.get(pick.id)
    if (!addon) continue
    const quantity = addonUnits(addon, payingPeople, pick.qty)
    const unitMinor = addonUnitPriceMinor(addon, quantity)
    const totalMinor = unitMinor * quantity
    addonsMinor += totalMinor
    lines.push({
      kind: 'addon',
      refId: addon.id,
      unitMinor,
      quantity,
      totalMinor,
    })
  }

  const vehicleClass = vehicleFor(people)
  let driverMinor = 0
  let driverUnavailable = false
  if (input.driver) {
    const rate = input.driver.vehicles.find(
      (v) => v.vehicleClass === vehicleClass && v.currency === pkg.currency,
    )
    if (rate) {
      driverMinor = driverCostMinor(rate, input.driver.days)
      lines.push({
        kind: 'driver',
        refId: null,
        unitMinor: rate.dayRateMinor,
        quantity: input.driver.days,
        totalMinor: driverMinor,
        vehicleClass,
      })
    } else {
      driverUnavailable = true
    }
  }

  // A car with a driver (Dec 2026): priced by the caller from the catalogue.
  if (input.transport) {
    lines.push({
      kind: 'transport',
      refId: input.transport.refId,
      unitMinor: input.transport.unitMinor,
      quantity: input.transport.cars,
      totalMinor: input.transport.unitMinor * input.transport.cars,
      ...(input.transport.hours ? { hours: input.transport.hours } : {}),
    })
  }

  // Whole riyals (owner, Dec 2026): each unit rounded up, then multiplied;
  // the list price stays on the line for display in other currencies.
  const up = (minor: number) => wholeUp(minor, pkg.currency)
  const whole = lines.map((line): PriceLine => {
    const unitMinor = up(line.unitMinor)
    if (unitMinor === line.unitMinor) return line
    return {
      ...line,
      unitMinor,
      totalMinor: unitMinor * line.quantity,
      listUnitMinor: line.unitMinor,
    }
  })
  const sumOf = (kinds: readonly PriceLine['kind'][]) =>
    whole.filter((l) => kinds.includes(l.kind)).reduce((s, l) => s + l.totalMinor, 0)
  packageMinor = sumOf(['package', 'child', 'single'])
  addonsMinor = sumOf(['addon'])
  driverMinor = sumOf(['driver', 'transport'])

  return {
    lines: whole,
    unitPriceMinor: up(effective.priceMinor),
    seasonLabel: effective.season?.label ?? null,
    packageMinor,
    addonsMinor,
    driverMinor,
    totalMinor: packageMinor + addonsMinor + driverMinor,
    currency: pkg.currency,
    resolution,
    vehicleClass,
    driverUnavailable,
  }
}
