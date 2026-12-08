import 'server-only'

import { and, asc, eq, inArray, isNull } from 'drizzle-orm'

import { db } from '@/db'
import { activities, activityTiers } from '@/db/schema'
import { BOOKABLE_STATUSES } from '@/lib/content/activity-status'

import { PHOTO_PACKAGES, PHOTOGRAPHER_SLUG, type PhotoArea } from './packages'

export interface PhotoOffer {
  /** Activity tier id. */
  id: string
  key: string
  name: Record<string, string>
  duration: Record<string, string> | null
  /** What the traveller receives (the tier's first «includes» line). */
  gets: Record<string, string> | null
  priceMinor: number
  currency: string
  noticeDays: number
  areas: readonly PhotoArea[]
  video: boolean
}

export interface PhotographerCatalog {
  activityId: string
  offers: PhotoOffer[]
}

/**
 * The photographer activity and its packages, live from Studio. Null when the
 * activity is missing or switched off (the page then takes no booking).
 * Never throws.
 */
export async function loadPhotographer(): Promise<PhotographerCatalog | null> {
  try {
    const [activity] = await db
      .select({ id: activities.id })
      .from(activities)
      .where(
        and(
          eq(activities.slug, PHOTOGRAPHER_SLUG),
          inArray(activities.status, [...BOOKABLE_STATUSES]),
          isNull(activities.deletedAt),
        ),
      )
      .limit(1)
    if (!activity) return null
    const tiers = await db
      .select()
      .from(activityTiers)
      .where(
        and(
          eq(activityTiers.activityId, activity.id),
          eq(activityTiers.available, true),
          eq(activityTiers.status, 'published'),
          isNull(activityTiers.deletedAt),
        ),
      )
      .orderBy(asc(activityTiers.sortOrder))
    const offers: PhotoOffer[] = []
    for (const tier of tiers) {
      const rules = PHOTO_PACKAGES.find((p) => p.key === tier.key)
      if (!rules || !(tier.priceMinor > 0)) continue
      offers.push({
        id: tier.id,
        key: tier.key,
        name: tier.name as Record<string, string>,
        duration: (tier.duration as Record<string, string> | null) ?? null,
        gets: (tier.includes?.[0] as Record<string, string> | undefined) ?? null,
        priceMinor: tier.priceMinor,
        currency: tier.currency,
        noticeDays: rules.noticeDays,
        areas: rules.areas,
        video: rules.video,
      })
    }
    return offers.length > 0 ? { activityId: activity.id, offers } : null
  } catch {
    return null
  }
}
