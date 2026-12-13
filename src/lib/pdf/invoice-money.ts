/**
 * Amounts on the invoice PDF.
 *
 * - Whole amounts drop the decimals («1,395» not «1,395.00»); an amount with
 *   real fractions keeps them, so a total is never shown rounded.
 * - Saudi riyals use the official riyal sign (U+20C1, SAMA 2025) instead of
 *   «ر.س.» / «SAR», placed to the left of the number with a space, in every
 *   language (SAMA usage rules). The PDF embeds a face for the sign
 *   ('BT Riyal', ./brand-assets).
 */

import { minorUnitExponent, moneyLocale } from '@/lib/money'

export const RIYAL_SIGN = '⃁'

export function invoiceMoney(minor: number, currency: string, locale: string): string {
  const code = currency.toUpperCase()
  const exponent = minorUnitExponent(code)
  const value = minor / 10 ** exponent
  const digits = Number.isInteger(value) ? 0 : exponent
  const rtl = locale.toLowerCase().startsWith('ar')

  if (code === 'SAR') {
    const number = new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value)
    // One left-to-right run, so the sign stays on the left inside Arabic text.
    return `⁦${RIYAL_SIGN} ${number}⁩`
  }

  const text = new Intl.NumberFormat(moneyLocale(locale, code), {
    style: 'currency',
    currency: code,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
  return rtl ? `⁦${text}⁩` : text
}

/**
 * «−» / «+» + an amount from `invoiceMoney` (or `formatMoney`).
 *
 * An amount wrapped in its own LTR isolate takes the sign inside, right after
 * the opening mark, so it stays beside the amount in an Arabic page. An
 * Arabic-ordered amount (LRI RLM «155.00» NBSP «ر.س.» RLM PDI) gets the sign
 * and the digits in their own LTR isolate and keeps the currency in place.
 * A plain Latin amount just takes the sign in front.
 */
export function signedMoney(sign: string, formatted: string): string {
  const arabicOrder = /^(⁦?‏)([^ ]+)([\s\S]*)$/.exec(formatted)
  if (arabicOrder !== null) {
    return `${arabicOrder[1]}⁦${sign}${arabicOrder[2]}⁩${arabicOrder[3]}`
  }
  if (formatted.startsWith('⁦')) return `⁦${sign}${formatted.slice(1)}`
  return `${sign}${formatted}`
}
