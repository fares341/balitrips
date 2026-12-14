import { describe, expect, it } from 'vitest'

import { isPublicKey, paymobClientSecret, sameRegion, unifiedCheckoutUrl } from './paymob-pixel'

const PK = 'sau_pk_live_AbCdEf1234567890'
const CS = 'sau_csk_live_ZyXw9876543210ab'

describe('Paymob Pixel helpers', () => {
  it('reads the client secret from a Unified Checkout URL', () => {
    const url = unifiedCheckoutUrl('https://ksa.paymob.com/', PK, CS)
    expect(url).toBe(`https://ksa.paymob.com/unifiedcheckout/?publicKey=${PK}&clientSecret=${CS}`)
    expect(paymobClientSecret(url)).toBe(CS)
  })
  it('ignores every other URL', () => {
    expect(paymobClientSecret('https://checkout.stripe.com/c/pay/x')).toBeNull()
    expect(
      paymobClientSecret(`https://evil.example/unifiedcheckout/?clientSecret=${CS}`),
    ).toBeNull()
    expect(paymobClientSecret(`https://ksa.paymob.com/other?clientSecret=${CS}`)).toBeNull()
    expect(
      paymobClientSecret('https://ksa.paymob.com/unifiedcheckout/?clientSecret=<x>'),
    ).toBeNull()
    expect(paymobClientSecret('not a url')).toBeNull()
  })
  it('checks keys and regions', () => {
    expect(isPublicKey(PK)).toBe(true)
    expect(isPublicKey(CS)).toBe(false)
    expect(sameRegion(PK, CS)).toBe(true)
    expect(sameRegion('egy_pk_live_AbCdEf1234567890', CS)).toBe(false)
  })
})
