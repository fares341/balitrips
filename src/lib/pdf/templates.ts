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
  /** Embedded logo + faces (./brand-assets). Without them: text wordmark, Noto faces. */
  assets?: { logo: string | null; fontCss: string } | null
  /** Ticket facts: the first travel date across the lines, already formatted. */
  firstTravel?: string | null
  /** QR on the ticket stub: an inline SVG (`qrSvg`) of the invoice's own link, and its caption. */
  qr?: { svg: string; caption: string } | null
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
    /** Ticket labels: «العميل», «عدد الخدمات», «أول رحلة», «حجزك» → «بالي». */
    customer?: string
    services?: string
    firstTravel?: string
    routeFrom?: string
    routeTo?: string
  }
}

/** Bali Trips brand guideline (src/styles/tokens.css). */
const BT = {
  forest: '#26552e',
  forestDeep: '#1b3f22',
  forestInk: '#13301a',
  palm: '#71ff85',
  orange: '#ff9000',
  orangeDeep: '#e07e00',
  orangeSoft: '#ffebd1',
  ivory: '#fffbf8',
  ivory2: '#f6f0e9',
  ivory3: '#ede5db',
  ink: '#1c2a1f',
  text: '#2f4234',
  muted: '#5f6e62',
  line: 'rgba(38, 85, 46, 0.16)',
} as const

/**
 * The invoice prints on ivory paper edge to edge: zero Gotenberg margins, and
 * the page margins below come from CSS (`@page`).
 */
export const INVOICE_PAGE_MARGINS = { top: 0, bottom: 0, left: 0, right: 0 } as const

/** Width of the ticket's dark stub, used by the stub and the two punched notches. */
const STUB = '64mm'

