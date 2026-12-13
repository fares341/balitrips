import { describe, expect, it } from 'vitest'

import { zatcaAmount, zatcaQrPayload } from './zatca-qr'

function decode(b64: string): Record<number, string> {
  const bytes = Buffer.from(b64, 'base64')
  const out: Record<number, string> = {}
  let i = 0
  while (i < bytes.length) {
    const tag = bytes[i]!
    const len = bytes[i + 1]!
    out[tag] = bytes.subarray(i + 2, i + 2 + len).toString('utf8')
    i += 2 + len
  }
  return out
}

describe('ZATCA QR', () => {
  it('encodes the five TLV fields in order', () => {
    const payload = zatcaQrPayload({
      sellerName: 'شركة العطلات العالمية للمقاولات العامة',
      vatNumber: '311317636600003',
      timestamp: new Date('2026-12-14T00:48:00.123Z'),
      totalWithVat: '25.00',
      vatTotal: '3.26',
    })
    expect(decode(payload)).toEqual({
      1: 'شركة العطلات العالمية للمقاولات العامة',
      2: '311317636600003',
      3: '2026-12-14T00:48:00Z',
      4: '25.00',
      5: '3.26',
    })
  })
  it('formats minor units with two decimals', () => {
    expect(zatcaAmount(2500)).toBe('25.00')
    expect(zatcaAmount(326)).toBe('3.26')
    expect(zatcaAmount(5)).toBe('0.05')
  })
})
