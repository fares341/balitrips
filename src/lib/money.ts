/**
 * Money.
 *
 * Every amount in this system is an integer count of minor units plus an
 * ISO 4217 code. There are no floats anywhere in the pricing path, and
 * there is no implied currency.
 */

/**
 * Minor-unit exponent by currency. Most are 2, but not all — assuming 100
 * silently multiplies a Kuwaiti dinar by 10 and divides a yen by 100.
 */
const ZERO_DECIMAL = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
])

const THREE_DECIMAL = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'])

export function minorUnitExponent(currency: string): number {
  const code = currency.toUpperCase()
  if (ZERO_DECIMAL.has(code)) return 0
  if (THREE_DECIMAL.has(code)) return 3
  return 2
}

/**
 * The Intl locale to format an amount with. US dollars print as "$49" in
 * every language (site terminology: not "49 US$" or "US$49"), so USD is
 * formatted with en-US; other currencies keep the page's own conventions.
 */
export function moneyLocale(locale: string, currency: string): string {
  return currency.toUpperCase() === 'USD' ? 'en-US' : locale
}

/**
 * Format for display, localized.
 *
 * - A whole amount drops its decimals («1,250», «$371»); real fractions stay.
 * - Saudi riyals use the official riyal sign (U+20C1, SAMA 2025) on the left
 *   of the number — on pages, which embed a face for it (styles/fonts.ts).
 *   `plain` keeps the text symbol («ر.س.», «SAR») for channels that cannot
 *   carry the font: e-mail, WhatsApp text, staff alerts, exports, the
 *   assistant, PDFs without the riyal face.
 */
export function formatMoney(
  minor: number,
  currency: string,
  locale: string,
  options?: { plain?: boolean },
): string {
  const code = currency.toUpperCase()
  const exponent = minorUnitExponent(code)
  const value = minor / 10 ** exponent
  const digits = Number.isInteger(value) ? 0 : exponent
  if (code === 'SAR' && !options?.plain) {
    const number = new Intl.NumberFormat(moneyLocale(locale, code), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value)
    return `\u2066\u20c1\u00a0${number}\u2069`
  }
  const text = new Intl.NumberFormat(moneyLocale(locale, code), {
    style: 'currency',
    currency: code,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
  // Inside Arabic text the bidi algorithm splits "US$ 59.00" and moves the
  // symbol ("$US 59.00"). LRI…PDI isolates the amount as one left-to-right
  // run wherever the string lands — JSX, attributes, emails, PDFs.
  return isRtlLocale(locale) ? `\u2066${text}\u2069` : text
}

/** `formatMoney` with the text currency symbol, for text channels (see above). */
export function formatMoneyPlain(minor: number, currency: string, locale: string): string {
  return formatMoney(minor, currency, locale, { plain: true })
}

function isRtlLocale(locale: string): boolean {
  const language = locale.toLowerCase().split(/[-_]/)[0]
  return language === 'ar' || language === 'he' || language === 'fa' || language === 'ur'
}

/**
 * Sum line totals.
 *
 * Sums minor units directly. Never round per line and then add — that
 * accumulates error across a multi-item cart.
 */
export function sumMinor(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0)
}

export function lineTotalMinor(unitPriceMinor: number, quantity: number): number {
  if (!Number.isInteger(unitPriceMinor)) {
    throw new Error(`unitPriceMinor must be an integer, got ${unitPriceMinor}`)
  }
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error(`quantity must be a non-negative integer, got ${quantity}`)
  }
  return unitPriceMinor * quantity
}

/**
 * Split an amount across n parts without losing or inventing minor units.
 * Used for proportional partial refunds.
 */
export function allocateMinor(totalMinor: number, weights: readonly number[]): number[] {
  const weightSum = weights.reduce((a, b) => a + b, 0)
  if (weightSum === 0) return weights.map(() => 0)

  const raw = weights.map((w) => (totalMinor * w) / weightSum)
  const floored = raw.map(Math.floor)
  let remainder = totalMinor - floored.reduce((a, b) => a + b, 0)

  // Hand the leftover units to the largest fractional parts, so the
  // allocation always sums back to exactly totalMinor.
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac)

  const result = [...floored]
  for (const { index } of order) {
    if (remainder <= 0) break
    result[index] = (result[index] ?? 0) + 1
    remainder--
  }
  return result
}
