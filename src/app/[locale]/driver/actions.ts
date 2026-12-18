'use server'

import { DRIVER_MAX_DAYS } from '@/lib/driver/constants'
import { readOpenSections } from '@/lib/content/open-sections'
import { loadDriver } from '@/lib/driver/load'
import { FEATURES } from '@/lib/features'
import { HOURLY_OPTIONS, isTransportZone } from '@/lib/transport/price'

import { bookActivityAction } from '../activities/[slug]/actions'

export type BookDriverResult =
  | { ok: true; itemCount: number }
  | {
      ok: false
      code: 'invalid' | 'pickup' | 'size' | 'date' | 'closed' | 'error'
      /** Days already added to the trip before the refused one. */
      added?: number
    }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE_CODES = new Set([
  'lead_time_passed',
  'date_in_past',
  'date_closed',
  'sold_out',
  'missing_date',
])

/**
 * Books the private driver: one trip line per day on the hidden driver
 * activity, with the car as its transport option (lib/driver). The activity
 * booking prices the car from Studio and does every check (lead time, party
 * against the car, the zone) — nothing here trusts a price from the browser.
 */
export async function bookDriverAction(input: unknown): Promise<BookDriverResult> {
  if (!FEATURES.driverPage) return { ok: false, code: 'closed' }
  // «قريبًا» in Studio (owner, 18 Dec 2026): nothing can be booked.
  if (!(await readOpenSections()).driverOpen) return { ok: false, code: 'closed' }
  if (typeof input !== 'object' || input === null) return { ok: false, code: 'invalid' }
  const v = input as Record<string, unknown>
  const vehicleId = typeof v.vehicleId === 'string' ? v.vehicleId : ''
  const zone = isTransportZone(v.zone) ? v.zone : null
  const people = typeof v.people === 'number' && Number.isInteger(v.people) ? v.people : 0
  const time = typeof v.time === 'string' && TIME.test(v.time) ? v.time : null
  const hours =
    typeof v.hours === 'number' && (HOURLY_OPTIONS as readonly number[]).includes(v.hours)
      ? v.hours
      : null
  const pickup =
    typeof v.pickup === 'string' ? v.pickup.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
  const dates = Array.isArray(v.dates)
    ? [...new Set(v.dates.filter((d): d is string => typeof d === 'string' && DATE.test(d)))].sort()
    : []
  if (!vehicleId || !zone || people < 1 || people > 30) return { ok: false, code: 'invalid' }
  if (dates.length === 0 || dates.length > DRIVER_MAX_DAYS) return { ok: false, code: 'invalid' }
  if (pickup.length < 3) return { ok: false, code: 'pickup' }

  const catalog = await loadDriver()
  const car = catalog?.cars.find((c) => c.id === vehicleId)
  if (!catalog || !car || car.status !== 'active') return { ok: false, code: 'closed' }
  if (car.pricing === 'hours' && hours === null) return { ok: false, code: 'invalid' }

  let itemCount = 0
  for (const date of dates) {
    const result = await bookActivityAction({
      activityId: catalog.activityId,
      packageId: catalog.tierId,
      date,
      endDate: null,
      time,
      people,
      children: 0,
      infants: 0,
      addons: [],
      included: [],
      driver: false,
      transport: {
        vehicleId,
        hours: car.pricing === 'hours' ? hours : null,
        stayZone: zone,
        pickup,
      },
    })
    if (!result.ok) {
      console.warn('[driver] booking refused', result.code)
      const code: string = result.code
      return {
        ok: false,
        added: itemCount > 0 ? dates.indexOf(date) : 0,
        code:
          code === 'closed'
            ? 'closed'
            : DATE_CODES.has(code)
              ? 'date'
              : code === 'transport_unavailable' || code === 'guests_exceed_max'
                ? 'size'
                : 'error',
      }
    }
    itemCount = result.itemCount
  }
  return { ok: true, itemCount }
}
