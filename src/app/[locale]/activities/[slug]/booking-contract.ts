/**
 * Wire types of the activity booking action (a 'use server' file may export
 * only async functions, so its input and result types live here).
 */

export interface BookActivityRequest {
  activityId: string
  /** Package (activity tier) id, or null for an activity without packages. */
  packageId: string | null
  date: string
  endDate: string | null
  time: string | null
  people: number
  /** How many of `people` are children / infants (child-priced packages only). */
  children: number
  infants: number
  addons: { id: string; qty: number }[]
  /** Times picked for included activities with their own slot. */
  included: { activityId: string; time: string | null }[]
  driver: boolean
  /** A car with a driver (Dec 2026): the car, and the hours of an hourly one. */
  transport?: { vehicleId: string; hours: number | null } | null
  /**
   * "Edit" from My Trip: the trip line this booking replaces. Removed (with
   * its linked driver) once the edited booking is saved, unless the saved
   * booking IS that line.
   */
  replaceItemId?: string | null
}

/** A trip line loaded back into the booking box for editing. */
export interface EditableBooking {
  itemId: string
  activityId: string
  packageId: string | null
  date: string
  endDate: string | null
  time: string | null
  people: number
  children: number
  infants: number
  addons: { id: string; qty: number }[]
  included: { activityId: string; time: string | null }[]
  driver: boolean
  /** A car with a driver (Dec 2026): the car, and the hours of an hourly one. */
  transport?: { vehicleId: string; hours: number | null } | null
}

/**
 * Live facts for the booking box (phase 2), fetched when the page opens so a
 * cached page never shows stale places: closed dates and places left, and the
 * supplier offers' confirmation terms — never their costs.
 */
export interface BookingFacts {
  availability: {
    capacityPerSlot: number | null
    closedWeekdays: number[]
    hasSlots: boolean
    rows: {
      day: string
      slot: string
      capacity: number | null
      booked: number
      isClosed: boolean
    }[]
  } | null
  offers: {
    /** Null = every package. */
    tierId: string | null
    timeSlots: string[]
    instant: boolean
    confirmWithinHours: number
    leadTimeHours: number | null
    /** Server-side order (priority, package, cost…): lower = chosen first. */
    rank: number
  }[]
}

/** Which booking-box step an issue belongs to, so the page can mark it. */
export type BookingField =
  'package' | 'date' | 'time' | 'included' | 'people' | 'addons' | 'driver' | 'form'

export type BookActivityResponse =
  | { ok: true; itemCount: number; totalMinor: number; currency: string }
  | {
      ok: false
      /** First problem, mapped to a field; `code` picks the message. */
      field: BookingField
      code: string
      reason?: 'bookings_closed'
    }
