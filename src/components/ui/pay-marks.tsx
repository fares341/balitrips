/**
 * Payment marks shown where the site lists how a customer can pay (footer,
 * /payment-methods). Owner, Dec 2026: the brands' icons instead of names,
 * with Tabby, Tamara and mada added.
 *
 * The files in public/payments/ are the ones the owner's team supplied
 * (4 Dec 2026), trimmed, on a transparent ground. On the dark green footer
 * the black or navy ink of Visa, mada, Apple Pay and Google Pay is drawn in
 * white (`*-on-dark.webp`, the brands' reverse marks for dark grounds). Tabby is its SVG
 * as given. No tile or frame around them (owner, 4 Dec).
 */

type Mark = {
  label: string
  src: string
  /** Light ink for a dark ground (the footer), when the mark's own ink is dark. */
  onDark?: string
  width: number
  height: number
  scale: number
}

/**
 * Each file's size, and `scale`: how tall the mark is drawn against the row
 * height, so a flat wordmark (Visa) and a tall badge (Amex) look the same
 * size side by side.
 */
const MARKS = {
  visa: {
    label: 'Visa',
    src: '/payments/visa.webp',
    onDark: '/payments/visa-on-dark.webp',
    width: 296,
    height: 96,
    scale: 0.62,
  },
  mastercard: {
    label: 'Mastercard',
    src: '/payments/mastercard.webp',
    width: 154,
    height: 96,
    scale: 0.9,
  },
  amex: {
    label: 'American Express',
    src: '/payments/amex.webp',
    width: 158,
    height: 96,
    scale: 0.9,
  },
  mada: {
    label: 'mada',
    src: '/payments/mada.webp',
    onDark: '/payments/mada-on-dark.webp',
    width: 288,
    height: 96,
    scale: 0.72,
  },
  applepay: {
    label: 'Apple Pay',
    src: '/payments/applepay.webp',
    onDark: '/payments/applepay-on-dark.webp',
    width: 151,
    height: 96,
    scale: 0.9,
  },
  googlepay: {
    label: 'Google Pay',
    src: '/payments/googlepay.webp',
    onDark: '/payments/googlepay-on-dark.webp',
    width: 180,
    height: 96,
    scale: 0.9,
  },
  tabby: { label: 'Tabby', src: '/payments/tabby.svg', width: 262, height: 103, scale: 0.9 },
  tamara: { label: 'Tamara', src: '/payments/tamara.webp', width: 303, height: 96, scale: 0.82 },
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

/** One mark; `height` is the row height in CSS pixels. */
export function PayMark({
  id,
  height = 28,
  ground = 'light',
}: {
  id: PayMarkId
  height?: number
  /** `dark`: drawn on the dark green footer. */
  ground?: 'light' | 'dark'
}) {
  const mark: Mark = MARKS[id]
  const src = ground === 'dark' ? (mark.onDark ?? mark.src) : mark.src
  const h = Math.round(height * mark.scale)
  return (
    <span className="paymark" style={{ height }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a few-KB static mark */}
      <img
        src={src}
        alt={mark.label}
        height={h}
        width={Math.round((h * mark.width) / mark.height)}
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
  ground,
}: {
  ids?: readonly PayMarkId[]
  label: string
  height?: number
  ground?: 'light' | 'dark'
}) {
  return (
    <ul className="paymarks" aria-label={label}>
      {ids.map((id) => (
        <li key={id}>
          <PayMark id={id} height={height} ground={ground} />
        </li>
      ))}
    </ul>
  )
}
