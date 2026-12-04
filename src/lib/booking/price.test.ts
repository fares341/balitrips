import { describe, expect, it } from 'vitest'

import {
  addonCostMinor,
  addonState,
  driverDays,
  packageCostMinor,
  hasChildPricing,
  includedAddons,
  offeredAddons,
  isValidParty,
  payingPartySize,
  priceBooking,
  wholeUp,
  resolveAddons,
  tierPricing,
  vehicleFor,
  type AddonRule,
  type PackageRule,
  type VehicleRate,
} from './price'

// The handoff's worked example: Nusa Dua water sports (USD, minor units).
const basic: PackageRule = {
  id: 'basic',
  priceMinor: 4500,
  currency: 'USD',
  pricing: 'per_person',
  groupMax: null,
  includesAddons: [],
}
const plus: PackageRule = { ...basic, id: 'plus', priceMinor: 7900, includesAddons: ['banana'] }
const family: PackageRule = {
  id: 'family',
  priceMinor: 16000,
  currency: 'USD',
  pricing: 'per_group',
  groupMax: 4,
  includesAddons: ['banana'],
}

const addon = (over: Partial<AddonRule> & Pick<AddonRule, 'id'>): AddonRule => ({
  priceMinor: 1000,
  currency: 'USD',
  pricing: 'per_booking',
  maxQty: null,
  onlyPackages: [],
  requiresAddonId: null,
  available: true,
  ...over,
})

const banana = addon({ id: 'banana', priceMinor: 1500, pricing: 'per_person' })
const photo = addon({ id: 'photo', priceMinor: 2500 })
const extraRide = addon({
  id: 'extra-ride',
  priceMinor: 2000,
  pricing: 'per_qty',
  maxQty: 3,
  onlyPackages: ['basic', 'plus'],
})
const video = addon({ id: 'video', priceMinor: 1800, requiresAddonId: 'photo' })
const edit = addon({ id: 'edit', priceMinor: 900, requiresAddonId: 'video' })
const ADDONS = [banana, photo, extraRide, video, edit]

const VEHICLES: VehicleRate[] = [
  { vehicleClass: 'sedan', dayRateMinor: 5500, currency: 'USD' },
  { vehicleClass: 'suv', dayRateMinor: 7000, currency: 'USD' },
  { vehicleClass: 'van', dayRateMinor: 9500, currency: 'USD' },
]

describe('package cost', () => {
  it('per_person multiplies by people', () => {
    expect(packageCostMinor(basic, 3)).toBe(13500)
  })
  it('per_group charges ceil(people / group_max) groups', () => {
    expect(packageCostMinor(family, 1)).toBe(16000)
    expect(packageCostMinor(family, 4)).toBe(16000)
    expect(packageCostMinor(family, 5)).toBe(32000)
    expect(packageCostMinor(family, 9)).toBe(48000)
  })
  it('per_group without a group size is one unit for the party', () => {
    expect(packageCostMinor({ ...family, groupMax: null }, 7)).toBe(16000)
  })
  it('reads the pre-0013 spelling', () => {
    expect(tierPricing('per_guest')).toBe('per_person')
    expect(tierPricing('flat')).toBe('per_group')
    expect(tierPricing('per_group')).toBe('per_group')
    expect(tierPricing(undefined)).toBe('per_person')
  })
})

describe('add-on cost', () => {
  it('per_person × people', () => {
    expect(addonCostMinor(banana, 3, 1)).toBe(4500)
  })
  it('per_booking once', () => {
    expect(addonCostMinor(photo, 6, 1)).toBe(2500)
  })
  it('per_qty × min(qty, max_qty)', () => {
    expect(addonCostMinor(extraRide, 2, 2)).toBe(4000)
    expect(addonCostMinor(extraRide, 2, 9)).toBe(6000)
  })
})

