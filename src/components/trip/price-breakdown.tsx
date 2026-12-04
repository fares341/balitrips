/**
 * The priced parts of an activity booking (handoff OrderItem `lines[]`):
 * package × units, each add-on, included ones marked rather than charged.
 *
 * Shared by the cart, the checkout review and the order confirmation so the
 * three always itemise a booking the same way. Amounts come from the server
 * (`buildQuote` for a cart, the frozen order snapshot for an order).
 */

import { getTranslations } from 'next-intl/server'

import type { Localized } from '@/db/schema/_shared'
import type { Locale } from '@/i18n/config'
import { pick } from '@/lib/content/localize'
import { formatPrice } from '@/components/bt/card'
import { Money } from '@/components/currency/currency-context'

export type BreakdownPart = {
  kind: 'package' | 'child' | 'single' | 'addon' | 'driver' | 'included' | 'transport'
  name: Localized | null
  /** Included activity with its own slot. */
  time?: string | null
  quantity: number
  totalMinor: number
  /** Charged per unit, and the list price behind it (shown in other currencies). */
  unitMinor?: number
  listUnitMinor?: number | null
  included?: boolean
}

/**
 * A row as unit × quantity for `<Money parts>`, so a converted row (and a
 * converted total of rows) equals the list price times the count; none when
 * the row is not a plain product.
 */
export function partsOf(
  rows: readonly Pick<BreakdownPart, 'quantity' | 'totalMinor' | 'unitMinor' | 'listUnitMinor'>[],
): [number, number][] | undefined {
  const out: [number, number][] = []
  for (const row of rows) {
    if (row.totalMinor <= 0) continue
    if (row.unitMinor === undefined || row.unitMinor * row.quantity !== row.totalMinor) {
      return undefined
    }
    out.push([row.listUnitMinor ?? row.unitMinor, row.quantity])
  }
  return out.length > 0 ? out : undefined
}

export async function PriceBreakdown({
  parts,
  currency,
  locale,
  convert = false,
}: {
  parts: readonly BreakdownPart[]
  currency: string
  locale: Locale
  /**
   * Show amounts in the visitor's display currency («≈»), as the trip page
   * does. Checkout and the order page leave it off: they state the charge.
   */
  convert?: boolean
}) {
  const t = await getTranslations({ locale })
  const shown = parts.filter((part) => part.kind !== 'driver')
  if (shown.length === 0) return null
  return (
    <ul
      className="muted"
      style={{
        listStyle: 'none',
        margin: '6px 0 0',
        padding: 0,
        fontSize: 12.5,
        display: 'grid',
        gap: 2,
      }}
    >
      {shown.map((part, index) => {
        const base = pick(
          part.name,
          locale,
          part.kind === 'package' || part.kind === 'child' || part.kind === 'single'
            ? t('act_base_line')
            : '',
        )
        const name =
          part.kind === 'child'
            ? t('bd_children', { name: base })
            : part.kind === 'single'
              ? t('bd_single', { name: base })
              : part.kind === 'transport'
                ? t('bd_transport', { name: base })
                : base
        return (
          <li key={index} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span>
              {name}
              {part.quantity > 1 && !part.included ? (
                <>
                  {' '}
                  <span dir="ltr">× {part.quantity}</span>
                </>
              ) : null}
              {part.kind === 'included' && part.time ? (
                <>
                  {' · '}
                  <span dir="ltr">{part.time.slice(0, 5)}</span>
                </>
              ) : null}
            </span>
            <span dir="ltr" style={{ whiteSpace: 'nowrap' }}>
              {part.included ? (
                t('act_included')
              ) : convert ? (
                <Money minor={part.totalMinor} currency={currency} parts={partsOf([part])} />
              ) : (
                formatPrice(part.totalMinor, currency, locale)
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
