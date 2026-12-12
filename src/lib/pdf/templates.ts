/**
 * PDF templates.
 *
 * Pure string builders: localized data in, a complete self-contained HTML
 * document out. No database, no environment, no network.
 *
 * SELF-CONTAINED IS A HARD REQUIREMENT. Gotenberg runs with
 * `--chromium-allow-list=file:///tmp/.*`, so any remote font, stylesheet or
 * image is simply not fetched and the document renders without it. That is
 * the SSRF protection working as intended — these documents are built from
 * admin-authored content, and a `<img src="http://169.254.169.254/…">` in a
 * description must not turn the renderer into a proxy for the droplet's
 * metadata service. Everything below is inline.
 *
 * ARABIC. The container must have **Noto Naskh Arabic** available (Debian:
 * `fonts-noto-core`). The stack below names it first for RTL documents and
 * falls back through the other Noto Arabic faces; with no Arabic face at all
 * Chromium emits tofu, and — worse — a Latin fallback renders the code points
 * unshaped and left-to-right, which looks like text and is not.
 *
 * Unlike the email templates, this markup CAN use logical properties without
 * a physical fallback: the only renderer is a current Chromium, which
 * supports `padding-inline-start`, `border-inline-start` and `text-align:
 * start` fully. Mirroring is therefore automatic from `dir` alone.
 */

import { localeConfig, type Locale } from '@/i18n/config'
import { escapeHtml } from '@/lib/email/render'

const COLOR = {
  ink: '#1c2a1f',
  forest: '#1b3f22',
  muted: '#6e7b6f',
  line: '#e4e0d8',
  accent: '#e07e00',
  wash: '#f6f4f0',
} as const

const LATIN_STACK = "'Noto Sans','DejaVu Sans','Liberation Sans',Arial,sans-serif"
// Latin inside an Arabic document (names, e-mails, «Bali Trips») falls through
// to Noto Sans rather than a serif default.
const ARABIC_STACK =
  "'Noto Naskh Arabic','Noto Sans Arabic','Noto Kufi Arabic','Noto Sans','DejaVu Sans',sans-serif"

function baseStyles(locale: Locale): string {
  const { dir } = localeConfig[locale]
  const family = dir === 'rtl' ? ARABIC_STACK : LATIN_STACK
  // Arabic script has a taller x-height relative to Latin at the same point
  // size, so an Arabic document set at the Latin size reads cramped.
  const bodySize = dir === 'rtl' ? '11.5pt' : '10.5pt'
  const lineHeight = dir === 'rtl' ? '1.85' : '1.65'

  return `
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      font-family: ${family};
      font-size: ${bodySize};
      line-height: ${lineHeight};
      color: ${COLOR.ink};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .wordmark {
      font-size: 9pt;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: ${COLOR.accent};
      font-weight: 700;
      margin: 0 0 6mm;
      text-align: start;
    }
    h1 {
      font-size: 22pt;
      line-height: 1.2;
      margin: 0 0 3mm;
      color: ${COLOR.forest};
      text-align: start;
    }
    h2 {
      font-size: 12pt;
      margin: 0 0 2mm;
      color: ${COLOR.forest};
      text-align: start;
    }
    p { margin: 0 0 3mm; text-align: start; }
    .lede { font-size: 11pt; color: ${COLOR.muted}; margin: 0 0 6mm; }
    .meta {
      display: flex;
      gap: 6mm;
      flex-wrap: wrap;
      font-size: 9pt;
      color: ${COLOR.muted};
      border-block: 1px solid ${COLOR.line};
      padding-block: 3mm;
      margin: 0 0 8mm;
    }
    .day {
      /* Never split a day across a page break — the whole point of the
         document is that one day fits on one glance. */
      break-inside: avoid;
      page-break-inside: avoid;
      padding-inline-start: 12mm;
      padding-block: 0 6mm;
      position: relative;
      border-inline-start: 1px solid ${COLOR.line};
      margin-inline-start: 4mm;
    }
    .day:last-child { border-inline-start-color: transparent; }
    .day-number {
      position: absolute;
      inset-inline-start: -4mm;
      inset-block-start: 0;
      width: 8mm;
      height: 8mm;
      border-radius: 50%;
      background: ${COLOR.accent};
      color: #fff;
      font-size: 8pt;
      font-weight: 700;
      line-height: 8mm;
      text-align: center;
    }
    .day-label { font-size: 8.5pt; letter-spacing: 0.08em; text-transform: uppercase; color: ${COLOR.muted}; margin: 0 0 1mm; }
    .day-area { font-size: 9pt; color: ${COLOR.muted}; margin: 0 0 2mm; }
    .free-day { color: ${COLOR.muted}; font-style: italic; }
    .day-places { margin: 0 0 2mm; padding-inline-start: 5mm; font-size: 9.5pt; }
    .day-places li { margin: 0 0 1.2mm; }
    .day a, .day-places a { color: ${COLOR.accent}; }
    table { width: 100%; border-collapse: collapse; margin: 0 0 6mm; }
    th {
      font-size: 8.5pt;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: ${COLOR.muted};
      border-bottom: 1px solid ${COLOR.line};
      padding: 0 0 2mm;
      text-align: start;
      font-weight: 600;
    }
    td { padding: 3mm 0; border-bottom: 1px solid ${COLOR.line}; vertical-align: top; text-align: start; }
    .numeric { text-align: end; white-space: nowrap; }
    .total td { border-bottom: none; font-weight: 700; color: ${COLOR.forest}; padding-block-start: 4mm; }
    .callout {
      background: ${COLOR.wash};
      border-radius: 3mm;
      padding: 5mm;
      margin: 0 0 6mm;
      font-size: 10pt;
    }
    .fine {
      font-size: 8.5pt;
      color: ${COLOR.muted};
      border-block-start: 1px solid ${COLOR.line};
      padding-block-start: 3mm;
      margin-block-start: 8mm;
      text-align: start;
    }
    .acts-link {
      display: flex;
      gap: 5mm;
      align-items: center;
      margin-block: 6mm;
      padding: 4mm 5mm;
      border: 0.4mm solid ${COLOR.line};
      border-radius: 3mm;
      break-inside: avoid;
    }
    .acts-qr { flex: 0 0 26mm; width: 26mm; height: 26mm; }
    .acts-qr svg { width: 100%; height: 100%; }
    .acts-link p { margin: 0 0 1.5mm; }
    .acts-title { font-weight: 700; font-size: 12pt; }
    .acts-link a { word-break: break-all; font-size: 8.5pt; }
  `
}