describe('add-on rules', () => {
  it('included in the package → included state', () => {
    expect(addonState(banana, plus, new Set()).kind).toBe('included')
  })
  it('only_packages excluding the package → not_for_package', () => {
    expect(addonState(extraRide, family, new Set()).kind).toBe('not_for_package')
    expect(addonState(extraRide, basic, new Set()).kind).toBe('selectable')
  })
  it('requires another add-on → requires until it is selected', () => {
    expect(addonState(video, basic, new Set())).toEqual({
      kind: 'requires',
      requiresAddonId: 'photo',
    })
    expect(addonState(video, basic, new Set(['photo'])).kind).toBe('selectable')
  })
  it('unavailable add-on', () => {
    expect(addonState({ ...photo, available: false }, basic, new Set()).kind).toBe('unavailable')
  })
  it('a requirement included in the package is satisfied', () => {
    const needsBanana = addon({ id: 'tube', requiresAddonId: 'banana' })
    expect(addonState(needsBanana, plus, new Set()).kind).toBe('selectable')
  })
})

describe('resolveAddons', () => {
  it('drops dependents of a rejected add-on, transitively', () => {
    const r = resolveAddons(ADDONS, basic, [
      { id: 'video', qty: 1 },
      { id: 'edit', qty: 1 },
    ])
    expect(r.accepted).toEqual([])
    expect(r.rejected.map((x) => x.id)).toEqual(['video', 'edit'])
  })
  it('keeps a chain whose root is selected', () => {
    const r = resolveAddons(ADDONS, basic, [
      { id: 'photo', qty: 1 },
      { id: 'video', qty: 1 },
      { id: 'edit', qty: 1 },
    ])
    expect(r.accepted.map((x) => x.id)).toEqual(['photo', 'video', 'edit'])
  })
  it('rejects only_packages violations, unknown, duplicate and bad qty', () => {
    const r = resolveAddons(ADDONS, family, [
      { id: 'extra-ride', qty: 1 },
      { id: 'nope', qty: 1 },
      { id: 'photo', qty: 1 },
      { id: 'photo', qty: 1 },
      { id: 'video', qty: 0 },
    ])
    expect(r.accepted).toEqual([{ id: 'photo', qty: 1 }])
    // Shape errors first (in request order), then rule violations.
    expect(r.rejected).toEqual([
      { id: 'nope', reason: 'unknown' },
      { id: 'photo', reason: 'duplicate' },
      { id: 'video', reason: 'invalid_qty' },
      { id: 'extra-ride', reason: 'not_for_package' },
    ])
  })
  it('never charges an included add-on, picked or not', () => {
    const r = resolveAddons(ADDONS, plus, [{ id: 'banana', qty: 1 }])
    expect(r.accepted).toEqual([])
    expect(r.included).toEqual(['banana'])
    expect(r.rejected).toEqual([])
  })
  it('clamps per_qty quantities and normalises the rest to 1', () => {
    const r = resolveAddons(ADDONS, basic, [
      { id: 'extra-ride', qty: 7 },
      { id: 'photo', qty: 4 },
    ])
    expect(r.accepted).toEqual([
      { id: 'extra-ride', qty: 3 },
      { id: 'photo', qty: 1 },
    ])
  })
  it('rejects an add-on in another currency', () => {
    const r = resolveAddons([{ ...photo, currency: 'IDR' }], basic, [{ id: 'photo', qty: 1 }])
    expect(r.rejected).toEqual([{ id: 'photo', reason: 'currency' }])
  })
})

describe('driver', () => {
  it('vehicleFor: 1-4 sedan, 5-7 suv, 8+ van', () => {
    expect(vehicleFor(4)).toBe('sedan')
    expect(vehicleFor(5)).toBe('suv')
    expect(vehicleFor(8)).toBe('van')
  })
  it('days = 1 for a single-day activity, the range for a multi-day one', () => {
    expect(driverDays(false, '2026-10-20', '2026-10-23')).toBe(1)
    expect(driverDays(true, '2026-10-20', '2026-10-23')).toBe(4)
    expect(driverDays(true, '2026-10-20', null)).toBe(1)
  })
})

