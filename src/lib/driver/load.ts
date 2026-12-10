import 'server-only'

import { and, eq, inArray, isNull } from 'drizzle-orm'

import { db } from '@/db'
import { activities, activityTiers } from '@/db/schema'
import { BOOKABLE_STATUSES } from '@/lib/content/activity-status'
import { offersFor, type TransportOffer } from '@/lib/transport/price'
import { loadTransport } from '@/lib/transport/store'

import { DRIVER_BASE_ZONE, DRIVER_SLUG, DRIVER_TIER_KEY } from './constants'

export interface DriverCatalog {
  activityId: string
  tierId: string
  /** Cars from Studio → Transport with their prices in every zone (SAR halalas). */
  cars: TransportOffer[]
}

/**
 * The driver activity, its tier and the cars, live from Studio. Null when the
 * activity is missing or off, the tier is not published, or Studio → Transport
 * is switched off (the page then shows the cars without taking a booking).
 * Never throws.
 */
export async function loadDriver(): Promise<DriverCatalog | null> {
  try {
    const [activity] = await db
      .select({ id: activities.id })
      .from(activities)
      .where(
        and(
          eq(activities.slug, DRIVER_SLUG),
          inArray(activities.status, [...BOOKABLE_STATUSES]),
          isNull(activities.deletedAt),
        ),
      )
      .limit(1)
    if (!activity) return null
    const [tier] = await db
      .select({ id: activityTiers.id })
      .from(activityTiers)
      .where(
        and(
          eq(activityTiers.activityId, activity.id),
          eq(activityTiers.key, DRIVER_TIER_KEY),
          eq(activityTiers.available, true),
          eq(activityTiers.status, 'published'),
          isNull(activityTiers.deletedAt),
        ),
      )
      .limit(1)
    if (!tier) return null
    const transport = await loadTransport()
    if (!transport.enabled) return null
    const cars = offersFor([...transport.cars.values()], DRIVER_BASE_ZONE, transport.idrPerSar)
    return cars.length > 0 ? { activityId: activity.id, tierId: tier.id, cars } : null
  } catch {
    return null
  }
}
