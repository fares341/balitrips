/**
 * The order of the cards under the map (owner, Nov 2026 — iPhone video: the
 * cards ran Canggu → Nusa Penida → Gilimanuk → the north coast, so every
 * swipe was a flight across the island).
 *
 * The old order was one nearest-neighbour chain from the API's first place,
 * built once per result set: the visitor looking at Ubud got cards from
 * Canggu, and a few swipes in the chain's tail jumped between the stragglers
 * it had left behind all over the island.
 *
 * The cards now start at an anchor — the pin the visitor tapped, the pin in
 * the middle of what they panned to, or their own position — and walk to the
 * nearest unvisited place from there. The explorer re-anchors on every tap,
 * pan and filter, so a visitor is always near the start of a walk, where the
 * steps are short (measured on the live places from 21 anchors, first 30
 * swipes: 1.6 km on average). Tried and rejected: pulling the walk towards
 * the anchor (longer first steps) and 2-opt (a shorter tour overall, but
 * longer steps near the start, where visitors actually swipe).
 *
 * Pure and deterministic (ties keep the input order), O(n²) — a few ms for
 * the few hundred places of one result set.
 */

import type { LatLon } from './distance'

interface Located {
  id: string
  lat: number
  lon: number
}

/** Squared equirectangular distance (good enough for ordering, ~100 km). */
function d2(a: LatLon, b: LatLon): number {
  const cos = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)
  const dx = (a.lon - b.lon) * cos
  const dy = a.lat - b.lat
  return dx * dx + dy * dy
}

/**
 * The cards in swipe order from `anchor`: the place nearest to it first (or
 * the place `firstId`, when it is one of them), then outwards one neighbour
 * at a time.
 */
export function sweepOrder<T extends Located>(
  places: readonly T[],
  anchor: LatLon,
  firstId: string | null = null,
  maxStepKm = Infinity,
): T[] {
  if (places.length < 2) return [...places]
  const left = [...places]
  let start = firstId === null ? -1 : left.findIndex((one) => one.id === firstId)
  if (start < 0) {
    let best = Infinity
    for (let i = 0; i < left.length; i += 1) {
      const d = d2(anchor, left[i]!)
      if (d < best) {
        best = d
        start = i
      }
    }
  }
  const out: T[] = [left.splice(start, 1)[0]!]
  let here: LatLon = out[0]!
  while (left.length > 0) {
    let best = 0
    let bestCost = Infinity
    for (let i = 0; i < left.length; i += 1) {
      const p = left[i]!
      const cost = d2(here, p)
      if (cost < bestCost) {
        bestCost = cost
        best = i
      }
    }
    // The walk stops where the next place is a flight away (owner, 12 Dec:
    // swiping on from Ubud's last restaurant flew the map to Kintamani, from
    // Nusa Dua to Karangasem). The other areas come back as cards when the
    // visitor pans or taps there — the explorer re-anchors on both.
    if (Math.sqrt(bestCost) * KM_PER_DEG > maxStepKm) break
    here = left.splice(best, 1)[0]!
    out.push(here as T)
  }
  return out
}

/** Kilometres per degree of latitude (the d2 units). */
const KM_PER_DEG = 111.32

/** Step lengths (km) between consecutive cards: for tests and reports. */
export function stepsKm(places: readonly LatLon[]): number[] {
  const out: number[] = []
  for (let i = 1; i < places.length; i += 1) {
    out.push(Math.sqrt(d2(places[i - 1]!, places[i]!)) * KM_PER_DEG)
  }
  return out
}

/**
 * Where the cards start before the visitor has tapped, panned or asked for
 * «Near me» (owner, 18 Dec 2026): the place with the most others within
 * `radiusKm` — the heart of the busiest area — instead of whichever place the
 * API listed first (that put a lone pin in the far east, Lempuyang, first).
 * Ties keep the input order. O(n²): a few ms for a few hundred places.
 */
export function densestPlace<T extends Located>(places: readonly T[], radiusKm = 5): T | null {
  if (places.length === 0) return null
  const r = radiusKm / KM_PER_DEG
  const r2 = r * r
  let best = places[0]!
  let bestCount = -1
  for (const one of places) {
    let count = 0
    for (const other of places) if (d2(one, other) <= r2) count += 1
    if (count > bestCount) {
      bestCount = count
      best = one
    }
  }
  return best
}

/**
 * The cards area by area (owner, 20 Dec 2026 — iPhone video: Ubud → Kintamani
 * → Denpasar → the Bukit in four swipes, the map racing north and south).
 * A nearest-neighbour chain over the whole island wanders between areas; this
 * walks one area to its end before the next, and the next area is always the
 * one closest to the area just finished.
 *
 * Within an area: the usual walk (`sweepOrder`) from where the visitor is
 * (the first area) or from the place nearest the last card (the others).
 * Places without an area go with the area whose centre is nearest.
 */
export function areaTour<T extends Located & { area: string | null }>(
  places: readonly T[],
  from: LatLon,
  firstId: string | null,
): T[] {
  if (places.length < 2) return [...places]
  const groups = new Map<string, T[]>()
  for (const one of places) {
    if (one.area === null) continue
    const list = groups.get(one.area)
    if (list) list.push(one)
    else groups.set(one.area, [one])
  }
  if (groups.size === 0) return sweepOrder(places, from, firstId)
  const centre = (list: readonly T[]): LatLon => ({
    lat: list.reduce((s, p) => s + p.lat, 0) / list.length,
    lon: list.reduce((s, p) => s + p.lon, 0) / list.length,
  })
  const centres = new Map([...groups].map(([key, list]) => [key, centre(list)]))
  for (const one of places) {
    if (one.area !== null) continue
    let best = ''
    let bestD = Infinity
    for (const [key, c] of centres) {
      const d = d2(one, c)
      if (d < bestD) {
        bestD = d
        best = key
      }
    }
    groups.get(best)!.push(one)
  }
  // First area: the first place's, else the one nearest the visitor.
  const first = firstId === null ? undefined : places.find((one) => one.id === firstId)
  let key =
    first !== undefined
      ? ([...groups].find(([, list]) => list.includes(first))?.[0] ?? '')
      : [...centres].reduce((a, b) => (d2(from, b[1]) < d2(from, a[1]) ? b : a))[0]
  const out: T[] = []
  let at: LatLon = from
  let lead: string | null = firstId
  while (key !== '') {
    const walk = sweepOrder(groups.get(key)!, at, lead)
    out.push(...walk)
    const done = key
    groups.delete(key)
    at = walk[walk.length - 1] ?? at
    lead = null
    const here = centres.get(done)!
    key = ''
    let bestD = Infinity
    for (const [next] of groups) {
      const d = d2(here, centres.get(next)!)
      if (d < bestD) {
        bestD = d
        key = next
      }
    }
  }
  return out
}
