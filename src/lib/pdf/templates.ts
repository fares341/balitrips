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
  assets?: { logoLight: string | null; fontCss: string } | null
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

/** The invoice is printed edge to edge: the caller renders it with zero page margins. */
export const INVOICE_PAGE_MARGINS = { top: 0, bottom: 0, left: 0, right: 0 } as const

function invoiceStyles(locale: Locale): string {
  const rtl = localeConfig[locale].dir === 'rtl'
  // Jakarta first in both stacks (as on the site): Latin words, prices and
  // ids use it; Arabic letters fall through to Almarai.
  const family = `'BT Jakarta','BT Almarai',${rtl ? ARABIC_STACK : LATIN_STACK}`
  return `
    /* Page 1 is printed edge to edge (the band); later pages of a long
       invoice get a normal margin so rows do not touch the paper edge. */
    @page { size: A4; margin: 12mm 0 10mm; }
    @page :first { margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body {
      font-family: ${family};
      font-size: ${rtl ? '10.5pt' : '10pt'};
      line-height: ${rtl ? '1.7' : '1.55'};
      color: ${BT.ink};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    bdi { unicode-bidi: isolate; }
    .num { font-family: 'BT Jakarta','BT Almarai',${LATIN_STACK}; font-variant-numeric: tabular-nums; }
    .inv { min-height: 297mm; display: flex; flex-direction: column; }

    /* Header band */
    .band {
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(circle at ${rtl ? '12%' : '88%'} -40%, rgba(113,255,133,0.10) 0, rgba(113,255,133,0) 50%),
        linear-gradient(160deg, ${BT.forest} 0%, ${BT.forestDeep} 55%, ${BT.forestInk} 100%);
      color: #fff;
      padding: 13mm 16mm 15mm;
    }
    .band-in { position: relative; display: flex; justify-content: space-between; align-items: center; gap: 10mm; }
    .logo { height: 17mm; width: auto; display: block; }
    .logo-text { font-size: 22pt; font-weight: 800; letter-spacing: 0.01em; color: #fff; }
    .logo-text b { color: ${BT.orange}; }
    .tagline { margin: 2.5mm 0 0; font-size: 8.5pt; color: rgba(255,251,248,0.72); letter-spacing: 0.04em; }
    .doc { text-align: end; }
    .doc-title { font-size: ${rtl ? '27pt' : '26pt'}; font-weight: 800; line-height: 1.1; margin: 0; letter-spacing: ${rtl ? '0' : '-0.01em'}; }
    .doc-no { margin: 1.5mm 0 2.5mm; font-size: 10.5pt; color: ${BT.orangeSoft}; font-weight: 600; }
    .doc-no-k { color: rgba(255,251,248,0.6); font-weight: 400; font-size: 8.5pt; margin-inline-end: 1.5mm; }
    .badge {
      display: inline-flex; align-items: center; gap: 1.6mm;
      padding: 1mm 3.6mm;
      border-radius: 10mm;
      background: rgba(113,255,133,0.14);
      border: 0.3mm solid rgba(113,255,133,0.55);
      color: ${BT.palm};
      font-size: 8.5pt; font-weight: 700;
    }
    .badge::before { content: ''; width: 1.8mm; height: 1.8mm; border-radius: 50%; background: ${BT.palm}; }
    /* The two slanted strokes from the logo, along the band's lower edge. */
    .stroke { position: absolute; display: block; background: ${BT.orange}; }
    .stroke.s1 { height: 2.2mm; bottom: 4.5mm; ${rtl ? 'left' : 'right'}: 0; width: 62%; clip-path: polygon(${rtl ? '0 0, 100% 45%, 100% 55%, 0 100%' : '0 45%, 100% 0, 100% 100%, 0 55%'}); }
    .stroke.s2 { height: 1.4mm; bottom: 1.6mm; ${rtl ? 'left' : 'right'}: 0; width: 34%; opacity: 0.55; clip-path: polygon(${rtl ? '0 0, 100% 45%, 100% 55%, 0 100%' : '0 45%, 100% 0, 100% 100%, 0 55%'}); }

    .sheet { flex: 1; padding: 9mm 16mm 6mm; }

    /* Key facts */
    .facts {
      display: flex;
      background: ${BT.ivory};
      border: 0.3mm solid ${BT.ivory3};
      border-radius: 3mm;
      margin: 0 0 7mm;
      break-inside: avoid;
    }
    .facts > div { flex: 1; padding: 3.6mm 5mm; min-width: 0; }
    .facts > div + div { border-inline-start: 0.3mm solid ${BT.ivory3}; }
    .facts .total-fact { background: ${BT.orangeSoft}; border-start-end-radius: 3mm; border-end-end-radius: 3mm; }
    .k { display: block; font-size: 7.8pt; color: ${BT.muted}; margin: 0 0 0.8mm; letter-spacing: ${rtl ? '0' : '0.04em'}; ${rtl ? '' : 'text-transform: uppercase;'} }
    .v { font-weight: 700; font-size: 10.5pt; color: ${BT.forestDeep}; }
    .total-fact .v { color: ${BT.forestInk}; font-size: 12pt; }

    /* Parties */
    .parties { display: flex; gap: 5mm; margin: 0 0 8mm; break-inside: avoid; }
    .party { flex: 1; min-width: 0; padding: 0 0 0; }
    .party h2 {
      display: flex; align-items: center; gap: 2mm;
      margin: 0 0 2.2mm;
      font-size: 8pt; font-weight: 700; color: ${BT.orangeDeep};
      letter-spacing: ${rtl ? '0' : '0.08em'}; ${rtl ? '' : 'text-transform: uppercase;'}
    }
    .party h2::after { content: ''; flex: 1; height: 0.3mm; background: ${BT.ivory3}; }
    .party div { font-size: 9.5pt; color: ${BT.text}; }
    .party .pn { font-weight: 700; font-size: 11pt; color: ${BT.ink}; margin: 0 0 0.6mm; }

    /* Lines */
    table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 0 0 6mm; }
    th {
      background: ${BT.forestDeep}; color: #fff;
      font-size: 8pt; font-weight: 700;
      letter-spacing: ${rtl ? '0' : '0.06em'}; ${rtl ? '' : 'text-transform: uppercase;'}
      padding: 2.8mm 4mm; text-align: start; border: none;
    }
    th:first-child { border-start-start-radius: 2.5mm; border-end-start-radius: 2.5mm; }
    th:last-child { border-start-end-radius: 2.5mm; border-end-end-radius: 2.5mm; }
    td { padding: 3.6mm 4mm; border-bottom: 0.3mm solid ${BT.ivory3}; vertical-align: top; text-align: start; }
    tbody tr:nth-child(even) td { background: ${BT.ivory}; }
    tr { break-inside: avoid; }
    .item { font-weight: 700; color: ${BT.ink}; }
    .detail { display: block; margin: 0.8mm 0 0; font-size: 8.5pt; color: ${BT.muted}; font-weight: 400; }
    .c { text-align: center; width: 18mm; }
    .e { text-align: end; white-space: nowrap; width: 38mm; }

    /* Totals */
    .sum-wrap { display: flex; justify-content: flex-end; margin: 0 0 8mm; break-inside: avoid; }
    .sum { width: 86mm; }
    .sum-row { display: flex; justify-content: space-between; gap: 4mm; padding: 2.2mm 4mm; font-size: 9.5pt; color: ${BT.text}; border-bottom: 0.3mm solid ${BT.ivory3}; }
    .sum-total {
      position: relative; overflow: hidden;
      display: flex; justify-content: space-between; align-items: center; gap: 4mm;
      margin: 2.5mm 0 0; padding: 4mm 5mm;
      background: ${BT.forestDeep}; color: #fff; border-radius: 3mm;
      font-weight: 700;
    }
    .sum-total::after { content: ''; position: absolute; inset-inline-start: 0; top: 0; bottom: 0; width: 1.6mm; background: ${BT.orange}; }
    .sum-total .lbl { font-size: 10.5pt; }
    .sum-total .amt { font-size: 15pt; }
    .sum-charged { padding: 2mm 4mm 0; font-size: 8.5pt; color: ${BT.muted}; display: flex; justify-content: space-between; gap: 4mm; }

    .thanks {
      display: flex; align-items: center; gap: 4mm;
      padding: 4.5mm 5mm; border-radius: 3mm;
      background: ${BT.ivory2};
      font-size: 9.5pt; color: ${BT.text};
      break-inside: avoid;
    }
    .thanks .tick {
      flex: 0 0 7mm; width: 7mm; height: 7mm; border-radius: 50%;
      background: ${BT.forest}; color: #fff; font-size: 9pt; font-weight: 700;
      display: flex; align-items: center; justify-content: center;
    }

    /* Footer strip */
    .foot { position: relative; overflow: hidden; background: ${BT.forestInk}; color: rgba(255,251,248,0.8); padding: 5mm 16mm; font-size: 8.5pt; }
    .foot-in { display: flex; justify-content: space-between; align-items: center; gap: 6mm; }
    .foot b { color: #fff; }
    .foot .site { color: ${BT.orange}; font-weight: 700; }
    .foot::before { content: ''; position: absolute; top: 0; inset-inline-start: 0; width: 100%; height: 1mm; background: linear-gradient(${rtl ? '270deg' : '90deg'}, ${BT.orange}, rgba(255,144,0,0) 70%); }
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

/**
 * «−» + an amount. In an Arabic page `formatMoney` gives an RTL run inside its
 * own isolate (LRI RLM «155.00» NBSP «ر.س.» RLM PDI); a sign in front of that
 * isolate, or inside it before the digits, is a neutral and lands on the far
 * side («ر.س. 155.00−» / currency flipped). So the sign and the digits get
 * their own LTR isolate and the currency keeps its place, like every other
 * amount on the page. Latin formats («SAR 155.00») just take the sign in front.
 */
export function signedMoney(sign: string, formatted: string): string {
  const match = /^(\u2066?\u200f)([^\u00a0]+)([\s\S]*)$/.exec(formatted)
  return match === null
    ? `${sign}${formatted}`
    : `${match[1]}\u2066${sign}${match[2]}\u2069${match[3]}`
}

const SITE = 'balitrips.co'

export function invoicePdfHtml(input: InvoicePdfInput): string {
  const { labels } = input
  const { dir } = localeConfig[input.locale]
  const logo = input.assets?.logoLight ?? null

  const party = (title: string, lines: readonly string[]) =>
    lines.length === 0
      ? ''
      : `<div class="party">
          <h2>${escapeHtml(title)}</h2>
          ${lines
            .map((line, index) => `<div${index === 0 ? ' class="pn"' : ''}>${iso(line)}</div>`)
            .join('\n          ')}
        </div>`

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
  const sumRows = [
    showSubtotal ? { label: input.subtotal.label, amount: input.subtotal.amount } : null,
    ...input.adjustments,
  ]
    .filter((row): row is { label: string; amount: string } => row !== null)
    .map(
      (row) =>
        `<div class="sum-row"><span>${escapeHtml(row.label)}</span><span>${num(row.amount)}</span></div>`,
    )
    .join('\n          ')

  const sellerName = input.seller[0] ?? labels.brand
  const contact = input.seller.slice(1).filter((line) => /@|\+?\d[\d\s-]{6,}/.test(line))

  const body = `<div class="inv">
    <header class="band">
      <div class="band-in">
        <div>
          ${
            logo === null
              ? `<div class="logo-text">Bali <b>Trips</b></div>`
              : `<img class="logo" src="${logo}" alt="${escapeHtml(labels.brand)}">`
          }
          <p class="tagline"><bdi>${SITE}</bdi></p>
        </div>
        <div class="doc">
          <h1 class="doc-title">${escapeHtml(labels.title)}</h1>
          <div class="doc-no"><span class="doc-no-k">${escapeHtml(labels.invoiceNumber)}</span> ${num(input.invoiceNumber)}</div>
          ${labels.paid ? `<span class="badge">${escapeHtml(labels.paid)}</span>` : ''}
        </div>
      </div>
      <i class="stroke s1"></i><i class="stroke s2"></i>
    </header>

    <main class="sheet">
      <section class="facts">
        <div><span class="k">${escapeHtml(labels.orderNumber)}</span><span class="v">${num(input.orderNumber)}</span></div>
        <div><span class="k">${escapeHtml(labels.issued)}</span><span class="v">${num(input.issuedValue)}</span></div>
        <div class="total-fact"><span class="k">${escapeHtml(input.total.label)}</span><span class="v">${num(input.total.amount)}</span></div>
      </section>

      <section class="parties">
        ${party(labels.seller, input.seller)}
        ${party(labels.buyer, input.buyer)}
      </section>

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

      <div class="sum-wrap">
        <div class="sum">
          ${sumRows}
          <div class="sum-total"><span class="lbl">${escapeHtml(input.total.label)}</span><span class="amt">${num(input.total.amount)}</span></div>${
            input.charged
              ? `
          <div class="sum-charged"><span>${escapeHtml(input.charged.label)}</span><span>${num(input.charged.amount)}</span></div>`
              : ''
          }
        </div>
      </div>

      <div class="thanks"><span class="tick">✓</span><span>${escapeHtml(labels.paidNote)}</span></div>
    </main>

    <footer class="foot">
      <div class="foot-in">
        <span><b>${escapeHtml(sellerName)}</b>${contact.map((line) => ` · ${num(line)}`).join('')}</span>
        <span class="site"><bdi>${SITE}</bdi></span>
      </div>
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
