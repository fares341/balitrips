/**
 * The one price formatter, shared by React (server and client) and by the
 * tiny inline script that converts prices before first paint
 * (`./money-runtime`). The script is built from `formatMoneyText.toString()`,
 * so this function must stay self-contained: no imports, no closures, no
 * syntax a compiler would rewrite into a helper (spread, classes, ?.).
 */

/* eslint-disable no-var -- serialised into a pre-hydration inline script */
/**
 * `catalog` (every public price, Dec 2026): a whole amount, always rounded
 * UP — the owner: «no price may go down» — with no «≈» in front ($86.67 →
 * $87, 187.50 ر.س → 188 ر.س). Without it the amount is exact (checkout,
 * invoices, Studio). Saudi riyals use the riyal sign «⃁ 188» (U+20C1).
 *
 * Direction (site audit, Nov 2026). In Arabic, Intl prints a foreign amount
 * as number-then-symbol with a right-to-left mark ("‏26.67 US$"), which the
 * page then drew mirrored: «US$ 26.67». So in Arabic:
 *  - a currency with an Arabic symbol (ر.س / د.إ / ج.م) keeps Intl's Arabic
 *    form, which starts with a right-to-left mark;
 *  - any other currency is written the way that currency is written
 *    everywhere ("$27", "€25", "Rp 435,000"), isolated left-to-right.
 * The isolate (U+2066 … U+2069) makes the amount read the same wherever it
 * lands: a <bdi>, a sentence, an attribute. English and
 * Indonesian text is left-to-right throughout and needs none.
 */
export function formatMoneyText(
  amount: number,
  currency: string,
  locale: string,
  catalog?: boolean,
): string {
  var code = String(currency).toUpperCase()
  var whole = { IDR: 1, JPY: 1, EGP: 1, INR: 1, TRY: 1, CNY: 1 } as Record<string, number>
  var value = amount
  if (catalog) {
    // Up, never down; the epsilon keeps float noise (50.000000001) at 50.
    value = Math.ceil(amount - 1e-9)
    if (code === 'IDR' && value >= 10000) value = Math.ceil(value / 1000 - 1e-9) * 1000
  } else if (code === 'IDR') {
    value = amount >= 10000 ? Math.round(amount / 1000) * 1000 : Math.round(amount)
  } else if (whole[code] === 1 || (amount >= 100 && code !== 'SAR')) {
    // SAR is the charged currency: shown exactly (246.90, not 247).
    value = Math.round(amount)
  } else {
    value = Math.round(amount * 100) / 100
  }
  var arabic = locale === 'ar' || locale.indexOf('ar-') === 0
  var intl = arabic
    ? 'ar-SA-u-nu-latn'
    : locale === 'id' || locale.indexOf('id-') === 0
      ? 'id-ID'
      : 'en-US'
  var isWhole = Math.round(value) === value
  function format(tag: string, display: 'symbol' | 'narrowSymbol'): string {
    return new Intl.NumberFormat(tag, {
      style: 'currency',
      currency: code,
      currencyDisplay: display,
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: isWhole ? 0 : 2,
    }).format(value)
  }
  // «$» alone means US dollars on this site: other dollars keep their prefix.
  function plain(tag: string): string {
    var narrow = format(tag, 'narrowSymbol')
    return code !== 'USD' && narrow.indexOf('$') !== -1 ? format(tag, 'symbol') : narrow
  }
  try {
    // Saudi riyals: the official riyal sign (U+20C1, SAMA 2025), on the left
    // of the number with a space in every language (SAMA usage rules), as one
    // left-to-right run. The site embeds a face for it (styles/fonts.ts).
    if (code === 'SAR') {
      var digits = new Intl.NumberFormat(intl, {
        minimumFractionDigits: isWhole ? 0 : 2,
        maximumFractionDigits: isWhole ? 0 : 2,
      }).format(value)
      return '\u2066\u20c1\u00a0' + digits + '\u2069'
    }
    if (!arabic) {
      return code === 'USD' && intl !== 'en-US' ? format(intl, 'symbol') : plain(intl)
    }
    // EGP's narrow symbol is the Latin «E£»; its full Arabic symbol is «ج.م.».
    var local = format(intl, code === 'EGP' ? 'symbol' : 'narrowSymbol')
    // Arabic symbol: Intl's own right-to-left form (it carries the marks).
    if (/[\u0600-\u06FF]/.test(local)) {
      // «ر.س.» → «ر.س» (the dot before the closing marks).
      return catalog ? local.replace(/\.([\u200e\u200f\s]*)$/, '$1') : local
    }
    return '\u2066' + plain('en-US') + '\u2069'
  } catch {
    return code + ' ' + value
  }
}
/* eslint-enable no-var */