function documentShell(locale: Locale, title: string, body: string): string {
  const { dir } = localeConfig[locale]
  return `<!doctype html>
<html lang="${locale}" dir="${dir}">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(title)}</title>
    <style>${baseStyles(locale)}</style>
  </head>
  <body dir="${dir}">
${body}
  </body>
</html>`
}

/* --------------------------------------------------------------------------
   Itinerary
   -------------------------------------------------------------------------- */

export interface ItineraryPdfDay {
  dayNumber: number
  /** Authored title, or the linked activity's name. Null on a free day. */
  title: string | null
  description: string | null
  area: string | null
  isFreeDay: boolean
  /** Google Maps link for the day's activity, when it has one. */
  mapsUrl?: string | null
  /** The day's places in visiting order, each with its Google Maps link. */
  places?: readonly { name: string; time: string | null; note: string | null; mapsUrl: string }[]
}

export interface ItineraryPdfInput {
  locale: Locale
  /** Localized itinerary name. */
  name: string
  blurb: string | null
  version: number
  days: readonly ItineraryPdfDay[]
  /**
   * Itineraries phase 3: «احجز كل فعاليات جدولك» — link + QR to the buyer-only
   * page, on the first and the last page. `qrSvg` is generated by us.
   */
  activitiesLink?: { url: string; qrSvg: string; title: string; body: string } | null
  /** Pre-formatted, already localized. */
  labels: {
    brand: string
    dayByDay: string
    dayNumber: (n: number) => string
    freeDay: string
    /** Link text for a Google Maps link ("Open in Google Maps"). */
    maps?: string
    version: string
    generated: string
    confidential: string
    daysCount: string
  }
}

