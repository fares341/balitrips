import { describe, expect, it } from 'vitest'

import {
  autoPick,
  carPriceMinor,
  carsFor,
  sameInEveryZone,
  TRANSPORT_ZONE_KEYS,
  offersFor,
  transportLine,
  type TransportCar,
  zoneNear,
} from './price'

const car = (over: Partial<TransportCar>): TransportCar => ({
  id: 'std',
  key: 'standard',
  name: { ar: 'عادية', en: 'Standard', id: 'Standar' },
  imageUrl: null,
  capacity: 5,
  pricing: 'day',
  status: 'active',
  costCurrency: 'SAR',
  markupPct: 10,
  costs: { south: { '0': 12_500 }, batur: { '0': 17_500 } },
  overtimeCostMinor: null,
  sortOrder: 0,
  ...over,
})

const classic = car({
  id: 'cls',
  key: 'classic',
  capacity: 2,
  pricing: 'hours',
  luxury: true,
  costCurrency: 'IDR',
  markupPct: 15,
  costs: {
    south: { '6': 315_000_000, '8': 405_000_000 },
    north: { '8': 472_500_000 },
  },
  overtimeCostMinor: 50_000_000,
  sortOrder: 3,
})

describe('transport prices (owner, Dec 2026)', () => {
  it('adds the markup and rounds up to a whole riyal', () => {
    // 125 + 10% = 137.50 → 138
    expect(carPriceMinor(car({}), 'south', 0, 4800)).toBe(13_800)
    // 175 + 10% = 192.50 → 193
    expect(carPriceMinor(car({}), 'batur', 0, 4800)).toBe(19_300)
    expect(carPriceMinor(car({}), 'kuta', 0, 4800)).toBeNull()
  })

  it('converts an IDR cost at the Studio rate', () => {
    // 4,050,000 IDR ÷ 4,800 = 843.75 SAR, +15% = 970.31 → 971
    expect(carPriceMinor(classic, 'south', 8, 4800)).toBe(97_100)
    expect(carPriceMinor(classic, 'south', 3, 4800)).toBeNull()
  })

  it('books as many everyday cars as the party needs; a luxury car carries its seats only', () => {
    expect(carsFor(car({}), 5)).toBe(1)
    expect(carsFor(car({}), 6)).toBe(2)
    expect(carsFor(car({ pricing: 'hours' }), 6)).toBe(2)
    expect(carsFor(classic, 2)).toBe(1)
    expect(carsFor(classic, 3)).toBeNull()
  })

  it('auto-picks an everyday hourly car by its 10-hour price, never a luxury one', () => {
    const avanza = car({
      id: 'av',
      key: 'midori-avanza',
      pricing: 'hours',
      costs: { south: { '6': 19_900, '10': 21_400 } },
    })
    const offers = offersFor([classic, avanza], 'south', 4800)
    expect(autoPick(offers, 4)?.id).toBe('av')
    expect(autoPick(offersFor([classic], 'south', 4800), 2)).toBeNull()
  })

  it('picks the cheapest day car for the party', () => {
    const alphard = car({
      id: 'alph',
      key: 'alphard',
      capacity: 6,
      costs: { south: { '0': 67_500 } },
      sortOrder: 1,
    })
    const offers = offersFor([classic, alphard, car({})], 'south', 4800)
    expect(offers.map((o) => o.id)).toEqual(['std', 'alph', 'cls'])
    expect(autoPick(offers, 4)?.id).toBe('std')
    // 6 people: two standard cars (276) still cost less than one Alphard (743).
    expect(autoPick(offers, 6)?.id).toBe('std')
  })

  it('refuses what cannot be sold', () => {
    expect(transportLine(car({}), 'south', 6, null, 4800)).toEqual({
      ok: true,
      unitMinor: 13_800,
      cars: 2,
      hours: 0,
    })
    expect(transportLine(car({ status: 'soon' }), 'south', 2, null, 4800)).toEqual({
      ok: false,
      reason: 'unknown',
    })
    expect(transportLine(car({}), null, 2, null, 4800)).toEqual({ ok: false, reason: 'zone' })
    expect(transportLine(classic, 'south', 3, 8, 4800)).toEqual({ ok: false, reason: 'size' })
    expect(transportLine(classic, 'south', 2, 2, 4800)).toEqual({ ok: false, reason: 'hours' })
  })

  it('prices the trip from the farther of where they stay and where the activity is', () => {
    // Staying in the south, activity at Batur: the Batur day (193), not the south one (138).
    expect(transportLine(car({}), 'south', 2, null, 4800, 'batur')).toMatchObject({
      unitMinor: 19_300,
    })
    expect(transportLine(car({}), 'batur', 2, null, 4800, 'south')).toMatchObject({
      unitMinor: 19_300,
    })
    // A stay zone with no price leaves the activity's price.
    expect(transportLine(car({}), 'south', 2, null, 4800, 'kuta')).toMatchObject({
      unitMinor: 13_800,
    })
    expect(transportLine(classic, 'south', 2, 8, 4800, 'north')).toMatchObject({
      unitMinor: 113_300,
    })
  })

  it('finds the zone of a place in Bali, and none outside it', () => {
    expect(zoneNear(-8.7975, 115.2321)).toBe('south') // The Mulia, Nusa Dua
    expect(zoneNear(-8.6905, 115.1683)).toBe('kuta') // Seminyak
    expect(zoneNear(-8.5069, 115.2625)).toBe('ubud') // Ubud
    expect(zoneNear(-8.2415, 115.3752)).toBe('batur')
    expect(zoneNear(-6.2, 106.82)).toBeNull() // Jakarta
  })

  it('knows when no car price depends on the zone', () => {
    const all = (p: Partial<Record<number, number>>) =>
      Object.fromEntries(TRANSPORT_ZONE_KEYS.map((z) => [z, p]))
    expect(sameInEveryZone([{ byZone: all({ 6: 100, 10: 120 }) }])).toBe(true)
    expect(sameInEveryZone([{ byZone: { ...all({ 6: 100 }), south: { 6: 90 } } }])).toBe(false)
    expect(sameInEveryZone([{ byZone: { south: { 6: 100 } } }])).toBe(false)
  })
})
