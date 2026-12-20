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

/** Neighbours tried per place when shortening the line. */
const NEIGHBOURS = 10

/**
 * The cards as one line over the island (owner, 20 Dec 2026, live data: most
 * places carry no area, so grouping by label could not keep the swipe smooth
 * — Sukawati → Kintamani → Bedugul → Ubud → Tabanan → Denpasar).
 *
 * One short path through every place, both ends free: nearest neighbour from
 * an outermost place, then 2-opt and or-opt moves until none helps. A short
 * path has no crossings and no back-and-forth, so the next card is the next
 * place along the way, area after area. The order does not depend on where
 * the visitor starts: the carousel opens on their card in the middle of the
 * line and a swipe either way walks on from there; tapping a pin jumps along
 * the same line instead of re-ordering the cards under the visitor's thumb.
 *
 * Deterministic. O(n²) per pass, a handful of passes: a few ms for the few
 * hundred places of one result set.
 */
export function routeLine<T extends Located>(places: readonly T[]): T[] {
  const n = places.length
  if (n < 3) return [...places]
  const mid = {
    lat: places.reduce((sum, p) => sum + p.lat, 0) / n,
    lon: places.reduce((sum, p) => sum + p.lon, 0) / n,
  }
  let far = places[0]!
  for (const one of places) if (d2(one, mid) > d2(far, mid)) far = one
  const path = sweepOrder(places, far, far.id)
  const dist = (a: T | undefined, b: T | undefined) =>
    a === undefined || b === undefined ? 0 : Math.sqrt(d2(a, b))
  // Moves are only tried towards a place's nearest neighbours: a good move
  // joins near places, and it keeps a pass at O(n·K) instead of O(n²).
  const K = Math.min(NEIGHBOURS, n - 1)
  const near = new Map<T, T[]>()
  for (const one of places) {
    near.set(
      one,
      places
        .filter((other) => other !== one)
        .map((other) => ({ other, d: d2(one, other) }))
        .sort((x, y) => x.d - y.d)
        .slice(0, K)
        .map((x) => x.other),
    )
  }
  const pos = new Map<T, number>()
  const index = (from = 0, to = n - 1) => {
    for (let i = from; i <= to; i += 1) pos.set(path[i]!, i)
  }
  index()
  const reverse = (lo: number, hi: number) => {
    for (let a = lo, b = hi; a < b; a += 1, b -= 1) {
      const t = path[a]!
      path[a] = path[b]!
      path[b] = t
    }
    index(lo, hi)
  }
  const EPS = 1e-12
  for (let pass = 0; pass < 60; pass += 1) {
    let improved = false
    // 2-opt: reverse path[i+1..j] when a–c + b–d is shorter than a–b + c–d.
    for (let i = 0; i < n - 1; i += 1) {
      const a = path[i]!
      for (const c of near.get(a)!) {
        const j = pos.get(c)!
        if (j <= i + 1) continue
        const b = path[i + 1]!
        const d = path[j + 1]
        if (dist(a, c) + dist(b, d) + EPS < dist(a, b) + dist(c, d)) {
          reverse(i + 1, j)
          improved = true
          break
        }
      }
    }
    // Free ends: turn a head or a tail round when that shortens the line.
    for (let j = 1; j < n - 1; j += 1) {
      if (dist(path[0], path[j + 1]) + EPS < dist(path[j], path[j + 1])) {
        reverse(0, j)
        improved = true
      }
    }
    for (let i = 1; i < n - 1; i += 1) {
      if (dist(path[i], path[n - 1]) + EPS < dist(path[i], path[i + 1])) {
        reverse(i + 1, n - 1)
        improved = true
      }
    }
    // Or-opt: move a run of 1–3 places next to a near place (either way round).
    for (let len = 1; len <= 3; len += 1) {
      for (let i = 0; i + len <= n; i += 1) {
        const head = path[i]!
        const tail = path[i + len - 1]!
        const prev = path[i - 1]
        const next = path[i + len]
        const cut = dist(prev, head) + dist(tail, next) - dist(prev, next)
        if (cut <= EPS) continue
        let best = -2
        let gain = EPS
        let flip = false
        const spots = new Set<number>([-1, n - 1])
        for (const one of [...near.get(head)!, ...near.get(tail)!]) {
          const k = pos.get(one)!
          spots.add(k)
          spots.add(k - 1)
        }
        // Insert between path[k] and path[k+1]; k = -1 is the very front.
        for (const k of spots) {
          if (k < -1 || k >= n || (k >= i - 1 && k < i + len)) continue
          const p = path[k]
          const q = path[k + 1]
          const base = dist(p, q)
          const keep = dist(p, head) + dist(tail, q) - base
          const back = dist(p, tail) + dist(head, q) - base
          if (cut - keep > gain) {
            gain = cut - keep
            best = k
            flip = false
          }
          if (cut - back > gain) {
            gain = cut - back
            best = k
            flip = true
          }
        }
        if (best > -2) {
          const run = path.splice(i, len)
          if (flip) run.reverse()
          path.splice(best < i ? best + 1 : best + 1 - len, 0, ...run)
          index()
          improved = true
        }
      }
    }
    if (!improved) break
  }
  // West end first, so the same places always read the same way.
  if (path[0]!.lon > path[n - 1]!.lon) path.reverse()
  return path
}
