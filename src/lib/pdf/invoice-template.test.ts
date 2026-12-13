import { describe, expect, it } from 'vitest'

import { formatMoney, formatMoneyPlain } from '@/lib/money'

import { brandAssets } from './brand-assets'
import { invoiceMoney, RIYAL_SIGN, signedMoney } from './invoice-money'
import { invoicePdfHtml } from './templates'

const input = (locale: 'ar' | 'en', assets: { logo: string | null; fontCss: string } | null) =>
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

describe('invoiceMoney', () => {
  it('writes riyals with the riyal sign on the left and no decimals', () => {
    expect(invoiceMoney(139500, 'SAR', 'ar')).toBe(`\u2066${RIYAL_SIGN}\u00a01,395\u2069`)
    expect(invoiceMoney(139500, 'SAR', 'en')).toBe(`\u2066${RIYAL_SIGN}\u00a01,395\u2069`)
  })

  it('keeps real fractions', () => {
    expect(invoiceMoney(139550, 'SAR', 'en')).toContain('1,395.50')
    expect(invoiceMoney(37170, 'USD', 'en')).toBe('$371.70')
  })

  it('drops the decimals of a whole amount in other currencies', () => {
    expect(invoiceMoney(37100, 'USD', 'en')).toBe('$371')
  })
})

describe('signedMoney', () => {
  it('keeps the sign beside a riyal amount', () => {
    expect(signedMoney('−', invoiceMoney(15500, 'SAR', 'ar'))).toBe(
      `\u2066−${RIYAL_SIGN}\u00a0155\u2069`,
    )
  })

  it('keeps the sign with the digits and the currency in place in Arabic', () => {
    // The text form (e-mail, WhatsApp): the sign and the digits sit in their
    // own LTR isolate, right after the opening marks; «ر.س.» follows.
    expect(signedMoney('−', formatMoneyPlain(15500, 'SAR', 'ar'))).toMatch(
      /^\u2066?\u200f\u2066−155\u2069\sر\.س\./,
    )
    // The riyal-sign form (pages, invoice): the sign joins the isolate.
    expect(signedMoney('−', formatMoney(15550, 'SAR', 'ar'))).toBe(
      '\u2066−\u20c1\u00a0155.50\u2069',
    )
  })

  it('puts the sign in front of a Latin amount', () => {
    const formatted = formatMoney(15500, 'SAR', 'en')
    const value = signedMoney('−', formatted)
    expect(value.replace(/[⁦-⁩‎‏]/g, '')).toBe(`−${formatted.replace(/[⁦-⁩‎‏]/g, '')}`)
  })
})

describe('invoicePdfHtml', () => {
  it('uses the logo when given and falls back to the text wordmark', () => {
    expect(input('en', { logo: 'data:image/png;base64,AAAA', fontCss: '' })).toContain(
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
    expect(assets.logo).toMatch(/^data:image\/png;base64,/)
    expect(assets.fontCss).toContain("font-family: 'BT Almarai'")
    expect(assets.fontCss).toContain("font-family: 'BT Jakarta'")
  })
})
