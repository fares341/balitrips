import { describe, expect, it } from 'vitest'

import { areaTour, densestPlace, stepsKm, sweepOrder } from './carousel-order'
import { nearestChain } from './explore'

const at = (id: string, lat: number, lon: number) => ({ id, lat, lon })

// A small Bali: Canggu, Seminyak, Kuta (south-west), Ubud (centre), Nusa
// Penida (east, over the sea), Gilimanuk (far west), Lovina (north coast).
const BALI = [
  at('lovina', -8.159, 115.025),
  at('canggu', -8.648, 115.138),
  at('gilimanuk', -8.177, 114.441),
  at('seminyak', -8.691, 115.168),
  at('penida', -8.727, 115.544),
  at('kuta', -8.718, 115.169),
  at('ubud', -8.507, 115.263),
  at('ubud-2', -8.51, 115.27),
  at('canggu-2', -8.652, 115.13),
]

describe('sweepOrder', () => {
  it('starts at the place nearest the anchor', () => {
    const order = sweepOrder(BALI, { lat: -8.5, lon: 115.26 })
    expect(order[0]!.id).toBe('ubud')
    expect(order[1]!.id).toBe('ubud-2')
  })

  it('starts at the chosen place when given, then its nearest neighbours', () => {
    const order = sweepOrder(BALI, BALI[1]!, 'canggu')
    expect(order.map((one) => one.id).slice(0, 4)).toEqual([
      'canggu',
      'canggu-2',
      'seminyak',
      'kuta',
    ])
  })

  it('keeps every place exactly once', () => {
    const order = sweepOrder(BALI, { lat: -8.7, lon: 115.2 })
    expect(order).toHaveLength(BALI.length)
    expect(new Set(order.map((one) => one.id)).size).toBe(BALI.length)
  })

  it('the first swipes from Canggu stay in the south-west (no flight across the island)', () => {
    const order = sweepOrder(BALI, BALI[1]!, 'canggu')
    const first = stepsKm(order.slice(0, 4))
    for (const km of first) expect(km).toBeLessThan(7)
  })

  it('follows the visitor: anchored on Ubud the cards no longer start in Canggu', () => {
    // The old order started at the API's first place wherever the visitor looked.
    expect(nearestChain(BALI)[0]!.id).toBe('lovina')
    expect(sweepOrder(BALI, { lat: -8.506, lon: 115.262 })[0]!.id).toBe('ubud')
  })

  it('is deterministic and leaves its input alone', () => {
    const copy = [...BALI]
    expect(sweepOrder(BALI, { lat: -8.6, lon: 115.2 })).toEqual(
      sweepOrder(BALI, { lat: -8.6, lon: 115.2 }),
    )
    expect(BALI).toEqual(copy)
  })

  it('handles tiny lists and an unknown first id', () => {
    expect(sweepOrder([], { lat: 0, lon: 0 })).toEqual([])
    expect(sweepOrder([BALI[0]!], { lat: 0, lon: 0 })).toEqual([BALI[0]])
    expect(sweepOrder(BALI, { lat: -8.177, lon: 114.441 }, 'gone')[0]!.id).toBe('gilimanuk')
  })
})

describe('stepsKm', () => {
  it('measures Canggu → Seminyak as a few km', () => {
    const [km] = stepsKm([BALI[1]!, BALI[3]!])
    expect(km).toBeGreaterThan(4)
    expect(km).toBeLessThan(7)
  })
})

describe('sweepOrder maxStepKm', () => {
  it('stops the walk at the first step longer than the limit', () => {
    const ubud = [
      { id: 'u1', lat: -8.5069, lon: 115.2625 },
      { id: 'u2', lat: -8.51, lon: 115.265 },
      { id: 'u3', lat: -8.505, lon: 115.27 },
    ]
    const kintamani = { id: 'k1', lat: -8.2425, lon: 115.3245 }
    const ids = sweepOrder([...ubud, kintamani], ubud[0]!, 'u1', 8).map((one) => one.id)
    expect(ids).toEqual(['u1', 'u2', 'u3'])
  })

  it('keeps every place without a limit', () => {
    const list = [
      { id: 'a', lat: -8.5, lon: 115.26 },
      { id: 'b', lat: -8.24, lon: 115.32 },
    ]
    expect(sweepOrder(list, list[0]!, 'a')).toHaveLength(2)
  })
})

