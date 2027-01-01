/**
 * A private car with a driver on the activity page (owner, 4 Dec 2026) —
 * the pure part: zones, the traveller's price, how many cars a party needs.
 *
 * Price = what Bali Trips pays (`transport_vehicles.costs`, per zone and
 * duration) in riyals — an IDR cost converted at the Studio rate — plus the
 * car's markup, rounded UP to a whole riyal (prices never round down).
 *
 * No I/O: the catalogue loader and the booking box both call these.
 */

import type { Localized } from '@/db/schema/_shared'

/** Where an activity is, for the car's price. Order = Studio order. */
export const TRANSPORT_ZONES: readonly { key: string; label: Localized }[] = [
  {
    key: 'south',
    label: {
      ar: 'أولوواتو · نوسا دوا · جيمباران',
      en: 'Uluwatu · Nusa Dua · Jimbaran',
      id: 'Uluwatu · Nusa Dua · Jimbaran',
    },
  },
  {
    key: 'kuta',
    label: {
      ar: 'سيمنياك · كوتا · سانور · دنباسار',
      en: 'Seminyak · Kuta · Sanur · Denpasar',
      id: 'Seminyak · Kuta · Sanur · Denpasar',
    },
  },
  {
    key: 'ubud',
    label: {
      ar: 'أوبود · كانجو · تاناه لوت',
      en: 'Ubud · Canggu · Tanah Lot',
      id: 'Ubud · Canggu · Tanah Lot',
    },
  },
  {
    key: 'north',
    label: {
      ar: 'تيجالالانج · بيدوغول · بادانج باي · كارانجاسم',
      en: 'Tegalalang · Bedugul · Padang Bai · Karangasem',
      id: 'Tegalalang · Bedugul · Padang Bai · Karangasem',
    },
  },
  {
    key: 'gitgit',
    label: {
      ar: 'شلالات جت جت وألينج ألينج',
      en: 'Git Git & Aling Aling waterfalls',
      id: 'Air Terjun Git Git & Aling Aling',
    },
  },
  {
    key: 'twinlake',
    label: {
      ar: 'بحيرة التوأم وشلالات بانيومالا',
      en: 'Twin Lakes & Banyumala waterfall',
      id: 'Danau Kembar & Air Terjun Banyumala',
    },
  },
  {
    key: 'kintamani',
    label: { ar: 'كنتاماني', en: 'Kintamani', id: 'Kintamani' },
  },
  {
    key: 'batur',
    label: {
      ar: 'بحيرة وجبل باتور',
      en: 'Lake & Mount Batur',
      id: 'Danau & Gunung Batur',
    },
  },
]

export const TRANSPORT_ZONE_KEYS: readonly string[] = TRANSPORT_ZONES.map((z) => z.key)

/**
 * Places in each zone (lat, lon), for «use my location»: the traveller's
 * zone is the zone of the nearest place. Rough town centres — enough to
 * tell Nusa Dua from Ubud, not a map.
 */
const ZONE_PLACES: Record<string, readonly (readonly [number, number])[]> = {
  south: [
    [-8.8, 115.23], // Nusa Dua
    [-8.79, 115.16], // Jimbaran
    [-8.83, 115.09], // Uluwatu
    [-8.77, 115.21], // Tanjung Benoa
  ],
  kuta: [
    [-8.72, 115.17], // Kuta
    [-8.69, 115.16], // Seminyak
    [-8.69, 115.26], // Sanur
    [-8.65, 115.22], // Denpasar
  ],
  ubud: [
    [-8.51, 115.26], // Ubud
    [-8.65, 115.13], // Canggu
    [-8.62, 115.09], // Tanah Lot
    [-8.54, 115.33], // Gianyar
  ],
  north: [
    [-8.43, 115.28], // Tegalalang
    [-8.28, 115.17], // Bedugul
    [-8.53, 115.51], // Padang Bai
    [-8.45, 115.61], // Karangasem
    [-8.34, 115.71], // Amed
  ],
  gitgit: [[-8.2, 115.13]],
  twinlake: [[-8.25, 115.1]],
  kintamani: [[-8.27, 115.35]],
  batur: [[-8.24, 115.38]],
}

