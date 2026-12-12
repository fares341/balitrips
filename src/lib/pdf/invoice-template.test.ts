import { describe, expect, it } from 'vitest'

import { formatMoney } from '@/lib/money'

import { brandAssets } from './brand-assets'
import { invoicePdfHtml, signedMoney } from './templates'

const input = (locale: 'ar' | 'en', assets: { logoLight: string | null; fontCss: string } | null) =>
  invoicePdfHtml({
    locale,
    assets,
    invoiceNumber: 'BT-INV-2026-00042',
    orderNumber: 'BT-1042',
    issuedValue: '12/12/2026',
    seller: ['Bali Trips', 'hello@example.com'],
    buyer: ['Ahmed', '+966 50 123 4567', 'Saudi Arabia'],
    lines: [{ name: 'Ubud tour', detail: null, quantity: '1', amount: 'SAR 1,250.00' }],
    subtotal: { label: 'Subtotal', amount: 'SAR 1,250.00' },
    adjustments: [],
    total: { label: 'Total', amount: 'SAR 1,250.00' },
    labels: {
      brand: 'Bali Trips',
      title: 'Invoice',
      invoiceNumber: 'Invoice no.',
      orderNumber: 'Order',
      issued: 'Date',
      seller: 'From',
      buyer: 'Billed to',
      columnItem: 'Item',
      columnQuantity: 'Qty',
      columnAmount: 'Amount',
      paidNote: 'Paid in full.',
      paid: 'Paid',
    },
  })

describe('signedMoney', () => {
  it('keeps the sign with the digits and the currency in place in Arabic', () => {
    const value = signedMoney('−', formatMoney(15500, 'SAR', 'ar'))
    // The sign and the digits sit in their own LTR isolate, right after the
    // opening marks, and «ر.س.» still follows the number.
    expect(value).toMatch(/^⁦?‏⁦−155\.00⁩ ر\.س\./)
  })

  it('puts the sign in front of a Latin amount', () => {
    const formatted = formatMoney(15500, 'SAR', 'en')
    const value = signedMoney('−', formatted)
    expect(value.replace(/[⁦-⁩‎‏]/g, '')).toBe(`−${formatted.replace(/[⁦-⁩‎‏]/g, '')}`)
  })
})

describe('invoicePdfHtml', () => {
  it('uses the logo when given and falls back to the text wordmark', () => {
    expect(input('en', { logoLight: 'data:image/png;base64,AAAA', fontCss: '' })).toContain(
      '<img class="logo" src="data:image/png;base64,AAAA"',
    )
    const plain = input('en', null)
    expect(plain).not.toContain('<img')
    expect(plain).toContain('class="logo-text"')
  })

  it('sets the Arabic document right-to-left and isolates phone numbers', () => {
    const html = input('ar', null)
    expect(html).toContain('<html lang="ar" dir="rtl">')
    expect(html).toContain('<bdi>+966 50 123 4567</bdi>')
  })

  it('embeds the logo and the brand faces from the project folder', () => {
    const assets = brandAssets()
    expect(assets.logoLight).toMatch(/^data:image\/png;base64,/)
    expect(assets.fontCss).toContain("font-family: 'BT Almarai'")
    expect(assets.fontCss).toContain("font-family: 'BT Jakarta'")
  })
})
