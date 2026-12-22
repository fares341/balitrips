import { describe, expect, it } from 'vitest'

import { formatMoneyText } from './money-format'

import { DEFAULT_FX } from './fx'
import {
  catalogPartsTotal,
  convertMinor,
  currencyForCountry,
  formatCatalog,
  formatExact,
  formatInCurrency,
} from './shared'

describe('display currency', () => {
  it('maps countries to currencies', () => {
    expect(currencyForCountry('SA')).toBe('SAR')
    expect(currencyForCountry('EG')).toBe('EGP')
    expect(currencyForCountry('de')).toBe('EUR')
    expect(currencyForCountry('US')).toBe('USD')
    expect(currencyForCountry('ID')).toBe('IDR')
    expect(currencyForCountry('AE')).toBe('AED')
    // Unknown or unmapped visitors see the charge currency.
    expect(currencyForCountry('ZZ')).toBe('SAR')
    expect(currencyForCountry(null)).toBe('SAR')
    expect(currencyForCountry('')).toBe('SAR')
  })

  it('falls back to SAR when the mapped currency is not offered', () => {
    expect(currencyForCountry('EG', ['SAR', 'USD'])).toBe('SAR')
    expect(currencyForCountry('JP')).toBe('SAR') // JPY is not in the shipped list
  })

  it('converts SAR halalas with the Studio table', () => {
    expect(convertMinor(10_000, 'SAR', 'EGP', { EGP: 12.93 })).toBeCloseTo(1293)
    expect(convertMinor(37_500, 'SAR', 'USD', { USD: 1 / 3.75 })).toBeCloseTo(100)
    expect(convertMinor(10_000, 'SAR', 'SAR', {})).toBe(100)
    expect(convertMinor(100, 'SAR', 'XYZ', {})).toBeNull()
  })

  it('keeps SAR exact and shows other currencies as whole catalog figures, no «≈»', () => {
    // Saudi riyals: the riyal sign (U+20C1) on the left, in every language.
    expect(formatInCurrency(22_100, 'SAR', 'SAR', 'ar')).toBe('\u2066\u20c1\u00a0221\u2069')
    expect(formatInCurrency(18_750, 'SAR', 'SAR', 'en')).toMatch(/187\.50/)
    expect(formatInCurrency(22_100, 'SAR', 'EGP', 'en', DEFAULT_FX.rates)).not.toContain('≈')
  })

  it('catalog figures are whole and rounded up, never down', () => {
    expect(formatMoneyText(26.67, 'USD', 'en', true)).toBe('$27')
    expect(formatMoneyText(86.01, 'USD', 'en', true)).toBe('$87')
    expect(formatMoneyText(50.0000000001, 'USD', 'en', true)).toBe('$50')
    expect(formatMoneyText(187.5, 'SAR', 'en', true)).toBe('\u2066\u20c1\u00a0188\u2069')
    expect(formatMoneyText(435_001, 'IDR', 'id', true)).toMatch(/^Rp\s436\.000$/)
    expect(formatCatalog(18_750, 'SAR', 'SAR', 'ar')).toBe('\u2066\u20c1\u00a0188\u2069')
    expect(formatCatalog(18_750, 'SAR', 'USD', 'en', { USD: 1 / 3.75 })).toBe('$50')
  })

  it('a total of parts rounds each unit up first (3 × $27 = $81)', () => {
    const rates = { USD: 1 / 3.75 }
    expect(catalogPartsTotal([[10_000, 3]], 'SAR', 'USD', rates)).toBe(81)
    expect(
      catalogPartsTotal(
        [
          [32_500, 1],
          [18_750, 1],
        ],
        'SAR',
        'USD',
        rates,
      ),
    ).toBe(137)
    expect(catalogPartsTotal([[18_800, 1]], 'SAR', 'SAR', rates)).toBe(188)
  })

  it('Arabic: a Latin-symbol amount is one left-to-right run', () => {
    const LRI = '\u2066'
    const PDI = '\u2069'
    expect(formatMoneyText(26.67, 'USD', 'ar', true)).toBe(`${LRI}$27${PDI}`)
    expect(formatMoneyText(24.53, 'EUR', 'ar', true)).toBe(`${LRI}€25${PDI}`)
    expect(formatMoneyText(435_400, 'IDR', 'ar', true).replace(/\u00a0/g, ' ')).toBe(
      `${LRI}Rp 436,000${PDI}`,
    )
    expect(formatMoneyText(49, 'USD', 'ar')).toBe(`${LRI}$49${PDI}`)
  })

  it('Arabic: an Arabic-symbol amount keeps the Arabic form, without the closing dot in catalog', () => {
    const aed = formatMoneyText(98, 'AED', 'ar', true)
    expect(aed.startsWith('\u200f')).toBe(true)
    expect(aed.replace(/\u00a0/g, ' ')).toContain('98 د.إ')
    expect(aed.replace(/\u00a0/g, ' ')).not.toContain('د.إ.')
    expect(formatMoneyText(1293, 'EGP', 'ar', true)).toContain('ج.م')
    // SAR: the riyal sign, left of the number, one left-to-right run.
    expect(formatMoneyText(150, 'SAR', 'ar')).toBe('\u2066\u20c1\u00a0150\u2069')
    expect(formatMoneyText(246.9, 'SAR', 'ar')).toBe('\u2066\u20c1\u00a0246.90\u2069')
  })

  it('English and Indonesian need no isolates; other dollars are not shown as «$»', () => {
    expect(formatMoneyText(26.67, 'USD', 'en')).toBe('$26.67')
    expect(formatMoneyText(150, 'SAR', 'en')).toBe('\u2066\u20c1\u00a0150\u2069')
    expect(formatMoneyText(40, 'AUD', 'en')).toBe('A$40')
    expect(formatMoneyText(40, 'AUD', 'ar')).toBe('\u2066A$40\u2069')
    expect(formatMoneyText(435_400, 'IDR', 'id')).toMatch(/^Rp\s435\.000$/)
  })
})

describe('formatExact (QA BT-15)', () => {
  it('keeps the halalas a tax line has, as the checkout does', () => {
    expect(formatExact(2935, 'SAR', 'SAR', 'en')).toMatch(/29\.35/)
    expect(formatCatalog(2935, 'SAR', 'SAR', 'en')).toMatch(/30/)
  })
})
