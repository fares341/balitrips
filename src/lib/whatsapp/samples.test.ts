import { describe, expect, it } from 'vitest'

import { locales } from '@/i18n/config'

import { AUTOMATION_KEYS, AUTOMATIONS, templateButtonValues, templateValues } from './automations'
import { sampleInvoice, sampleVars } from './samples'

describe('Studio message samples', () => {
  it('fills every variable of every message in every language', () => {
    for (const locale of locales) {
      for (const key of AUTOMATION_KEYS) {
        const vars = sampleVars(key, locale)
        for (const name of AUTOMATIONS[key].vars) expect(vars[name], `${key}.${name}`).toBeTruthy()
        expect(templateValues(key, vars)).not.toContain('-')
      }
    }
  })

  it('gives the code template its copy-code button', () => {
    expect(templateButtonValues('phone_otp', sampleVars('phone_otp', 'ar'))).toEqual(['482913'])
  })

  it('has a sample invoice PDF per language', async () => {
    for (const locale of locales) {
      const pdf = await sampleInvoice(locale)
      expect(pdf?.bytes.byteLength).toBeGreaterThan(10_000)
      expect(new TextDecoder().decode(pdf?.bytes.slice(0, 5))).toBe('%PDF-')
    }
  })
})