describe('priceBooking — total = package + Σ add-ons + driver', () => {
  it('the screen example: basic × 2, no extras = 90', () => {
    const p = priceBooking({ pkg: basic, addons: ADDONS, picks: [], people: 2 })
    expect(p.totalMinor).toBe(9000)
    expect(p.lines).toEqual([
      { kind: 'package', refId: 'basic', unitMinor: 4500, quantity: 2, totalMinor: 9000 },
    ])
  })
  it('adds every kind of add-on and a one-day driver', () => {
    const p = priceBooking({
      pkg: basic,
      addons: ADDONS,
      picks: [
        { id: 'banana', qty: 1 },
        { id: 'photo', qty: 1 },
        { id: 'extra-ride', qty: 2 },
      ],
      people: 3,
      driver: { vehicles: VEHICLES, days: 1 },
    })
    // 3×45 + 3×15 + 25 + 2×20 + 55
    expect(p.packageMinor).toBe(13500)
    expect(p.addonsMinor).toBe(4500 + 2500 + 4000)
    expect(p.driverMinor).toBe(5500)
    expect(p.totalMinor).toBe(13500 + 11000 + 5500)
    expect(p.vehicleClass).toBe('sedan')
  })
  it('family package: groups, included banana at zero, suv driver over 3 days', () => {
    const p = priceBooking({
      pkg: family,
      addons: ADDONS,
      picks: [{ id: 'banana', qty: 1 }],
      people: 6,
      driver: { vehicles: VEHICLES, days: 3 },
    })
    expect(p.packageMinor).toBe(32000)
    expect(p.addonsMinor).toBe(0)
    expect(p.driverMinor).toBe(21000)
    expect(p.totalMinor).toBe(53000)
    expect(p.lines[1]).toEqual({
      kind: 'addon',
      refId: 'banana',
      unitMinor: 0,
      quantity: 1,
      totalMinor: 0,
      included: true,
    })
  })
  it('a driver with no rate in the package currency is flagged, not priced', () => {
    const p = priceBooking({
      pkg: basic,
      addons: [],
      picks: [],
      people: 2,
      driver: { vehicles: [{ vehicleClass: 'sedan', dayRateMinor: 1, currency: 'IDR' }], days: 1 },
    })
    expect(p.driverUnavailable).toBe(true)
    expect(p.totalMinor).toBe(9000)
  })
})

describe('per_couple packages ("للزوجين")', () => {
  const couples: PackageRule = {
    id: 'couples',
    priceMinor: 15000,
    currency: 'USD',
    pricing: 'per_couple',
    groupMax: null,
    includesAddons: [],
  }

  it('is read from the stored pricing mode', () => {
    expect(tierPricing('per_couple')).toBe('per_couple')
  })

  it('charges one unit per two people', () => {
    expect(packageCostMinor(couples, 2)).toBe(15000)
    expect(packageCostMinor(couples, 4)).toBe(30000)
    // An odd party still pays for the couple it starts.
    expect(packageCostMinor(couples, 3)).toBe(30000)
  })

  it('shows couples as the package quantity', () => {
    const price = priceBooking({ pkg: couples, addons: [], picks: [], people: 4 })
    expect(price.lines[0]).toMatchObject({ kind: 'package', quantity: 2, totalMinor: 30000 })
    expect(price.totalMinor).toBe(30000)
  })

  it('per-person add-ons still count people, not couples', () => {
    const price = priceBooking({
      pkg: couples,
      addons: [banana],
      picks: [{ id: 'banana', qty: 1 }],
      people: 4,
    })
    expect(price.addonsMinor).toBe(1500 * 4)
  })

  // Owner, 4 Dec 2026: one person alone pays less than a couple but more
  // than half of it (Nusa Penida west: SAR 187.50 alone, SAR 325 for two).
  describe('with a single price', () => {
    const west: PackageRule = {
      ...couples,
      id: 'west',
      currency: 'SAR',
      priceMinor: 32500,
      singlePriceMinor: 18750,
    }

    it('charges one person the single price', () => {
      expect(packageCostMinor(west, 1)).toBe(18750)
      const price = priceBooking({ pkg: west, addons: [], picks: [], people: 1 })
      expect(price.lines).toEqual([
        // 187.50 is charged as a whole 188 (owner, Dec 2026: never round down).
        {
          kind: 'single',
          refId: 'west',
          unitMinor: 18800,
          quantity: 1,
          totalMinor: 18800,
          listUnitMinor: 18750,
        },
      ])
      expect(price.totalMinor).toBe(18800)
    })

    it('charges two people the couple price', () => {
      expect(packageCostMinor(west, 2)).toBe(32500)
      const price = priceBooking({ pkg: west, addons: [], picks: [], people: 2 })
      expect(price.lines).toHaveLength(1)
      expect(price.lines[0]).toMatchObject({ kind: 'package', quantity: 1, totalMinor: 32500 })
    })

    it('charges an odd party couples plus one single', () => {
      expect(packageCostMinor(west, 3)).toBe(32500 + 18750)
      const price = priceBooking({ pkg: west, addons: [], picks: [], people: 5 })
      expect(price.lines).toEqual([
        { kind: 'package', refId: 'west', unitMinor: 32500, quantity: 2, totalMinor: 65000 },
        {
          kind: 'single',
          refId: 'west',
          unitMinor: 18800,
          quantity: 1,
          totalMinor: 18800,
          listUnitMinor: 18750,
        },
      ])
      expect(price.totalMinor).toBe(65000 + 18800)
    })

    it('ignores a single price that is not a positive integer', () => {
      expect(packageCostMinor({ ...west, singlePriceMinor: 0 }, 1)).toBe(32500)
      expect(packageCostMinor({ ...west, singlePriceMinor: null }, 3)).toBe(65000)
      expect(packageCostMinor({ ...west, singlePriceMinor: 12.5 }, 1)).toBe(32500)
    })

    it('means nothing on a package that is not per couple', () => {
      const perPerson: PackageRule = { ...west, pricing: 'per_person' }
      expect(packageCostMinor(perPerson, 1)).toBe(32500)
      expect(
        priceBooking({ pkg: perPerson, addons: [], picks: [], people: 1 }).lines[0],
      ).toMatchObject({ kind: 'package' })
    })

    it('per-person add-ons count the lone traveller once', () => {
      const price = priceBooking({
        pkg: west,
        addons: [{ ...banana, currency: 'SAR' }],
        picks: [{ id: 'banana', qty: 1 }],
        people: 1,
      })
      expect(price.addonsMinor).toBe(1500)
      expect(price.totalMinor).toBe(18800 + 1500)
    })
  })
})