export function itineraryPdfHtml(input: ItineraryPdfInput): string {
  const { labels } = input
  const mapsLabel = labels.maps ?? 'Google Maps'
  const places = (day: ItineraryPdfDay): string =>
    day.places === undefined || day.places.length === 0
      ? ''
      : `<ol class="day-places">${day.places
          .map(
            (place) =>
              `<li><strong>${escapeHtml(place.name)}</strong>${
                place.time === null
                  ? ''
                  : ` <span class="day-area">${escapeHtml(place.time)}</span>`
              } — <a href="${escapeHtml(place.mapsUrl)}">${escapeHtml(mapsLabel)}</a>${
                place.note === null
                  ? ''
                  : `<br><span class="day-area">${escapeHtml(place.note)}</span>`
              }</li>`,
          )
          .join('')}</ol>`

  const days = input.days
    .map((day) => {
      const heading =
        day.isFreeDay && (day.title === null || day.title.trim() === '')
          ? `<h2 class="free-day">${escapeHtml(labels.freeDay)}</h2>`
          : `<h2>${escapeHtml(day.title ?? labels.freeDay)}</h2>`

      return `      <section class="day">
        <span class="day-number">${escapeHtml(String(day.dayNumber))}</span>
        <p class="day-label">${escapeHtml(labels.dayNumber(day.dayNumber))}</p>
        ${heading}
        ${day.area === null ? '' : `<p class="day-area">${escapeHtml(day.area)}</p>`}
        ${day.description === null ? '' : `<p>${escapeHtml(day.description)}</p>`}
        ${
          day.mapsUrl
            ? `<p class="day-area"><a href="${escapeHtml(day.mapsUrl)}">${escapeHtml(mapsLabel)}</a></p>`
            : ''
        }
        ${places(day)}
      </section>`
    })
    .join('\n')

  const link = input.activitiesLink
  const linkBox =
    link === undefined || link === null
      ? ''
      : `    <div class="acts-link">
      <div class="acts-qr">${link.qrSvg}</div>
      <div>
        <p class="acts-title">${escapeHtml(link.title)}</p>
        <p class="day-area">${escapeHtml(link.body)}</p>
        <p><a href="${escapeHtml(link.url)}">${escapeHtml(link.url)}</a></p>
      </div>
    </div>`

  const body = `    <p class="wordmark">${escapeHtml(labels.brand)}</p>
    <h1>${escapeHtml(input.name)}</h1>
    ${input.blurb === null ? '' : `<p class="lede">${escapeHtml(input.blurb)}</p>`}
    <div class="meta">
      <span>${escapeHtml(labels.daysCount)}</span>
      <span>${escapeHtml(labels.version)}</span>
      <span>${escapeHtml(labels.generated)}</span>
    </div>
${linkBox}
    <h2>${escapeHtml(labels.dayByDay)}</h2>
${days}
${linkBox}
    <p class="fine">${escapeHtml(labels.confidential)}</p>`

  return documentShell(input.locale, input.name, body)
}

/* --------------------------------------------------------------------------
   Voucher
   -------------------------------------------------------------------------- */

export interface VoucherPdfLine {
  name: string
  detail: string | null
  quantity: string
  amount: string
}

export interface VoucherPdfInput {
  locale: Locale
  orderNumber: string
  travellerName: string
  lines: readonly VoucherPdfLine[]
  /** Phase 4: discount, fees, tax between the lines and the total. */
  adjustments?: readonly { label: string; amount: string }[]
  totalLabel: string
  totalAmount: string
  labels: {
    brand: string
    title: string
    intro: string
    orderNumber: string
    traveller: string
    placed: string
    placedValue: string
    columnItem: string
    columnQuantity: string
    columnAmount: string
    confidential: string
  }
}

export function voucherPdfHtml(input: VoucherPdfInput): string {
  const { labels } = input

  const rows = input.lines
    .map(
      (line) => `      <tr>
        <td>${escapeHtml(line.name)}${
          line.detail === null ? '' : `<br><span class="day-area">${escapeHtml(line.detail)}</span>`
        }</td>
        <td class="numeric">${escapeHtml(line.quantity)}</td>
        <td class="numeric">${escapeHtml(line.amount)}</td>
      </tr>`,
    )
    .join('\n')

  const body = `    <p class="wordmark">${escapeHtml(labels.brand)}</p>
    <h1>${escapeHtml(labels.title)}</h1>
    <div class="meta">
      <span>${escapeHtml(labels.orderNumber)}: ${escapeHtml(input.orderNumber)}</span>
      <span>${escapeHtml(labels.traveller)}: ${escapeHtml(input.travellerName)}</span>
      <span>${escapeHtml(labels.placed)}: ${escapeHtml(labels.placedValue)}</span>
    </div>
    <div class="callout">${escapeHtml(labels.intro)}</div>
    <table>
      <thead>
        <tr>
          <th>${escapeHtml(labels.columnItem)}</th>
          <th class="numeric">${escapeHtml(labels.columnQuantity)}</th>
          <th class="numeric">${escapeHtml(labels.columnAmount)}</th>
        </tr>
      </thead>
      <tbody>
${rows}
${adjustmentRows(input.adjustments ?? [])}
        <tr class="total">
          <td colspan="2">${escapeHtml(input.totalLabel)}</td>
          <td class="numeric">${escapeHtml(input.totalAmount)}</td>
        </tr>
      </tbody>
    </table>
    <p class="fine">${escapeHtml(labels.confidential)}</p>`

  return documentShell(input.locale, `${labels.title} ${input.orderNumber}`, body)
}

