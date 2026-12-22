'use server'

import { bookActivityAction } from '../activities/[slug]/actions'
import { loadPhotographer } from '@/lib/photographer/load'
import { packageAllows, photoPackage, type PhotoArea } from '@/lib/photographer/packages'

export type BookPhotographerResult =
  | { ok: true; itemCount: number }
  | { ok: false; code: 'invalid' | 'area' | 'notice' | 'closed' | 'error' }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
/** Up to two weeks of shooting in one go. */
const MAX_DAYS = 14

/**
 * Books the photographer: one trip line per shooting day (the package price is
 * per day), after the package's area and notice rules (lib/photographer).
 * The activity booking does the rest (prices from Studio, checks, the cart).
 */
export async function bookPhotographerAction(input: unknown): Promise<BookPhotographerResult> {
  if (typeof input !== 'object' || input === null) return { ok: false, code: 'invalid' }
  const v = input as Record<string, unknown>
  const key = typeof v.packageKey === 'string' ? v.packageKey : ''
  const area: PhotoArea | null = v.area === 'south' || v.area === 'north' ? v.area : null
  const people = typeof v.people === 'number' && Number.isInteger(v.people) ? v.people : 0
  const time = typeof v.time === 'string' && TIME.test(v.time) ? v.time : null
  const replaceItemId = typeof v.replaceItemId === 'string' ? v.replaceItemId : null
  const dates = Array.isArray(v.dates)
    ? [...new Set(v.dates.filter((d): d is string => typeof d === 'string' && DATE.test(d)))].sort()
    : []
  const rules = photoPackage(key)
  if (!rules || !area || people < 1 || people > 20 || dates.length === 0 || dates.length > MAX_DAYS)
    return { ok: false, code: 'invalid' }
  // An edit replaces one day with one day.
  if (replaceItemId !== null && dates.length !== 1) return { ok: false, code: 'invalid' }
  const allowed = packageAllows(rules, area, dates[0] as string)
  if (allowed !== 'ok') return { ok: false, code: allowed }

  const catalog = await loadPhotographer()
  const offer = catalog?.offers.find((o) => o.key === key)
  if (!catalog || !offer) return { ok: false, code: 'closed' }

  let itemCount = 0
  for (const date of dates) {
    const result = await bookActivityAction({
      activityId: catalog.activityId,
      packageId: offer.id,
      date,
      endDate: null,
      time,
      people,
      children: 0,
      infants: 0,
      addons: [],
      included: [],
      driver: false,
      replaceItemId,
    })
    if (!result.ok) {
      console.warn('[photographer] booking refused', result.code)
      return { ok: false, code: result.code === 'closed' ? 'closed' : 'error' }
    }
    itemCount = result.itemCount
  }
  return { ok: true, itemCount }
}
