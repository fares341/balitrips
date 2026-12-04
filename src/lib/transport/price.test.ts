import { describe, expect, it } from 'vitest'

import {
  autoPick,
  carPriceMinor,
  carsFor,
  offersFor,
  transportLine,
  type TransportCar,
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
  costCurrency: 'IDR',
  markupPct: 15,
  costs: { south: { '2': 225_000_000, '4': 315_000_000, '8': 405_000_000 } },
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
    // 2,250,000 IDR ÷ 4,800 = 468.75 SAR, +15% = 539.06 → 540
    expect(carPriceMinor(classic, 'south', 2, 4800)).toBe(54_000)
    expect(carPriceMinor(classic, 'south', 3, 4800)).toBeNull()
  })

  it('books as many day cars as the party needs; an hourly car carries its seats only', () => {
    expect(carsFor(car({}), 5)).toBe(1)
    expect(carsFor(car({}), 6)).toBe(2)
    expect(carsFor(classic, 2)).toBe(1)
    expect(carsFor(classic, 3)).toBeNull()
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
    expect(transportLine(classic, 'south', 3, 2, 4800)).toEqual({ ok: false, reason: 'size' })
    expect(transportLine(classic, 'south', 2, 5, 4800)).toEqual({ ok: false, reason: 'hours' })
  })
})
