import type { Localized, OrderAdjustmentLine } from '@/db/schema'

/**
 * Between subtotal and total: discount, fees, tax.
 *
 * Pure and server-only in effect — the cart, checkout and the order all take
 * their numbers from `computeTotals`, so the amount shown, the amount charged
 * and the amount on the invoice cannot disagree.
 *
 * Order of operations (each step on whole minor units, percentages rounded
 * half up):
 *
 *   base       = subtotal − discount
 *   service    = base × serviceFee%
 *   booking    = flat booking fee (only when the order is in the fee currency)
 *   tax        = (base + service + booking) × tax%
 *   surcharge  = (base + service + booking + tax) × payment surcharge%
 *   total      = base + service + booking + tax + surcharge
 *
 * Fees and tax are OFF unless the owner switches them on in Studio →
 * Configuration (`enabled`, `taxEnabled`), so a fresh install and every
 * install that never touched them charge exactly the subtotal, as before.
 */

export interface FeeSchedule {
  /** Master switch for the three fees. Default off. */
  enabled: boolean
  serviceFeeBps: number
  bookingFeeMinor: number
  paymentSurchargeBps: number
  feeCurrency: string
  /** Tax switch. Default off. */
  taxEnabled: boolean
  taxRateBps: number
  taxLabel: Partial<Localized> | null
  /** The tax is already inside the prices: shown, not added. Default off. */
  taxInclusive?: boolean
}

export const FEES_OFF: FeeSchedule = {
  enabled: false,
  serviceFeeBps: 0,
  bookingFeeMinor: 0,
  paymentSurchargeBps: 0,
  feeCurrency: 'SAR',
  taxEnabled: false,
  taxRateBps: 0,
  taxLabel: null,
}

export interface ExtraDiscount {
  amountMinor: number
  code: string
  label?: Partial<Localized> | null
  itineraryId?: string
}

export interface PricedTotals {
  subtotalMinor: number
  discountMinor: number
  feesMinor: number
  /** Tax added on top (included in totalMinor as an extra). */
  taxMinor: number
  /** Tax already inside the prices (Saudi VAT): part of totalMinor, not added. */
  includedTaxMinor: number
  totalMinor: number
  /** Only the lines that are not zero, in the order above. */
  lines: OrderAdjustmentLine[]
}

/** `amount × bps / 10 000`, rounded half up, exact for any safe integer amount. */
export function percentOf(amountMinor: number, bps: number): number {
  if (amountMinor <= 0 || bps <= 0) return 0
  const scaled = BigInt(Math.trunc(amountMinor)) * BigInt(Math.trunc(bps)) + 5_000n
  return Number(scaled / 10_000n)
}

