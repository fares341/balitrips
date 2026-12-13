/**
 * ZATCA (Saudi e-invoicing) QR payload for a simplified tax invoice — pure.
 *
 * The phase-1 format: five TLV fields (tag byte, length byte, UTF-8 value),
 * base64-encoded. Scanning it with the authority's «VAT» app shows the seller,
 * the VAT number, the time, the total with VAT and the VAT amount.
 *
 *   1 seller name · 2 VAT registration number · 3 timestamp (ISO 8601)
 *   4 invoice total including VAT · 5 VAT total
 *
 * Amounts are decimal strings in the invoice currency ("115.00").
 */

export interface ZatcaQrInput {
  sellerName: string
  vatNumber: string
  timestamp: Date
  totalWithVat: string
  vatTotal: string
}

function tlv(tag: number, value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value)
  if (bytes.length > 255) throw new Error(`ZATCA field ${tag} is longer than 255 bytes`)
  const out = new Uint8Array(bytes.length + 2)
  out[0] = tag
  out[1] = bytes.length
  out.set(bytes, 2)
  return out
}

export function zatcaQrPayload(input: ZatcaQrInput): string {
  const parts = [
    tlv(1, input.sellerName),
    tlv(2, input.vatNumber),
    tlv(3, input.timestamp.toISOString().replace(/\.\d{3}Z$/, 'Z')),
    tlv(4, input.totalWithVat),
    tlv(5, input.vatTotal),
  ]
  const total = parts.reduce((n, p) => n + p.length, 0)
  const all = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return Buffer.from(all).toString('base64')
}

/** Minor units → "115.00" (two decimals; SAR has two). */
export function zatcaAmount(minor: number, decimals = 2): string {
  const sign = minor < 0 ? '-' : ''
  const abs = Math.abs(Math.trunc(minor))
  const factor = 10 ** decimals
  const whole = Math.floor(abs / factor)
  const frac = String(abs % factor).padStart(decimals, '0')
  return decimals === 0 ? `${sign}${whole}` : `${sign}${whole}.${frac}`
}