function invoiceStyles(locale: Locale): string {
  const rtl = localeConfig[locale].dir === 'rtl'
  // Jakarta first in both stacks (as on the site): Latin words, prices and
  // ids use it; Arabic letters fall through to Almarai.
  const family = `'BT Riyal','BT Jakarta','BT Almarai',${rtl ? ARABIC_STACK : LATIN_STACK}`
  const caps = rtl ? '' : 'text-transform: uppercase; letter-spacing: 0.06em;'
  return `
    /* Page 1 keeps its own padding; later pages of a long invoice get a margin. */
    @page { size: A4; margin: 12mm 0; background: ${BT.ivory2}; }
    @page :first { margin: 0; }
    * { box-sizing: border-box; }
    html { background: ${BT.ivory2}; }
    html, body { margin: 0; padding: 0; }
    body {
      font-family: ${family};
      font-size: ${rtl ? '10.5pt' : '10pt'};
      line-height: ${rtl ? '1.65' : '1.5'};
      color: ${BT.ink};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    bdi { unicode-bidi: isolate; }
    .num { font-family: 'BT Riyal','BT Jakarta','BT Almarai',${LATIN_STACK}; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .page { min-height: 297mm; padding: 14mm 14mm 11mm; display: flex; flex-direction: column; gap: 6mm; }

    .top { display: flex; justify-content: space-between; align-items: center; }
    .logo { height: 13mm; width: auto; display: block; }
    .logo-text { font-size: 22pt; font-weight: 800; color: ${BT.forest}; }
    .logo-text b { color: ${BT.orange}; }
    .top-meta { font-size: 9pt; color: ${BT.muted}; text-align: end; line-height: 1.5; }
    .top-meta b { display: block; font-size: 11pt; color: ${BT.forestInk}; }

    /* The ticket */
    .ticket {
      position: relative; display: flex; overflow: hidden;
      background: #fff; border-radius: 6mm;
      box-shadow: 0 1mm 4mm rgba(19, 48, 26, 0.08);
      break-inside: avoid;
    }
    .ticket-main { flex: 1; min-width: 0; padding: 8mm 9mm; }
    .route { display: flex; align-items: center; gap: 4mm; margin: 0 0 6mm; }
    /* Arabic letters hang below the baseline («بالي»): more line height and room under the city. */
    .city { font-size: 20pt; font-weight: 800; color: ${BT.forestInk}; line-height: ${rtl ? '1.35' : '1.1'}; }
    .city small { display: block; margin: ${rtl ? '1.4mm' : '1.6mm'} 0 0; font-size: 8pt; font-weight: 400; color: ${BT.muted}; letter-spacing: 0.02em; }
    .city.to { text-align: end; }
    .path { flex: 1; height: 0; border-top: 0.5mm dashed ${BT.orange}; position: relative; }
    .path i {
      position: absolute; top: -3.6mm; left: 50%; transform: translateX(-50%)${rtl ? ' scaleX(-1)' : ''};
      background: #fff; padding: 0 1.5mm; color: ${BT.orange}; font-size: 12pt; font-style: normal; line-height: 1;
    }
    .facts { display: grid; grid-template-columns: 1.45fr 1fr 1fr; gap: 4mm 5mm; padding: 5mm 0 0; border-top: 0.3mm solid ${BT.ivory3}; }
    .k { display: block; font-size: 7.6pt; color: ${BT.muted}; ${caps} }
    .v { font-weight: 700; color: ${BT.forestInk}; }
    .stub {
      position: relative; width: ${STUB}; flex: 0 0 ${STUB};
      background: linear-gradient(165deg, ${BT.forest} 0%, ${BT.forestDeep} 60%, ${BT.forestInk} 100%);
      color: #fff; padding: 8mm 7mm;
      display: flex; flex-direction: column; justify-content: space-between; gap: 6mm;
    }
    .stub::before { content: ''; position: absolute; inset-inline-start: -0.5mm; top: 7mm; bottom: 7mm; border-inline-start: 0.9mm dashed rgba(255, 255, 255, 0.35); }
    .stub .k { color: rgba(255, 251, 248, 0.65); }
    .stub .big { display: block; margin: 0.6mm 0 0; font-size: 19pt; font-weight: 800; line-height: 1.2; color: #fff; }
    .stub .charged { display: block; margin: 1.4mm 0 0; font-size: 8pt; color: rgba(255, 251, 248, 0.7); }
    .paid { display: inline-block; margin: 2.6mm 0 0; padding: 0.8mm 3mm; border-radius: 9mm; background: ${BT.palm}; color: ${BT.forestInk}; font-size: 8.5pt; font-weight: 800; }
    .qr { display: flex; align-items: center; gap: 3mm; padding: 2.4mm; background: #fff; border-radius: 3mm; }
    .qr-code { flex: 0 0 22mm; width: 22mm; height: 22mm; }
    .qr-code svg { display: block; width: 100%; height: 100%; }
    .qr-caption { font-size: 7.6pt; line-height: 1.45; color: ${BT.forestInk}; font-weight: 700; }
    .qr-caption small { display: block; margin: 0.8mm 0 0; font-weight: 400; color: ${BT.muted}; font-size: 7pt; }
    .notch { position: absolute; width: 10mm; height: 10mm; border-radius: 50%; background: ${BT.ivory2}; inset-inline-end: calc(${STUB} - 5mm); }
    .notch.a { top: -5mm; }
    .notch.b { bottom: -5mm; }

    .card { background: #fff; border-radius: 6mm; padding: 7mm 9mm; }
    .parties { display: flex; gap: 8mm; break-inside: avoid; }
    .party { flex: 1; min-width: 0; }
    .party h2 { margin: 0 0 2mm; font-size: 8pt; font-weight: 700; color: ${BT.orangeDeep}; ${caps} }
    .party div { font-size: 9.5pt; color: ${BT.text}; }
    .party .pn { font-weight: 700; font-size: 11pt; color: ${BT.ink}; }

    table { width: 100%; border-collapse: collapse; }
    th { font-size: 8pt; font-weight: 700; color: ${BT.muted}; text-align: start; padding: 0 0 2.5mm; border-bottom: 0.4mm solid ${BT.forestInk}; ${caps} }
    td { padding: 3.6mm 0; border-bottom: 0.3mm solid ${BT.ivory3}; vertical-align: top; text-align: start; }
    tr { break-inside: avoid; }
    .item { font-weight: 700; color: ${BT.ink}; }
    .detail { display: block; font-size: 8.5pt; color: ${BT.muted}; font-weight: 400; }
    .c { text-align: center; width: 16mm; }
    .e { text-align: end; white-space: nowrap; width: 38mm; }
    .sum { width: 82mm; margin: 4mm 0 0; margin-inline-start: auto; break-inside: avoid; }
    .sum-row { display: flex; justify-content: space-between; gap: 4mm; padding: 1.4mm 0; font-size: 9.5pt; color: ${BT.text}; }
    .sum-total { display: flex; justify-content: space-between; gap: 4mm; margin: 2mm 0 0; padding: 3mm 0 0; border-top: 0.4mm solid ${BT.forestInk}; font-size: 14pt; font-weight: 800; color: ${BT.forestInk}; }
    .sum-charged { display: flex; justify-content: space-between; gap: 4mm; padding: 1.4mm 0 0; font-size: 8.5pt; color: ${BT.muted}; }

    .foot { margin-top: auto; display: flex; justify-content: space-between; align-items: center; gap: 6mm; font-size: 8.5pt; color: ${BT.muted}; }
    .foot b { color: ${BT.orangeDeep}; }
  `
}

/**
 * Every value that can mix scripts (a phone number, an e-mail, an amount, an
 * id) is isolated, so «+966 55 247 2655» does not come out reversed inside an
 * Arabic document. `<bdi>` takes its direction from its own first strong
 * character and falls back to left-to-right.
 */
const iso = (value: string) => `<bdi>${escapeHtml(value)}</bdi>`
/** An id, phone, date or amount: isolated and set in the Latin face. */
const num = (value: string) => `<bdi class="num">${escapeHtml(value)}</bdi>`

