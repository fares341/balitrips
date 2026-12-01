/**
 * The owner's Google Maps lists → the map (Dec 2026), the pure part.
 *
 * Mr. Saeed keeps one Google Maps list per map category (11 restaurant
 * lists, breakfast, specialty coffee, chocolate & ice cream, markets, malls,
 * mosques, waterfalls, beaches, kids' play, activities, hospitals, spa,
 * ladies' salons) and asked the map to show exactly those places. The
 * contractor matched every list entry with the map inventory and wrote one
 * plan row per place; `scripts/apply-owner-lists.ts` applies it.
 *
 *   plan.csv  action,slug,category,extra,sections,name_en,name_ar,name_id,
 *             lat,lon,list,cid,short_ar,short_en,short_id
 *
 *   action    update (an existing place, by slug) | create (a new place)
 *   category  the place's main category key (`restaurants`, `breakfast`…)
 *   extra     more main categories it is listed under, `;`-separated
 *   sections  restaurant sections without the prefix (`italian;steak`)
 *
 * Nothing here touches the database; the script does the IO.
 */

import { parseCsv } from '@/lib/integrations/csv'

import { IMPORT_BOUNDS } from '@/lib/place-content/new-places'

import { RESTAURANT_SECTIONS, RESTAURANTS_KEY } from './sections'

export type PlanAction = 'update' | 'create'

export interface PlanRow {
  line: number
  action: PlanAction
  slug: string
  category: string
  extra: string[]
  /** Full section keys (`restaurants-italian`). */
  sections: string[]
  name: { en: string; ar: string; id: string }
  lat: number | null
  lon: number | null
  list: string
  cid: string
  short: { ar: string; en: string; id: string }
}

export interface PlanProblem {
  line: number
  slug: string
  reason: string
}

const SLUG = /^[a-z0-9][a-z0-9-]*$/
const KEY = /^[a-z0-9][a-z0-9-]*$/

const splitKeys = (value: string) =>
  value
    .split(/[;|]/)
    .map((one) => one.trim().toLowerCase())
    .filter(Boolean)

/**
 * Parse and check plan.csv against the active category keys. Bad rows come
 * back as problems (never thrown); a slug may appear once.
 */
export function parsePlan(
  text: string,
  categoryKeys: ReadonlySet<string>,
): { rows: PlanRow[]; problems: PlanProblem[]; headerProblem: string | null } {
  const raw = parseCsv(text)
  const header = (raw[0] ?? []).map((h) => h.trim().toLowerCase().replace(/^﻿/, ''))
  const required = ['action', 'slug', 'category']
  const missing = required.filter((c) => !header.includes(c))
  if (missing.length > 0)
    return { rows: [], problems: [], headerProblem: `missing column(s): ${missing.join(', ')}` }
  const index = new Map(header.map((h, i) => [h, i]))

  const rows: PlanRow[] = []
  const problems: PlanProblem[] = []
  const seen = new Set<string>()
  raw.slice(1).forEach((cells, i) => {
    const line = i + 2
    const get = (col: string) => (cells[index.get(col) ?? -1] ?? '').trim()
    if (cells.every((c) => c.trim() === '')) return
    const slug = get('slug').toLowerCase()
    const bad = (reason: string) => problems.push({ line, slug, reason })

    const action = get('action').toLowerCase()
    if (action !== 'update' && action !== 'create') return bad(`unknown action "${action}"`)
    if (!SLUG.test(slug) || slug.length > 128) return bad('invalid slug')
    if (seen.has(slug)) return bad('slug twice in the plan')
    seen.add(slug)

    const category = get('category').toLowerCase()
    if (!categoryKeys.has(category)) return bad(`unknown category "${category}"`)
    const extra = [...new Set(splitKeys(get('extra')))].filter((key) => key !== category)
    const unknownExtra = extra.filter((key) => !KEY.test(key) || !categoryKeys.has(key))
    if (unknownExtra.length > 0) return bad(`unknown extra category ${unknownExtra.join(', ')}`)

    const sectionNames = [...new Set(splitKeys(get('sections')))]
    const unknownSection = sectionNames.filter(
      (s) => !(RESTAURANT_SECTIONS as readonly string[]).includes(s),
    )
    if (unknownSection.length > 0) return bad(`unknown section ${unknownSection.join(', ')}`)
    if (sectionNames.length > 0 && category !== RESTAURANTS_KEY)
      return bad('sections need the restaurants category')

    const nameEn = get('name_en')
    let lat: number | null = null
    let lon: number | null = null
    if (get('lat') !== '' || get('lon') !== '') {
      lat = Number.parseFloat(get('lat'))
      lon = Number.parseFloat(get('lon'))
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return bad('lat/lon not numbers')
      if (
        lat < IMPORT_BOUNDS.minLat ||
        lat > IMPORT_BOUNDS.maxLat ||
        lon < IMPORT_BOUNDS.minLon ||
        lon > IMPORT_BOUNDS.maxLon
      )
        return bad(`lat/lon ${lat},${lon} outside Bali`)
    }
    if (action === 'create') {
      if (nameEn === '') return bad('name_en is empty')
      if (lat === null || lon === null) return bad('a new place needs lat/lon')
    }

    rows.push({
      line,
      action,
      slug,
      category,
      extra,
      sections: sectionNames.map((s) => `${RESTAURANTS_KEY}-${s}`),
      name: {
        en: nameEn.slice(0, 200),
        ar: get('name_ar').slice(0, 200),
        id: get('name_id').slice(0, 200),
      },
      lat,
      lon,
      list: get('list').slice(0, 300),
      cid: /^\d{1,24}$/.test(get('cid')) ? get('cid') : '',
      short: { ar: get('short_ar'), en: get('short_en'), id: get('short_id') },
    })
  })
  return { rows, problems, headerProblem: null }
}

/** What a set difference asks for: keys to add and keys to remove. */
export function diffKeys(
  before: readonly string[],
  after: readonly string[],
): { add: string[]; remove: string[] } {
  const a = new Set(before)
  const b = new Set(after)
  return {
    add: [...b].filter((k) => !a.has(k)).sort(),
    remove: [...a].filter((k) => !b.has(k)).sort(),
  }
}

/** Google Maps link for a list entry's CID (kept in internal notes). */
export function mapsLinkFor(cid: string): string {
  return cid === '' ? '' : `https://maps.google.com/?cid=${cid}`
}