describe('whole-riyal unit prices (owner, Dec 2026)', () => {
  it('rounds a unit up, never down, before multiplying', () => {
    expect(wholeUp(18_750)).toBe(18_800)
    expect(wholeUp(18_701)).toBe(18_800)
    expect(wholeUp(18_800)).toBe(18_800)
    expect(wholeUp(0)).toBe(0)
    const pkg: PackageRule = { ...basic, id: 'pp', currency: 'SAR', priceMinor: 9_950 }
    const price = priceBooking({ pkg, addons: [], picks: [], people: 3 })
    expect(price.lines[0]).toMatchObject({
      unitMinor: 10_000,
      quantity: 3,
      totalMinor: 30_000,
      listUnitMinor: 9_950,
    })
    expect(price.totalMinor).toBe(30_000)
    expect(price.packageMinor).toBe(30_000)
    expect(price.unitPriceMinor).toBe(10_000)
  })
})

describe('required library add-ons', () => {
  const insurance = addon({
    id: 'insurance',
    priceMinor: 500,
    pricing: 'per_person',
    required: true,
  })

  it('are added and charged even when not picked', () => {
    const price = priceBooking({ pkg: basic, addons: [insurance, photo], picks: [], people: 2 })
    expect(price.resolution.accepted).toEqual([{ id: 'insurance', qty: 1 }])
    expect(price.addonsMinor).toBe(1000)
    expect(addonState(insurance, basic, new Set())).toEqual({ kind: 'required' })
  })

  it('are not doubled when also picked', () => {
    const r = resolveAddons([insurance], basic, [{ id: 'insurance', qty: 1 }])
    expect(r.accepted).toEqual([{ id: 'insurance', qty: 1 }])
    expect(r.rejected).toEqual([])
  })

  it('respect only_packages and the package that includes them', () => {
    const only = addon({ id: 'only', onlyPackages: ['plus'], required: true })
    expect(resolveAddons([only], basic, []).accepted).toEqual([])
    expect(resolveAddons([only], { ...plus, includesAddons: [] }, []).accepted).toEqual([
      { id: 'only', qty: 1 },
    ])
    const included = addon({ id: 'banana', pricing: 'per_person', required: true })
    expect(resolveAddons([included], plus, []).accepted).toEqual([])
  })

  it('skip a switched-off one rather than failing the booking', () => {
    const off = addon({ id: 'off', required: true, available: false })
    const r = resolveAddons([off], basic, [])
    expect(r.accepted).toEqual([])
    expect(r.rejected).toEqual([])
  })
})

