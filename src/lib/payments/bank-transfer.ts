/**
 * «تحويل بنكي فقط» (owner, 18 Dec 2026). Studio → Configuration switches the
 * card gateway off; checkout then places the order, shows the account and
 * takes a photo of the transfer receipt, and staff mark it paid
 * (Studio → Orders → «تم الدفع») once the money is in.
 *
 * The order's payment row is `provider: 'manual'`, `method: 'bank_transfer'`:
 * `requires_action` until the receipt arrives (the order is held for the
 * Studio's «hold hours»), then `processing` (held until staff decide).
 */

export const BANK_PROVIDER = 'manual'
export const BANK_METHOD = 'bank_transfer'

/** The setting's shape, without importing the Studio module here. */
export interface BankTransferConfig {
  enabled: boolean
  bankName: string
  accountName: string
  iban: string
  holdHours: number
}

/** On, and complete enough to show a customer where to send the money. */
export function bankTransferActive(config: BankTransferConfig | null | undefined): boolean {
  return !!config && config.enabled && config.iban !== '' && config.accountName !== ''
}

/**
 * The IBAN as stored: letters and digits only, upper case. Pasted from
 * WhatsApp it carries invisible direction marks (U+200F), spaces or dashes.
 */
export function normalizeIban(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}

/** «SA48 8000 0206 …» — the IBAN in groups of four, as banks print it. */
export function groupIban(iban: string): string {
  return iban.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ')
}

/** The payment-row key of an order's transfer (unique, never a provider id). */
export function bankPaymentId(orderNumber: string): string {
  return `bank:${orderNumber}`
}

/** Receipt photos and PDFs a customer may upload, 8 MB each. */
export const RECEIPT_TYPES: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
}
export const MAX_RECEIPT_BYTES = 8 * 1024 * 1024

export interface TransferReceipt {
  key: string
  filename: string
  bytes: number
  contentType: string
  uploadedAt: string
}