export function computeTotals(
  subtotalMinor: number,
  currency: string,
  discount: { amountMinor: number; code: string } | null,
  schedule: FeeSchedule = FEES_OFF,
  /**
   * Itineraries phase 3: server-computed «كل الفعاليات» discounts, each its own
   * line after the code's. Together with the code they never exceed the subtotal.
   */
  extraDiscounts: readonly ExtraDiscount[] = [],
): PricedTotals {
  const lines: OrderAdjustmentLine[] = []
  let discountMinor =
    discount === null ? 0 : Math.max(0, Math.min(Math.trunc(discount.amountMinor), subtotalMinor))
  if (discount !== null && discountMinor > 0) {
    lines.push({ kind: 'discount', amountMinor: discountMinor, code: discount.code })
  }
  for (const extra of extraDiscounts) {
    const amount = Math.max(
      0,
      Math.min(Math.trunc(extra.amountMinor), subtotalMinor - discountMinor),
    )
    if (amount <= 0) continue
    discountMinor += amount
    lines.push({
      kind: 'discount',
      amountMinor: amount,
      code: extra.code,
      ...(extra.label ? { label: extra.label } : {}),
      ...(extra.itineraryId ? { itineraryId: extra.itineraryId } : {}),
    })
  }
  const base = subtotalMinor - discountMinor

  let feesMinor = 0
  let taxMinor = 0
  let includedTaxMinor = 0
  // Nothing to charge for (a free cart, a 100% code): no fees, no tax.
  if (base > 0) {
    if (schedule.enabled) {
      const service = percentOf(base, schedule.serviceFeeBps)
      if (service > 0) {
        lines.push({ kind: 'service_fee', amountMinor: service, bps: schedule.serviceFeeBps })
      }
      // A flat fee is money in one currency; it is not converted.
      const booking =
        schedule.feeCurrency === currency ? Math.max(0, Math.trunc(schedule.bookingFeeMinor)) : 0
      if (booking > 0) lines.push({ kind: 'booking_fee', amountMinor: booking })
      feesMinor = service + booking
    }
    if (schedule.taxEnabled && schedule.taxInclusive === true) {
      // Prices include the tax (Saudi VAT): the part of the gross that is tax,
      // gross × rate / (1 + rate). Shown on the order, not added to the total.
      includedTaxMinor = includedPart(base + feesMinor, schedule.taxRateBps)
      if (includedTaxMinor > 0) {
        lines.push({
          kind: 'tax',
          amountMinor: includedTaxMinor,
          bps: schedule.taxRateBps,
          label: schedule.taxLabel,
          included: true,
        })
      }
    } else if (schedule.taxEnabled) {
      taxMinor = percentOf(base + feesMinor, schedule.taxRateBps)
      if (taxMinor > 0) {
        lines.push({
          kind: 'tax',
          amountMinor: taxMinor,
          bps: schedule.taxRateBps,
          label: schedule.taxLabel,
        })
      }
    }
    if (schedule.enabled) {
      const surcharge = percentOf(base + feesMinor + taxMinor, schedule.paymentSurchargeBps)
      if (surcharge > 0) {
        lines.push({ kind: 'surcharge', amountMinor: surcharge, bps: schedule.paymentSurchargeBps })
        feesMinor += surcharge
      }
    }
  }

  return {
    subtotalMinor,
    discountMinor,
    feesMinor,
    taxMinor,
    includedTaxMinor,
    totalMinor: base + feesMinor + taxMinor,
    lines,
  }
}

/** The tax inside a tax-inclusive amount: `gross × bps / (10 000 + bps)`, rounded half up. */
export function includedPart(grossMinor: number, bps: number): number {
  if (grossMinor <= 0 || bps <= 0) return 0
  const g = BigInt(Math.trunc(grossMinor))
  const b = BigInt(Math.trunc(bps))
  const d = 10_000n + b
  return Number((g * b * 2n + d) / (2n * d))
}

/**
 * How much of what was charged belongs to each order line, for refunds.
 *
 * A line's refundable amount is its share of the order total — after the
 * discount and with its part of fees and tax — so refunding every line in
 * full gives back exactly the total, never more and never less. With no
 * discount, fee or tax the share is the line total itself, as before.
 */
export function lineRefundCaps(
  lineTotals: readonly number[],
  subtotalMinor: number,
  totalMinor: number,
  allocate: (total: number, weights: readonly number[]) => number[],
): number[] {
  if (totalMinor === subtotalMinor) return [...lineTotals]
  return allocate(totalMinor, lineTotals)
}

/**
 * `lineRefundCaps` keyed by order line id, independent of the order the lines
 * were read in (they are allocated in id order), so the order page and the
 * refund action always agree to the last minor unit.
 */
export function refundCapsById(
  lines: readonly { id: string; lineTotalMinor: number }[],
  subtotalMinor: number,
  totalMinor: number,
  allocate: (total: number, weights: readonly number[]) => number[],
): Map<string, number> {
  const sorted = [...lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const caps = lineRefundCaps(
    sorted.map((line) => line.lineTotalMinor),
    subtotalMinor,
    totalMinor,
    allocate,
  )
  return new Map(sorted.map((line, index) => [line.id, caps[index] ?? line.lineTotalMinor]))
}
