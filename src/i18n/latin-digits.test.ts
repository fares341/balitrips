import { describe, expect, it } from 'vitest'

import { latinPluralDigits, withLatinMapDigits } from './latin-digits'

describe('latin digits in the map counts', () => {
  it('names the number of a plural instead of #', () => {
    expect(latinPluralDigits('{n, plural, one {مكان} other {# مكان}}')).toBe(
      '{n, plural, one {مكان} other {{n, number, latn} مكان}}',
    )
  })
  it('leaves other messages alone', () => {
    expect(latinPluralDigits('رقم #')).toBe('رقم #')
    expect(withLatinMapDigits({ c_x: '{n, plural, other {#}}' })).toEqual({
      c_x: '{n, plural, other {#}}',
    })
  })
})