/** Bali with a little sea around it (lat, lon). */
const BALI = { south: -8.9, north: -8.0, west: 114.4, east: 115.75 }

/** The zone nearest to a point in Bali; null = not in Bali. */
export function zoneNear(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < BALI.south || lat > BALI.north || lon < BALI.west || lon > BALI.east) return null
  const cos = Math.cos((lat * Math.PI) / 180)
  let best: { zone: string; d: number } | null = null
  for (const [zone, places] of Object.entries(ZONE_PLACES)) {
    for (const [plat, plon] of places) {
      const d = (plat - lat) ** 2 + ((plon - lon) * cos) ** 2
      if (!best || d < best.d) best = { zone, d }
    }
  }
  return best?.zone ?? null
}

/**
 * The hire lengths an hourly car can be sold for: the classic 6 or 8 hours
 * (owner, 4 Dec 2026: «أقل حاجة 6 ساعات»), the Bali Midori cars half a day
 * (5 hours) or a full day (10 hours, owner 1 Jan 2027). Each car offers only
 * the lengths Studio gives it a price for (`carHours`). `0` is a day car's
 * whole day (10 hours).
 */
export const HOURLY_OPTIONS = [5, 6, 8, 10] as const
export const DAY = 0

/**
 * True when no car's price depends on where the traveller stays: each car is
 * priced in every zone, and at the same price in each (Ziad, 2 Jan 2027: the
 * company's one price for all Bali — then the traveller isn't asked for a
 * zone at all).
 */
export function sameInEveryZone(
  cars: readonly { byZone: Record<string, Partial<Record<number, number>>> }[],
): boolean {
  return cars.every((car) => {
    const zones = TRANSPORT_ZONE_KEYS.map((z) => car.byZone[z])
    if (zones.some((p) => !p)) return false
    const first = JSON.stringify(zones[0])
    return zones.every((p) => JSON.stringify(p) === first)
  })
}

/** The hire lengths this hourly car is priced for somewhere, shortest first. */
export function carHours(car: {
  byZone: Record<string, Partial<Record<number, number>>>
}): number[] {
  return HOURLY_OPTIONS.filter((h) =>
    Object.values(car.byZone).some((prices) => typeof prices[h] === 'number'),
  )
}

/** IDR per riyal when Studio has none (market ≈ 4,816 on 4 Dec 2026). */
export const DEFAULT_IDR_PER_SAR = 4800

export type TransportPricing = 'day' | 'hours'
export type TransportStatus = 'active' | 'soon' | 'hidden'

export interface TransportCar {
  id: string
  key: string
  name: Localized
  imageUrl: string | null
  capacity: number
  pricing: TransportPricing
  status: TransportStatus
  costCurrency: string
  markupPct: number
  /** `{ zone: { hours: costMinor } }`, hours `"0"` = a day. */
  costs: Record<string, Record<string, number>>
  overtimeCostMinor: number | null
  sortOrder: number
  /** In the driver page's «Luxury cars» section. */
  luxury?: boolean
}

export function isTransportZone(value: unknown): value is string {
  return typeof value === 'string' && TRANSPORT_ZONE_KEYS.includes(value)
}

export function asPricing(value: string): TransportPricing {
  return value === 'hours' ? 'hours' : 'day'
}

export function asStatus(value: string): TransportStatus {
  return value === 'soon' || value === 'hidden' ? value : 'active'
}

/** A cost in its own currency → riyal halalas (unrounded). Null = unknown currency. */
export function costToSar(costMinor: number, currency: string, idrPerSar: number): number | null {
  const code = currency.toUpperCase()
  if (code === 'SAR') return costMinor
  // IDR minor (×100) ÷ (IDR per riyal) = halalas.
  if (code === 'IDR' && idrPerSar > 0) return costMinor / idrPerSar
  return null
}