function adjustmentRows(rows: readonly { label: string; amount: string }[]): string {
  return rows
    .map(
      (row) => `        <tr>
          <td colspan="2">${escapeHtml(row.label)}</td>
          <td class="numeric">${escapeHtml(row.amount)}</td>
        </tr>`,
    )
    .join('\n')
}

/* --------------------------------------------------------------------------
   Invoice (phase 4)
   -------------------------------------------------------------------------- */

export interface InvoicePdfInput {
  locale: Locale
  invoiceNumber: string
  orderNumber: string
  issuedValue: string
  /** Seller lines (name, address, tax id, contact); empty ones already dropped. */
  seller: readonly string[]
  /** Buyer lines (name, e-mail, phone, country). */
  buyer: readonly string[]
  lines: readonly VoucherPdfLine[]
  subtotal: { label: string; amount: string }
  adjustments: readonly { label: string; amount: string }[]
  total: { label: string; amount: string }
  /** What the card was actually debited (SAR), when it differs from the total's currency. */
  charged?: { label: string; amount: string } | null
  labels: {
    brand: string
    title: string
    invoiceNumber: string
    orderNumber: string
    issued: string
    seller: string
    buyer: string
    columnItem: string
    columnQuantity: string
    columnAmount: string
    paidNote: string
    /** Short status badge next to the title («مدفوعة»). */
    paid?: string
  }
}

const INVOICE_STYLES = `
    .inv-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm; margin: 0 0 7mm; }
    .inv-head .wordmark { margin: 0 0 1.5mm; font-size: 11pt; }
    .inv-site { font-size: 8.5pt; color: ${COLOR.muted}; }
    .inv-title { text-align: end; }
    .inv-title h1 { margin: 0 0 2mm; font-size: 24pt; text-align: end; }
    .inv-badge {
      display: inline-block;
      padding: 1mm 3.5mm;
      border-radius: 10mm;
      background: #e3f1e5;
      color: ${COLOR.forest};
      font-size: 8.5pt;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .inv-meta {
      display: flex;
      border: 1px solid ${COLOR.line};
      border-radius: 2.5mm;
      margin: 0 0 6mm;
      break-inside: avoid;
    }
    .inv-meta > div { flex: 1; padding: 3mm 4mm; min-width: 0; }
    .inv-meta > div + div { border-inline-start: 1px solid ${COLOR.line}; }
    .inv-label { display: block; font-size: 8pt; color: ${COLOR.muted}; margin: 0 0 0.5mm; }
    .inv-value { font-weight: 700; font-size: 10pt; }
    .inv-parties { display: flex; gap: 5mm; margin: 0 0 7mm; break-inside: avoid; }
    .inv-party { flex: 1; min-width: 0; background: ${COLOR.wash}; border-radius: 2.5mm; padding: 4mm 5mm; }
    .inv-party h2 { font-size: 8.5pt; color: ${COLOR.muted}; letter-spacing: 0.06em; text-transform: uppercase; margin: 0 0 1.5mm; }
    .inv-party div { font-size: 9.5pt; }
    .inv-party .inv-name { font-weight: 700; font-size: 10.5pt; }
    .inv-items, .inv-sum table { border-collapse: separate; border-spacing: 0; }
    .inv-items { margin: 0 0 5mm; }
    .inv-items th { background: ${COLOR.forest}; color: #fff; padding: 2.5mm 3mm; border: none; }
    .inv-items th:first-child { border-start-start-radius: 2mm; border-end-start-radius: 2mm; }
    .inv-items th:last-child { border-start-end-radius: 2mm; border-end-end-radius: 2mm; }
    .inv-items td { padding: 3mm; }
    .inv-items tr { break-inside: avoid; }
    .inv-items .day-area { display: block; margin: 0.5mm 0 0; font-size: 8.5pt; }
    .inv-sum { display: flex; justify-content: flex-end; margin: 0 0 8mm; break-inside: avoid; }
    .inv-sum table { width: 82mm; margin: 0; }
    .inv-sum td { padding: 2mm 3mm; }
    .inv-sum .total td {
      background: ${COLOR.forest};
      color: #fff;
      font-size: 12pt;
      padding: 3mm;
      border: none;
    }
    .inv-sum .total td:first-child { border-start-start-radius: 2mm; border-end-start-radius: 2mm; }
    .inv-sum .total td:last-child { border-start-end-radius: 2mm; border-end-end-radius: 2mm; }
    .inv-sum .charged td { border: none; font-size: 8.5pt; color: ${COLOR.muted}; }
    .inv-foot { display: flex; justify-content: space-between; gap: 6mm; }
    .inv-foot .fine { margin: 0; flex: 1; }
    bdi { unicode-bidi: isolate; }
`