const SITE = 'balitrips.co'

export function invoicePdfHtml(input: InvoicePdfInput): string {
  const { labels } = input
  const { dir } = localeConfig[input.locale]
  const logo = input.assets?.logo ?? null

  const party = (title: string, lines: readonly string[]) =>
    lines.length === 0
      ? ''
      : `<div class="party">
          <h2>${escapeHtml(title)}</h2>
          ${lines
            .map((line, index) => `<div${index === 0 ? ' class="pn"' : ''}>${iso(line)}</div>`)
            .join('\n          ')}
        </div>`

  const fact = (label: string | undefined, value: string | null | undefined, asNumber = false) =>
    !label || !value
      ? ''
      : `<div><span class="k">${escapeHtml(label)}</span><span class="v">${asNumber ? num(value) : iso(value)}</span></div>`

  const rows = input.lines
    .map(
      (line) => `        <tr>
          <td class="item">${escapeHtml(line.name)}${
            line.detail === null ? '' : `<span class="detail">${escapeHtml(line.detail)}</span>`
          }</td>
          <td class="c">${num(line.quantity)}</td>
          <td class="e">${num(line.amount)}</td>
        </tr>`,
    )
    .join('\n')

  const showSubtotal = input.adjustments.length > 0 || input.subtotal.amount !== input.total.amount
  const sumRows = [showSubtotal ? input.subtotal : null, ...input.adjustments]
    .filter((row): row is { label: string; amount: string } => row !== null)
    .map(
      (row) =>
        `<div class="sum-row"><span>${escapeHtml(row.label)}</span><span>${num(row.amount)}</span></div>`,
    )
    .join('\n        ')

  const body = `<div class="page">
    <header class="top">
      ${
        logo === null
          ? `<div class="logo-text">Bali <b>Trips</b></div>`
          : `<img class="logo" src="${logo}" alt="${escapeHtml(labels.brand)}">`
      }
      <div class="top-meta"><b>${escapeHtml(labels.title)}</b><bdi>${SITE}</bdi></div>
    </header>

    <section class="ticket">
      <i class="notch a"></i><i class="notch b"></i>
      <div class="ticket-main">
        <div class="route">
          <div class="city">${escapeHtml(labels.routeFrom ?? labels.brand)}<small>Bali Trips</small></div>
          <div class="path"><i>✈</i></div>
          <div class="city to">${escapeHtml(labels.routeTo ?? 'Bali')}<small>Indonesia</small></div>
        </div>
        <div class="facts">
          ${fact(labels.invoiceNumber, input.invoiceNumber, true)}
          ${fact(labels.orderNumber, input.orderNumber, true)}
          ${fact(labels.issued, input.issuedValue, true)}
          ${fact(labels.customer, input.buyer[0])}
          ${fact(labels.services, String(input.lines.length), true)}
          ${fact(labels.firstTravel, input.firstTravel)}
        </div>
      </div>
      <div class="stub">
        <div>
          <span class="k">${escapeHtml(input.total.label)}</span>
          <span class="big">${num(input.total.amount)}</span>${
            input.charged
              ? `
          <span class="charged">${escapeHtml(input.charged.label)}: ${num(input.charged.amount)}</span>`
              : ''
          }
          ${labels.paid ? `<span class="paid">✓ ${escapeHtml(labels.paid)}</span>` : ''}
        </div>
        ${
          input.qr
            ? `<div class="qr"><div class="qr-code">${input.qr.svg}</div><div class="qr-caption">${escapeHtml(input.qr.caption)}<small><bdi>${SITE}</bdi></small></div></div>`
            : ''
        }
      </div>
    </section>

    <section class="card parties">
      ${party(labels.seller, input.seller)}
      ${party(labels.buyer, input.buyer)}
    </section>

    <section class="card">
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(labels.columnItem)}</th>
            <th class="c">${escapeHtml(labels.columnQuantity)}</th>
            <th class="e">${escapeHtml(labels.columnAmount)}</th>
          </tr>
        </thead>
        <tbody>
${rows}
        </tbody>
      </table>
      <div class="sum">
        ${sumRows}
        <div class="sum-total"><span>${escapeHtml(input.total.label)}</span><span>${num(input.total.amount)}</span></div>${
          input.charged
            ? `
        <div class="sum-charged"><span>${escapeHtml(input.charged.label)}</span><span>${num(input.charged.amount)}</span></div>`
            : ''
        }
      </div>
    </section>

    <footer class="foot">
      <span>${escapeHtml(labels.paidNote)}</span>
      <b><bdi>${SITE}</bdi></b>
    </footer>
  </div>`

  return `<!doctype html>
<html lang="${input.locale}" dir="${dir}">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(`${labels.title} ${input.invoiceNumber}`)}</title>
    <style>${input.assets?.fontCss ?? ''}
${invoiceStyles(input.locale)}</style>
  </head>
  <body dir="${dir}">
${body}
  </body>
</html>`
}
