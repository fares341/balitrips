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

import type { CSSProperties } from 'react'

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
 * Each file's size. Every mark is drawn at the same height (owner, 4 Dec
 * 2026: «حرفيا … كلهم نفس الحجم»); Apple Pay and Google Pay are their marks
 * without the outline. `scale` shrinks a mark that still reads larger than
 * the rest: Visa's heavy wordmark (owner: «ايقون الفيزا كبيرة شوية»).
 */
const MARKS = {
  visa: {
    label: 'Visa',
    src: '/payments/visa.webp',
    onDark: '/payments/visa-on-dark.webp',
    width: 296,
    height: 96,
    scale: 0.8,
  },
  mastercard: {
    label: 'Mastercard',
    src: '/payments/mastercard.webp',
    width: 154,
    height: 96,
    scale: 1,
  },
  amex: {
    label: 'American Express',
    src: '/payments/amex.webp',
    width: 158,
    height: 96,
    scale: 1,
  },
  mada: {
    label: 'mada',
    src: '/payments/mada.webp',
    onDark: '/payments/mada-on-dark.webp',
    width: 288,
    height: 96,
    scale: 1,
  },
  applepay: {
    label: 'Apple Pay',
    src: '/payments/applepay.webp',
    onDark: '/payments/applepay-on-dark.webp',
    width: 233,
    height: 96,
    scale: 1,
  },
  googlepay: {
    label: 'Google Pay',
    src: '/payments/googlepay.webp',
    onDark: '/payments/googlepay-on-dark.webp',
    width: 239,
    height: 96,
    scale: 1,
  },
  tabby: { label: 'Tabby', src: '/payments/tabby.svg', width: 262, height: 103, scale: 1 },
  tamara: { label: 'Tamara', src: '/payments/tamara.webp', width: 303, height: 96, scale: 1 },
  madfu: {
    label: 'Madfu',
    src: '/payments/madfu.webp',
    onDark: '/payments/madfu-on-dark.webp',
    // The Latin wordmark only (owner, 13 Dec 2026: English, not «مدفوع»).
    width: 381,
    height: 96,
    scale: 0.8,
  },
} satisfies Record<string, Mark>

export type PayMarkId = keyof typeof MARKS

/**
 * Order on the site: cards, wallets, then pay-later. Owner, 13 Dec 2026: only
 * what the Paymob account takes — cards (Visa, Mastercard, mada), Apple Pay,
 * Tamara and Madfu. Amex, Google Pay and Tabby stay defined for when they are
 * switched on.
 */
export const PAY_MARKS: readonly PayMarkId[] = [
  'visa',
  'mastercard',
  'mada',
  'applepay',
  'tamara',
  'madfu',
]

export function payMarkLabel(id: PayMarkId): string {
  return MARKS[id].label
}

/**
 * One mark, fitted into a box of the same size for every brand (owner,
 * 4 Dec 2026: «ظبط احجامهم»): a wide wordmark fills the width, a card-shaped
 * mark the height, and the row lines up as an even grid.
 */
export function PayMark({ id, ground = 'light' }: { id: PayMarkId; ground?: 'light' | 'dark' }) {
  const mark: Mark = MARKS[id]
  const src = ground === 'dark' ? (mark.onDark ?? mark.src) : mark.src
  return (
    <span className="paymark">
      {/* eslint-disable-next-line @next/next/no-img-element -- a few-KB static mark */}
      <img
        src={src}
        alt={mark.label}
        width={mark.width}
        height={mark.height}
        style={{ '--pm-fill': mark.scale } as CSSProperties}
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
  ground,
}: {
  ids?: readonly PayMarkId[]
  label: string
  ground?: 'light' | 'dark'
}) {
  return (
    <ul className="paymarks" aria-label={label}>
      {ids.map((id) => (
        <li key={id}>
          <PayMark id={id} ground={ground} />
        </li>
      ))}
    </ul>
  )
}
