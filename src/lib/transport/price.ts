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

/** The hire lengths of an hourly car; `0` is a whole day (10 hours). */
export const HOURLY_OPTIONS = [2, 4, 8] as const
export const DAY = 0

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
  car: Pick<TransportCar, 'capacity' | 'pricing'>,
  people: number,
): number | null {
  const cap = Math.max(1, Math.trunc(car.capacity))
  if (!Number.isInteger(people) || people < 1) return null
  if (car.pricing === 'hours') return people <= cap ? 1 : null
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
  /** Day car: the day's price. Hourly car: by hours. SAR halalas. */
  dayMinor: number | null
  hourMinor: Partial<Record<number, number>>
  overtimeMinor: number | null
}

/** The cars a zone can offer (hidden ones and cars with no price there left out). */
export function offersFor(
  cars: readonly TransportCar[],
  zone: string | null,
  idrPerSar: number,
): TransportOffer[] {
  if (!zone || !isTransportZone(zone)) return []
  const out: TransportOffer[] = []
  for (const car of [...cars].sort((a, b) => a.sortOrder - b.sortOrder)) {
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
      dayMinor,
      hourMinor,
      overtimeMinor:
        car.overtimeCostMinor && car.overtimeCostMinor > 0
          ? sellMinor(car.overtimeCostMinor, car, idrPerSar)
          : null,
    })
  }
  return out
}

/** The car picked for a party before the traveller chooses: the cheapest day car for them. */
export function autoPick(offers: readonly TransportOffer[], people: number): TransportOffer | null {
  let best: { offer: TransportOffer; total: number } | null = null
  for (const offer of offers) {
    if (offer.status !== 'active' || offer.pricing !== 'day' || offer.dayMinor === null) continue
    const cars = carsFor(offer, people)
    if (cars === null) continue
    const total = offer.dayMinor * cars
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
  const unit = carPriceMinor(car, zone, h, idrPerSar)
  if (unit === null) return { ok: false, reason: 'zone' }
  return { ok: true, unitMinor: unit, cars, hours: h }
}
