/**
 * Isnad (owner, Dec 2026): how a paid booking reaches the supplier that runs
 * it, and how the answer comes back. Pure — the tests and Studio import it.
 *
 *   link   WhatsApp + e-mail with a private page to accept or decline
 *          (works with any company, driver or photographer: no system needed)
 *   sheet  a row in the supplier's Google Sheet; its Status column is read
 *          back every few minutes
 *   api    the supplier's own booking system, through its connection in
 *          Studio → Integrations (`rest` adapter, docs/supplier-dispatch.md)
 *
 * A supplier may use several at once; the first answer from any of them wins.
 * No channel = staff book with the supplier by hand, as before.
 *
 * Who gets a line is decided earlier, by the supplier offers: an offer for a
 * whole activity, or for one package of it (`activity_supplier_offers.tier_id`)
 * — so two packages of one activity can go to two different companies.
 */

export const DISPATCH_CHANNELS = ['link', 'sheet', 'api'] as const
export type DispatchChannel = (typeof DISPATCH_CHANNELS)[number]

export function isDispatchChannel(value: unknown): value is DispatchChannel {
  return typeof value === 'string' && (DISPATCH_CHANNELS as readonly string[]).includes(value)
}

/** The channels of a stored value, in a stable order, without repeats. */
export function parseChannels(raw: unknown): DispatchChannel[] {
  if (!Array.isArray(raw)) return []
  return DISPATCH_CHANNELS.filter((channel) => raw.includes(channel))
}

/** What a supplier said, and the line's last word from it. */
export const SUPPLIER_ANSWERS = ['accepted', 'declined', 'timeout', 'done'] as const
export type SupplierAnswer = (typeof SUPPLIER_ANSWERS)[number]

/** Where an answer came from. */
export const ANSWER_SOURCES = ['link', 'sheet', 'api', 'staff'] as const
export type AnswerSource = (typeof ANSWER_SOURCES)[number]

export const PARTNER_LANGUAGES = ['en', 'id'] as const
export type PartnerLanguage = (typeof PARTNER_LANGUAGES)[number]

export function partnerLanguage(raw: unknown): PartnerLanguage {
  return raw === 'id' ? 'id' : 'en'
}

export const REVEAL_CUSTOMER = ['after_accept', 'always'] as const
export type RevealCustomer = (typeof REVEAL_CUSTOMER)[number]

export function revealCustomer(raw: unknown): RevealCustomer {
  return raw === 'always' ? 'always' : 'after_accept'
}

/** Hours a supplier may be given to answer. */
export const RESPONSE_HOURS_MIN = 1
export const RESPONSE_HOURS_MAX = 72

export function clampResponseHours(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(n)) return 4
  return Math.min(RESPONSE_HOURS_MAX, Math.max(RESPONSE_HOURS_MIN, Math.round(n)))
}

/**
 * The spreadsheet id from what staff paste: the whole address
 * (`https://docs.google.com/spreadsheets/d/<id>/edit#gid=0`) or the id alone.
 */
export function sheetIdFrom(input: string | null | undefined): string | null {
  const text = (input ?? '').trim()
  if (text === '') return null
  const fromUrl = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(text)
  if (fromUrl) return fromUrl[1] ?? null
  return /^[A-Za-z0-9_-]{20,128}$/.test(text) ? text : null
}

/** A tab name that is safe inside an A1 range (`'Bookings'!A:L`). */
export function sheetTabName(input: string | null | undefined): string {
  const text = (input ?? '')
    .replace(/['!\\]/g, '')
    .trim()
    .slice(0, 100)
  return text === '' ? 'Bookings' : text
}

/** `HH:mm`, or null. */
export function cleanTime(raw: unknown): string | null {
  const text = typeof raw === 'string' ? raw.trim() : ''
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(text)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}