describe('densestPlace', () => {
  it('starts in the busiest area, not at a lone far pin', () => {
    const lone = { id: 'lone', lat: -8.39, lon: 115.63 }
    const cluster = [0, 1, 2, 3].map((i) => ({ id: `c${i}`, lat: -8.7 + i * 0.005, lon: 115.17 }))
    expect(densestPlace([lone, ...cluster])?.id).toBe('c0')
    expect(densestPlace([])).toBeNull()
  })
})

describe('areaTour', () => {
  const p = (id: string, area: string | null, lat: number, lon: number) => ({ id, area, lat, lon })
  const places = [
    p('kin1', 'Kintamani', -8.25, 115.35),
    p('ubud1', 'Ubud', -8.51, 115.26),
    p('buk1', 'Bukit', -8.81, 115.15),
    p('ubud2', 'Ubud', -8.5, 115.27),
    p('den1', 'Denpasar', -8.66, 115.22),
    p('ubud3', 'Ubud', -8.52, 115.25),
    p('kin2', 'Kintamani', -8.26, 115.36),
    p('buk2', 'Bukit', -8.82, 115.16),
    p('lone', null, -8.505, 115.265),
  ]

  it('walks one area to its end, then the nearest area', () => {
    const order = areaTour(places, places[1]!, 'ubud1').map((one) => one.area ?? 'Ubud')
    // Ubud (with the place that has no area) first, then no area twice.
    const runs = order.filter((a, i) => i === 0 || a !== order[i - 1])
    expect(runs).toEqual(['Ubud', 'Denpasar', 'Bukit', 'Kintamani'])
    expect(order.slice(0, 4).every((a) => a === 'Ubud')).toBe(true)
    expect(order).toHaveLength(places.length)
  })

  it('starts at the given place', () => {
    expect(areaTour(places, places[0]!, 'kin1')[0]!.id).toBe('kin1')
  })
})

describe('areaTour with a wide area label', () => {
  const p = (id: string, area: string | null, lat: number, lon: number) => ({ id, area, lat, lon })
  // «Bali» labels places all over the island (as on the live map, 20 Dec 2026).
  const places = [
    p('ker', 'Canggu', -8.66, 115.15),
    p('cang2', 'Canggu', -8.65, 115.14),
    p('cang3', 'Canggu', -8.64, 115.13),
    p('para', 'Bali', -8.81, 115.1),
    p('uluwatu1', 'Uluwatu', -8.82, 115.09),
    p('uluwatu2', 'Uluwatu', -8.83, 115.1),
    p('glass', 'Bali', -8.47, 115.34),
    p('wanagiri', 'Bali', -8.25, 115.12),
    p('ubud1', 'Ubud', -8.51, 115.26),
    p('ubud2', 'Ubud', -8.5, 115.27),
    p('ubud3', 'Bali', -8.505, 115.265),
  ]

  it('never jumps back to an area it already left', () => {
    const order = areaTour(places, places[0]!, 'ker')
    expect(order).toHaveLength(places.length)
    const where = (id: string) =>
      id.startsWith('ubud') ? 'Ubud' : id.startsWith('uluwatu') || id === 'para' ? 'South' : id
    const runs = order
      .map((one) => where(one.id))
      .filter((a, i, all) => i === 0 || a !== all[i - 1])
    expect(new Set(runs).size).toBe(runs.length)
    // The paragliding place rides with Uluwatu, the third «Bali» place with Ubud.
    expect(runs.filter((r) => r === 'South')).toHaveLength(1)
  })
})