describe('included activities', () => {
  it('are listed at zero after the package, one line each', () => {
    const price = priceBooking({
      pkg: basic,
      addons: [],
      picks: [],
      people: 3,
      included: [
        { activityId: 'swing', time: null },
        { activityId: 'temple', time: '14:00' },
      ],
    })
    expect(price.totalMinor).toBe(4500 * 3)
    expect(price.lines.map((l) => [l.kind, l.refId, l.totalMinor, l.time ?? null])).toEqual([
      ['package', 'basic', 13500, null],
      ['included', 'swing', 0, null],
      ['included', 'temple', 0, '14:00'],
    ])
  })
})

describe('child prices (phase 2)', () => {
  const kids: PackageRule = { ...basic, id: 'kids', priceMinor: 10000, childPriceMinor: 6000 }

  it('charges adults the package price, children the child price, infants nothing', () => {
    const price = priceBooking({
      pkg: kids,
      addons: [],
      picks: [],
      people: 5,
      children: 2,
      infants: 1,
    })
    expect(price.lines.map((l) => [l.kind, l.quantity, l.totalMinor])).toEqual([
      ['package', 2, 20000],
      ['child', 2, 12000],
    ])
    expect(price.totalMinor).toBe(32000)
  })

  it('without a child price everyone pays the adult price (as before)', () => {
    const price = priceBooking({ pkg: basic, addons: [], picks: [], people: 3, children: 2 })
    expect(price.totalMinor).toBe(4500 * 3)
    expect(price.lines.some((l) => l.kind === 'child')).toBe(false)
  })

  it('group and couple packages ignore the split', () => {
    const group: PackageRule = { ...kids, pricing: 'per_group', groupMax: 4 }
    expect(
      priceBooking({ pkg: group, addons: [], picks: [], people: 4, children: 2 }).totalMinor,
    ).toBe(10000)
    expect(hasChildPricing(group)).toBe(false)
    const couple: PackageRule = { ...kids, pricing: 'per_couple' }
    expect(
      priceBooking({ pkg: couple, addons: [], picks: [], people: 2, children: 1 }).totalMinor,
    ).toBe(10000)
  })

  it('always keeps one adult and never charges beyond the party', () => {
    const price = priceBooking({ pkg: kids, addons: [], picks: [], people: 2, children: 5 })
    expect(price.lines.map((l) => [l.kind, l.quantity])).toEqual([
      ['package', 1],
      ['child', 1],
    ])
    expect(isValidParty(2, 1, 0)).toBe(true)
    expect(isValidParty(2, 1, 1)).toBe(false)
    expect(isValidParty(3, -1, 0)).toBe(false)
  })

  it('per-person add-ons count children too', () => {
    const price = priceBooking({
      pkg: kids,
      addons: [banana],
      picks: [{ id: 'banana', qty: 1 }],
      people: 3,
      children: 1,
    })
    expect(price.addonsMinor).toBe(1500 * 3)
  })

  // Audit M10: 2 adults + 1 infant + a per-person boat was charged 3 × the boat.
  it('per-person add-ons do not count free infants', () => {
    const price = priceBooking({
      pkg: kids,
      addons: [banana],
      picks: [{ id: 'banana', qty: 1 }],
      people: 3,
      infants: 1,
    })
    const line = price.lines.find((l) => l.kind === 'addon')
    expect(line?.quantity).toBe(2)
    expect(price.addonsMinor).toBe(1500 * 2)
    expect(price.totalMinor).toBe(10000 * 2 + 1500 * 2)
  })

  it('adults, a child and an infant: the add-on is charged for the two who pay a ticket and the child', () => {
    const price = priceBooking({
      pkg: kids,
      addons: [banana],
      picks: [{ id: 'banana', qty: 1 }],
      people: 4,
      children: 1,
      infants: 1,
    })
    expect(price.addonsMinor).toBe(1500 * 3)
    expect(payingPartySize(kids, 4, { children: 1, infants: 1 })).toBe(3)
  })

  it('infants are only free where the package has a child price', () => {
    // No child price: nobody is an infant, everyone pays the package and the add-on.
    const price = priceBooking({
      pkg: basic,
      addons: [banana],
      picks: [{ id: 'banana', qty: 1 }],
      people: 3,
      infants: 1,
    })
    expect(price.addonsMinor).toBe(1500 * 3)
    expect(payingPartySize(basic, 3, { infants: 1 })).toBe(3)
  })

  it('never drops below one paying person, whatever the client sends', () => {
    expect(payingPartySize(kids, 2, { infants: 9 })).toBe(1)
    expect(payingPartySize(kids, 3, { children: 2, infants: 9 })).toBe(3)
  })

  it('per-booking and quantity add-ons are unaffected by infants', () => {
    const boat = addon({ id: 'boat', pricing: 'per_booking', priceMinor: 5000 })
    const price = priceBooking({
      pkg: kids,
      addons: [boat],
      picks: [{ id: 'boat', qty: 1 }],
      people: 3,
      infants: 1,
    })
    expect(price.addonsMinor).toBe(5000)
  })
})

