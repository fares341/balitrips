/** The services quiz's picks (pure: tested without a page). */

export type QuizOption = {
  id: string
  kind: 'itinerary' | 'package'
  href: string
  name: string
  days: number
  /** Packages only. */
  maxGuests: number | null
  /** Itineraries only: who it is written for (youth / couples / family). */
  audiences: readonly string[]
  /** Formatted. */
  price: string
  /** For the live «≈» display-currency price. */
  priceMinor: number
  currency: string
  image: string | null
}

/** Each answer is a range: a suggestion never runs longer than the trip. */
export const DAYS = [
  { key: '3', days: 3, min: 1, max: 3, label: 'sv4_q_d3' },
  { key: '5', days: 5, min: 4, max: 5, label: 'sv4_q_d5' },
  { key: '7', days: 7, min: 6, max: 8, label: 'sv4_q_d7' },
  { key: '10', days: 10, min: 9, max: Infinity, label: 'sv4_q_d10' },
] as const

/** Who → the itinerary audiences that suit them (best first). */
export const WHO = [
  { key: 'couple', guests: 2, audiences: ['couples'], label: 'sv4_q_couple' },
  { key: 'family', guests: 4, audiences: ['family'], label: 'sv4_q_family' },
  { key: 'friends', guests: 4, audiences: ['youth'], label: 'sv4_q_friends' },
  { key: 'relax', guests: 2, audiences: ['couples', 'family'], label: 'sv4_q_relax' },
] as const

export type Days = (typeof DAYS)[number]
export type Who = (typeof WHO)[number]

export function closest(options: readonly QuizOption[], days: number): QuizOption | undefined {
  return [...options].sort((a, b) => Math.abs(a.days - days) - Math.abs(b.days - days))[0]
}

/**
 * The ready itineraries for this trip (QA, 21 Dec 2026: 12 of 16 answers got
 * the 6-day honeymoon, 8 of them longer than the stay, a family included).
 * Only lengths inside the chosen range; written for this traveller when one
 * is (an itinerary for everyone counts too), else any audience. Up to two,
 * so a family with 6–8 days sees both the 6- and the 8-day one. None when
 * nothing fits: the custom trip and the activities are offered instead.
 */
export function pickItineraries(
  options: readonly QuizOption[],
  days: Days,
  who: Who,
): QuizOption[] {
  const inRange = options.filter((one) => one.days >= days.min && one.days <= days.max)
  const wanted = who.audiences as readonly string[]
  const rank = (one: QuizOption) => {
    if (one.audiences.length === 0) return wanted.length
    const at = wanted.findIndex((key) => one.audiences.includes(key))
    return at === -1 ? Infinity : at
  }
  const suited = inRange.filter((one) => rank(one) !== Infinity)
  const pool = suited.length > 0 ? suited : inRange
  return [...pool]
    .sort((a, b) => rank(a) - rank(b) || a.days - b.days || a.priceMinor - b.priceMinor)
    .slice(0, 2)
}
