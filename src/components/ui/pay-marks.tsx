/**
 * Payment marks shown where the site lists how a customer can pay (footer,
 * /payment-methods). Owner, Dec 2026: the brands' icons instead of names,
 * with Tabby, Tamara and mada added.
 *
 * The files in public/payments/ are the ones the owner's team supplied
 * (4 Dec 2026), trimmed and sized for a 32 px tile; Tabby is its SVG as
 * given. They are shown as they are, on a white tile.
 */

type Mark = { label: string; src: string; width: number; height: number }

/** Width / height of each file (all 64 px high but Tabby's SVG). */
const MARKS = {
  visa: { label: 'Visa', src: '/payments/visa.webp', width: 198, height: 64 },
  mastercard: { label: 'Mastercard', src: '/payments/mastercard.webp', width: 102, height: 64 },
  amex: { label: 'American Express', src: '/payments/amex.webp', width: 101, height: 64 },
  mada: { label: 'mada', src: '/payments/mada.webp', width: 192, height: 64 },
  applepay: { label: 'Apple Pay', src: '/payments/applepay.webp', width: 100, height: 64 },
  googlepay: { label: 'Google Pay', src: '/payments/googlepay.webp', width: 120, height: 64 },
  tabby: { label: 'Tabby', src: '/payments/tabby.svg', width: 262, height: 103 },
  tamara: { label: 'Tamara', src: '/payments/tamara.webp', width: 202, height: 64 },
} satisfies Record<string, Mark>

export type PayMarkId = keyof typeof MARKS

/** Order on the site: cards, wallets, then pay-later. */
export const PAY_MARKS: readonly PayMarkId[] = [
  'visa',
  'mastercard',
  'amex',
  'mada',
  'applepay',
  'googlepay',
  'tabby',
  'tamara',
]

export function payMarkLabel(id: PayMarkId): string {
  return MARKS[id].label
}

/** One mark on its tile; `height` is the mark's height in CSS pixels. */
export function PayMark({ id, height = 20 }: { id: PayMarkId; height?: number }) {
  const mark: Mark = MARKS[id]
  return (
    <span className="paymark">
      {/* eslint-disable-next-line @next/next/no-img-element -- a 2 KB static mark */}
      <img
        src={mark.src}
        alt={mark.label}
        height={height}
        width={Math.round((height * mark.width) / mark.height)}
        loading="lazy"
        decoding="async"
      />
    </span>
  )
}

/** The row of marks (a list for screen readers). */
export function PayMarks({
  ids = PAY_MARKS,
  label,
  height,
}: {
  ids?: readonly PayMarkId[]
  label: string
  height?: number
}) {
  return (
    <ul className="paymarks" aria-label={label}>
      {ids.map((id) => (
        <li key={id}>
          <PayMark id={id} height={height} />
        </li>
      ))}
    </ul>
  )
}