/** Up to a whole riyal, never down (float noise ignored). */
export function wholeRiyalUp(halalas: number): number {
  return Math.ceil(halalas / 100 - 1e-9) * 100
}

/** With the markup, rounded up to a whole riyal. */
export function sellMinor(
  costMinor: number,
  car: Pick<TransportCar, 'costCurrency' | 'markupPct'>,
  idrPerSar: number,
): number | null {
  const sar = costToSar(costMinor, car.costCurrency, idrPerSar)
  if (sar === null || !Number.isFinite(sar) || sar <= 0) return null
  const markup = Number.isFinite(car.markupPct) ? Math.max(0, car.markupPct) : 0
  return wholeRiyalUp(sar * (1 + markup / 100))
}

/** One car's price in a zone (`hours` 0 = the day), SAR halalas; null = not sold there. */
export function carPriceMinor(
  car: Pick<TransportCar, 'costs' | 'costCurrency' | 'markupPct' | 'pricing'>,
  zone: string,
  hours: number,
  idrPerSar: number,
): number | null {
  const key = car.pricing === 'hours' ? String(hours) : String(DAY)
  const cost = car.costs[zone]?.[key]
  if (typeof cost !== 'number' || !(cost > 0)) return null
  return sellMinor(cost, car, idrPerSar)
}

/** Cars a party needs (an hourly car carries its capacity only); null = cannot. */
export function carsFor(
  car: Pick<TransportCar, 'capacity' | 'pricing' | 'luxury'>,
  people: number,
): number | null {
  const cap = Math.max(1, Math.trunc(car.capacity))
  if (!Number.isInteger(people) || people < 1) return null
  // A luxury hourly car (S400, the classic) seats one party only. Since
  // 1 Jan 2027 the everyday cars are hourly too (6 or 10 hours): a big group
  // still gets as many as it needs.
  if (car.pricing === 'hours' && car.luxury) return people <= cap ? 1 : null
  return Math.ceil(people / cap)
}

/** What the booking box needs for one car in one zone. */
export interface TransportOffer {
  id: string
  key: string
  name: Localized
  imageUrl: string | null
  capacity: number
  pricing: TransportPricing
  status: TransportStatus
  luxury: boolean
  /** Day car: the day's price. Hourly car: by hours. SAR halalas. */
  dayMinor: number | null
  hourMinor: Partial<Record<number, number>>
  overtimeMinor: number | null
  /**
   * The same prices in every zone, so the booking box can price the trip
   * from where the traveller stays (`tripPrice`). Day car: `{ zone: { 0: … } }`.
   */
  byZone: Record<string, Partial<Record<number, number>>>
}

/**
 * The price of a car for a trip: the farther (dearer) of the activity's zone
 * and the zone the traveller stays in — a day that starts in Ubud and ends at
 * the Git Git falls is priced as a Git Git day (owner, 4 Dec 2026). Null =
 * the car has no price where the activity is.
 */
export function tripPrice(
  priceIn: (zone: string) => number | null | undefined,
  activityZone: string,
  stayZone: string | null | undefined,
): number | null {
  const base = priceIn(activityZone)
  if (typeof base !== 'number') return null
  if (!stayZone || stayZone === activityZone || !isTransportZone(stayZone)) return base
  const stay = priceIn(stayZone)
  return typeof stay === 'number' ? Math.max(base, stay) : base
}