/**
 * Every value that can mix scripts (a phone number, an e-mail, an amount, an
 * id) is isolated, so «+966 55 247 2655» does not come out reversed inside an
 * Arabic document. `<bdi>` takes its direction from its own first strong
 * character and falls back to left-to-right.
 */
const iso = (value: string) => `<bdi>${escapeHtml(value)}</bdi>`

export function invoicePdfHtml(input: InvoicePdfInput): string {
  const { labels } = input
  const party = (title: string, lines: readonly string[]) =>
    lines.length === 0
      ? ''
      : `<div class="inv-party">
        <h2>${escapeHtml(title)}</h2>
        ${lines
          .map((line, index) => `<div${index === 0 ? ' class="inv-name"' : ''}>${iso(line)}</div>`)
          .join('\n        ')}
      </div>`
  const rows = input.lines
    .map(
      (line) => `      <tr>
        <td>${escapeHtml(line.name)}${
          line.detail === null ? '' : `<span class="day-area">${escapeHtml(line.detail)}</span>`
        }</td>
        <td class="numeric">${iso(line.quantity)}</td>
        <td class="numeric">${iso(line.amount)}</td>
      </tr>`,
    )
    .join('\n')
  const sumRow = (label: string, amount: string, cls = '') => `        <tr${cls ? ` class="${cls}"` : ''}>
          <td>${escapeHtml(label)}</td>
          <td class="numeric">${iso(amount)}</td>
        </tr>`
  const showSubtotal = input.adjustments.length > 0 || input.subtotal.amount !== input.total.amount

  const body = `    <style>${INVOICE_STYLES}</style>
    <div class="inv-head">
      <div>
        <p class="wordmark">${escapeHtml(labels.brand)}</p>
        <div class="inv-site"><bdi>balitrips.co</bdi></div>
      </div>
      <div class="inv-title">
        <h1>${escapeHtml(labels.title)}</h1>
        ${labels.paid ? `<span class="inv-badge">${escapeHtml(labels.paid)}</span>` : ''}
      </div>
    </div>
    <div class="inv-meta">
      <div><span class="inv-label">${escapeHtml(labels.invoiceNumber)}</span><span class="inv-value">${iso(input.invoiceNumber)}</span></div>
      <div><span class="inv-label">${escapeHtml(labels.orderNumber)}</span><span class="inv-value">${iso(input.orderNumber)}</span></div>
      <div><span class="inv-label">${escapeHtml(labels.issued)}</span><span class="inv-value">${iso(input.issuedValue)}</span></div>
    </div>
    <div class="inv-parties">
      ${party(labels.seller, input.seller)}
      ${party(labels.buyer, input.buyer)}
    </div>
    <table class="inv-items">
      <thead>
        <tr>
          <th>${escapeHtml(labels.columnItem)}</th>
          <th class="numeric">${escapeHtml(labels.columnQuantity)}</th>
          <th class="numeric">${escapeHtml(labels.columnAmount)}</th>
        </tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>
    <div class="inv-sum">
      <table>
        <tbody>
${[
  showSubtotal ? sumRow(input.subtotal.label, input.subtotal.amount) : '',
  ...input.adjustments.map((row) => sumRow(row.label, row.amount)),
  sumRow(input.total.label, input.total.amount, 'total'),
  input.charged ? sumRow(input.charged.label, input.charged.amount, 'charged') : '',
]
  .filter((row) => row !== '')
  .join('\n')}
        </tbody>
      </table>
    </div>
    <div class="inv-foot">
      <p class="fine">${escapeHtml(labels.paidNote)}</p>
    </div>`

  return documentShell(input.locale, `${labels.title} ${input.invoiceNumber}`, body)
}
