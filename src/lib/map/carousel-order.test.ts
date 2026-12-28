import { describe, expect, it } from 'vitest'

import { densestPlace, routeLine, stepsKm, sweepOrder } from './carousel-order'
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

describe('routeLine', () => {
  const p = (id: string, lat: number, lon: number) => ({ id, lat, lon })
  // Live activities, 20 Dec 2026 (rounded): most carry no area label.
  const places = [
    p('ubud-swing', -8.47, 115.27),
    p('lovina', -8.16, 115.03),
    p('canggu-golf', -8.65, 115.13),
    p('uluwatu-kecak', -8.83, 115.09),
    p('ubud-forest', -8.52, 115.26),
    p('bedugul-gate', -8.28, 115.16),
    p('sanur-horse', -8.69, 115.26),
    p('tanah-lot', -8.62, 115.09),
    p('batur', -8.24, 115.38),
    p('gwk', -8.81, 115.17),
    p('tegallalang', -8.43, 115.28),
    p('nusa-dua-jetski', -8.77, 115.22),
    p('wanagiri', -8.25, 115.12),
    p('kuta-waterbom', -8.73, 115.17),
    p('tirta-gangga', -8.41, 115.59),
    p('denpasar-park', -8.64, 115.21),
    p('jatiluwih', -8.37, 115.13),
    p('besakih', -8.37, 115.45),
  ]

  it('keeps every place once', () => {
    const order = routeLine(places)
    expect(new Set(order.map((one) => one.id))).toEqual(new Set(places.map((one) => one.id)))
  })

  it('is shorter than the nearest-neighbour walk, with no longer jump', () => {
    const line = stepsKm(routeLine(places))
    const greedy = stepsKm(sweepOrder(places, places[0]!, places[0]!.id))
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
    expect(sum(line)).toBeLessThan(sum(greedy) * 0.9)
    expect(Math.max(...line)).toBeLessThanOrEqual(Math.max(...greedy))
  })

  it('walks one area before the next', () => {
    const ids = routeLine(places).map((one) => one.id)
    const at = (id: string) => ids.indexOf(id)
    // Ubud's places sit side by side, as do the north's and the south's.
    expect(Math.abs(at('ubud-swing') - at('tegallalang'))).toBeLessThanOrEqual(2)
    expect(Math.abs(at('ubud-forest') - at('ubud-swing'))).toBeLessThanOrEqual(2)
    expect(Math.abs(at('gwk') - at('uluwatu-kecak'))).toBeLessThanOrEqual(2)
    expect(Math.abs(at('wanagiri') - at('bedugul-gate'))).toBeLessThanOrEqual(1)
  })

  it('starts at its southern end', () => {
    const order = routeLine(places)
    expect(order[0]!.lat).toBeLessThan(order.at(-1)!.lat)
    expect(order[0]!.id).toBe('uluwatu-kecak')
  })

  it('does not depend on the input order', () => {
    const a = routeLine(places).map((one) => one.id)
    const b = routeLine([...places].reverse()).map((one) => one.id)
    expect(b).toEqual(a)
  })
})