/** The cars a zone can offer (hidden ones and cars with no price there left out). */
export function offersFor(
  cars: readonly TransportCar[],
  zone: string | null,
  idrPerSar: number,
): TransportOffer[] {
  if (!zone || !isTransportZone(zone)) return []
  const out: TransportOffer[] = []
  // Hourly cars (the classic) after the day cars, whatever their order number.
  const ordered = [...cars].sort(
    (a, b) =>
      (a.pricing === 'hours' ? 1 : 0) - (b.pricing === 'hours' ? 1 : 0) ||
      a.sortOrder - b.sortOrder,
  )
  for (const car of ordered) {
    if (car.status === 'hidden') continue
    const hourMinor: Partial<Record<number, number>> = {}
    let dayMinor: number | null = null
    if (car.pricing === 'hours') {
      for (const h of HOURLY_OPTIONS) {
        const p = carPriceMinor(car, zone, h, idrPerSar)
        if (p !== null) hourMinor[h] = p
      }
    } else {
      dayMinor = carPriceMinor(car, zone, DAY, idrPerSar)
    }
    const byZone: Record<string, Partial<Record<number, number>>> = {}
    for (const z of TRANSPORT_ZONE_KEYS) {
      const prices: Partial<Record<number, number>> = {}
      for (const h of car.pricing === 'hours' ? HOURLY_OPTIONS : [DAY]) {
        const p = carPriceMinor(car, z, h, idrPerSar)
        if (p !== null) prices[h] = p
      }
      if (Object.keys(prices).length > 0) byZone[z] = prices
    }
    const priced = dayMinor !== null || Object.keys(hourMinor).length > 0
    // A car coming soon is shown without a price; one with no price here is not.
    if (!priced && car.status !== 'soon') continue
    out.push({
      id: car.id,
      key: car.key,
      name: car.name,
      imageUrl: car.imageUrl,
      capacity: car.capacity,
      pricing: car.pricing,
      status: priced ? car.status : 'soon',
      luxury: car.luxury === true,
      dayMinor,
      hourMinor,
      overtimeMinor:
        car.overtimeCostMinor && car.overtimeCostMinor > 0
          ? sellMinor(car.overtimeCostMinor, car, idrPerSar)
          : null,
      byZone,
    })
  }
  return out
}

/** The car picked for a party before the traveller chooses: the cheapest everyday car for them. */
export function autoPick(offers: readonly TransportOffer[], people: number): TransportOffer | null {
  let best: { offer: TransportOffer; total: number } | null = null
  for (const offer of offers) {
    if (offer.status !== 'active' || offer.luxury) continue
    // A day car's day, or an everyday hourly car's full day (10 hours).
    const unit = offer.pricing === 'day' ? offer.dayMinor : (offer.hourMinor[10] ?? null)
    if (unit === null) continue
    const cars = carsFor(offer, people)
    if (cars === null) continue
    const total = unit * cars
    if (!best || total < best.total) best = { offer, total }
  }
  return best?.offer ?? null
}

/**
 * The car line of a booking, or why it cannot be sold. `hours` is used by an
 * hourly car only.
 */
export function transportLine(
  car: TransportCar | undefined,
  zone: string | null,
  people: number,
  hours: number | null,
  idrPerSar: number,
  /** Where the traveller stays; the farther zone prices the car. */
  stayZone: string | null = null,
):
  | { ok: true; unitMinor: number; cars: number; hours: number }
  | { ok: false; reason: 'unknown' | 'zone' | 'size' | 'hours' } {
  if (!car || car.status !== 'active') return { ok: false, reason: 'unknown' }
  if (!zone || !isTransportZone(zone)) return { ok: false, reason: 'zone' }
  const cars = carsFor(car, people)
  if (cars === null) return { ok: false, reason: 'size' }
  const h = car.pricing === 'hours' ? (hours ?? 0) : DAY
  if (car.pricing === 'hours' && !(HOURLY_OPTIONS as readonly number[]).includes(h)) {
    return { ok: false, reason: 'hours' }
  }
  const unit = tripPrice((z) => carPriceMinor(car, z, h, idrPerSar), zone, stayZone)
  if (unit === null) return { ok: false, reason: 'zone' }
  return { ok: true, unitMinor: unit, cars, hours: h }
}
