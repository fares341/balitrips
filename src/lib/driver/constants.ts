/**
 * The private driver page (owner, 10 Dec 2026: «عايزين نفتح صفحة السواقين»).
 *
 * Booked as a hidden activity, `bali-private-driver`, with a car from Studio
 * → Transport as its option — the same car, prices and checks as the car on
 * an activity page (lib/transport). The activity's own price is zero: the
 * traveller pays the car. One trip line per day.
 *
 * The activity sits in the base zone, `kuta`: in every car's price list it is
 * the cheapest zone (with `south` and `ubud`), so the transport rule «the
 * dearer of the activity's zone and where the traveller stays» prices each
 * day at the zone the traveller picks.
 */
export const DRIVER_SLUG = 'bali-private-driver'
export const DRIVER_BASE_ZONE = 'kuta'
export const DRIVER_TIER_KEY = 'car-day'
/** Up to two weeks of driving in one booking. */
export const DRIVER_MAX_DAYS = 14
/** Booked at least a day ahead (Studio → the activity can change it). */
export const DRIVER_LEAD_HOURS = 24
