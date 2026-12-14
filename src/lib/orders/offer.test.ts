import { describe, expect, it } from 'vitest'

import { offerCodeFrom, offerToken, offerTokenOrder } from './offer'

const KEY = 'test-secret-0123456789abcdef'
const ORDER = '3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b'

describe('unpaid order offer', () => {
  it('signs the resume link and reads the order back', () => {
    const token = offerToken(ORDER, KEY)
    expect(token).toMatch(/^[0-9a-f]{32}\.[\w-]{22}$/)
    expect(offerTokenOrder(token, KEY)).toBe(ORDER)
  })
  it('refuses a forged or edited link', () => {
    const token = offerToken(ORDER, KEY)
    expect(offerTokenOrder(token, 'another-secret-0123456789')).toBeNull()
    expect(offerTokenOrder(`${'0'.repeat(32)}.${token.split('.')[1]}`, KEY)).toBeNull()
    expect(offerTokenOrder('nonsense', KEY)).toBeNull()
  })
  it('makes readable codes the coupon rules accept', () => {
    const code = offerCodeFrom(new Uint8Array([0, 1, 2, 3, 4, 31]))
    expect(code).toBe('BTABCDE9')
    expect(code).toMatch(/^[A-Za-z0-9_-]{3,40}$/)
  })
})