describe('seasonal prices in priceBooking (phase 2)', () => {
  const seasonal: PackageRule = {
    ...basic,
    childPriceMinor: 2000,
    seasons: [
      {
        fromDate: '2026-07-01',
        toDate: '2026-08-31',
        priceMinor: 6000,
        childPriceMinor: 3000,
        weekdays: [],
        label: 'Summer',
      },
    ],
  }

  it('uses the price in force on the travel date', () => {
    const summer = priceBooking({
      pkg: seasonal,
      addons: [],
      picks: [],
      people: 3,
      children: 1,
      travelDate: '2026-08-12',
    })
    expect(summer.totalMinor).toBe(6000 * 2 + 3000)
    expect(summer.unitPriceMinor).toBe(6000)
    expect(summer.seasonLabel).toBe('Summer')
    const autumn = priceBooking({
      pkg: seasonal,
      addons: [],
      picks: [],
      people: 3,
      children: 1,
      travelDate: '2026-10-12',
    })
    expect(autumn.totalMinor).toBe(4500 * 2 + 2000)
    expect(autumn.seasonLabel).toBeNull()
  })

  it('without a travel date the base price applies', () => {
    expect(priceBooking({ pkg: seasonal, addons: [], picks: [], people: 1 }).totalMinor).toBe(4500)
  })
})

describe('add-ons a package already includes', () => {
  it('are not offered with that package, and are offered with the others', () => {
    expect(offeredAddons(ADDONS, plus).map((a) => a.id)).toEqual([
      'photo',
      'extra-ride',
      'video',
      'edit',
    ])
    expect(offeredAddons(ADDONS, basic)).toEqual(ADDONS)
    expect(offeredAddons(ADDONS, null)).toEqual(ADDONS)
    expect(includedAddons(ADDONS, family).map((a) => a.id)).toEqual(['banana'])
    expect(includedAddons(ADDONS, basic)).toEqual([])
  })
  it('switching to a package that includes a picked add-on drops it from the price', () => {
    const picks = [
      { id: 'banana', qty: 1 },
      { id: 'photo', qty: 1 },
    ]
    const before = resolveAddons(ADDONS, basic, picks)
    expect(before.accepted.map((p) => p.id)).toEqual(['banana', 'photo'])
    const after = resolveAddons(ADDONS, plus, picks)
    expect(after.accepted).toEqual([{ id: 'photo', qty: 1 }])
    const price = priceBooking({ pkg: plus, people: 2, addons: ADDONS, picks })
    const charged = price.lines.filter((l) => l.kind === 'addon' && !l.included)
    expect(charged.map((l) => l.refId)).toEqual(['photo'])
    expect(price.lines.some((l) => l.refId === 'banana' && l.totalMinor > 0)).toBe(false)
  })
})
