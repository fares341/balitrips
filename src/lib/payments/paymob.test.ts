import { createHmac } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { PaymobPaymentProvider, paymobConfigFromEnv, paymobHmac } from './paymob'

const HMAC = 'hmac-secret'
const CONFIG = {
  baseUrl: 'https://ksa.paymob.com',
  secretKey: 'sk_test_x',
  publicKey: 'pk_test_y',
  hmacSecret: HMAC,
  apiKey: 'api-key',
  integrationIds: [38257, 38256],
  notificationUrl: 'https://balitrips.co/api/payments/webhook',
}

const tx = (over: Record<string, unknown> = {}) => ({
  id: 555,
  pending: false,
  success: true,
  amount_cents: 139500,
  currency: 'SAR',
  created_at: '2026-12-13T21:00:00.000000',
  error_occured: false,
  has_parent_transaction: false,
  integration_id: 38257,
  is_3d_secure: true,
  is_auth: false,
  is_capture: false,
  is_refunded: false,
  is_standalone_payment: true,
  is_voided: false,
  owner: 33550,
  order: { id: 987654 },
  source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
  ...over,
})

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function signedCallback(obj: Record<string, unknown>, type = 'TRANSACTION') {
  const body = JSON.stringify({ type, obj })
  return { body, headers: { 'x-request-query': `hmac=${paymobHmac(obj, HMAC)}` } }
}

describe('Paymob HMAC', () => {
  it('signs the 20 documented fields in order, booleans as true/false', () => {
    const obj = tx()
    const expected = createHmac('sha512', HMAC)
      .update(
        '139500' +
          '2026-12-13T21:00:00.000000' +
          'SAR' +
          'false' +
          'false' +
          '555' +
          '38257' +
          'true' +
          'false' +
          'false' +
          'false' +
          'true' +
          'false' +
          '987654' +
          '33550' +
          'false' +
          '2346' +
          'MasterCard' +
          'card' +
          'true',
      )
      .digest('hex')
    expect(paymobHmac(obj, HMAC)).toBe(expected)
  })
})

describe('PaymobPaymentProvider', () => {
  it('creates an intention and sends the customer to Unified Checkout', async () => {
    const fetcher = vi.fn(async () =>
      jsonResponse({ id: 'pi_1', client_secret: 'sau_csk_abc', intention_order_id: 987654 }, 201),
    )
    const provider = new PaymobPaymentProvider(CONFIG, fetcher as unknown as typeof fetch)
    const intent = await provider.createIntent({
      orderId: 'o1',
      orderNumber: 'BT-1042',
      amountMinor: 139500,
      currency: 'sar',
      idempotencyKey: 'order:o1',
      customer: { email: 'a@b.co', name: 'Ziad Khaled', phone: '+201006696027', locale: 'ar' },
      returnUrl: 'https://balitrips.co/ar/checkout/return?k=1',
      captureMethod: 'manual',
    })

    expect(intent.providerPaymentId).toBe('987654')
    expect(intent.status).toBe('requires_action')
    expect(intent.nextAction).toEqual({
      type: 'redirect',
      url: 'https://ksa.paymob.com/unifiedcheckout/?publicKey=pk_test_y&clientSecret=sau_csk_abc',
    })
    expect(JSON.stringify(intent.raw)).not.toContain('sau_csk_abc')

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://ksa.paymob.com/v1/intention/')
    expect((init.headers as Record<string, string>).authorization).toBe('Token sk_test_x')
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({
      amount: 139500,
      currency: 'SAR',
      payment_methods: [38257, 38256],
      special_reference: 'order:o1',
      notification_url: 'https://balitrips.co/api/payments/webhook',
      redirection_url: 'https://balitrips.co/ar/checkout/return?k=1',
      billing_data: { first_name: 'Ziad', last_name: 'Khaled', phone_number: '+201006696027' },
    })
    expect(body.items).toEqual([
      {
        name: 'Bali Trips — BT-1042',
        amount: 139500,
        description: 'Bali Trips — BT-1042',
        quantity: 1,
      },
    ])
  })

  it('accepts a correctly signed callback and maps it to our events', async () => {
    const provider = new PaymobPaymentProvider(CONFIG)
    const paid = signedCallback(tx())
    expect(await provider.parseWebhook(paid.body, paid.headers)).toMatchObject({
      providerEventId: 'paymob:555:payment.succeeded',
      type: 'payment.succeeded',
      providerPaymentId: '987654',
      amountMinor: 139500,
      currency: 'SAR',
    })

    const failed = signedCallback(tx({ success: false }))
    expect((await provider.parseWebhook(failed.body, failed.headers)).type).toBe('payment.failed')

    const pending = signedCallback(tx({ pending: true, success: false }))
    expect((await provider.parseWebhook(pending.body, pending.headers)).type).toBe('unknown')

    const refund = signedCallback(tx({ id: 556, is_refund: true, amount_cents: 50000 }))
    expect(await provider.parseWebhook(refund.body, refund.headers)).toMatchObject({
      type: 'refund.succeeded',
      providerPaymentId: '987654',
      amountMinor: 50000,
    })

    // The parent re-sent after a refund changes nothing.
    const parent = signedCallback(tx({ is_refunded: true }))
    expect((await provider.parseWebhook(parent.body, parent.headers)).type).toBe('unknown')

    const voided = signedCallback(tx({ is_voided: true }))
    expect((await provider.parseWebhook(voided.body, voided.headers)).type).toBe(
      'payment.cancelled',
    )
  })

  it('refuses a tampered or unsigned callback', async () => {
    const provider = new PaymobPaymentProvider(CONFIG)
    const { headers } = signedCallback(tx())
    const tampered = JSON.stringify({ type: 'TRANSACTION', obj: tx({ amount_cents: 1 }) })
    await expect(provider.parseWebhook(tampered, headers)).rejects.toThrow()
    await expect(
      provider.parseWebhook(JSON.stringify({ type: 'TRANSACTION', obj: tx() }), {}),
    ).rejects.toThrow()
    await expect(provider.parseWebhook('not json', headers)).rejects.toThrow()
  })

  it('refunds the order transaction found by inquiry', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('/api/auth/tokens')) return jsonResponse({ token: 'legacy' })
      if (url.endsWith('/transaction_inquiry')) return jsonResponse(tx())
      if (url.endsWith('/void_refund/refund'))
        return jsonResponse(tx({ id: 777, is_refund: true, amount_cents: 50000 }))
      return jsonResponse({}, 404)
    })
    const provider = new PaymobPaymentProvider(CONFIG, fetcher as unknown as typeof fetch)
    const result = await provider.refund({
      providerPaymentId: '987654',
      amountMinor: 50000,
      currency: 'SAR',
      idempotencyKey: 'r1',
    })
    expect(result).toMatchObject({
      providerRefundId: '777',
      status: 'succeeded',
      amountMinor: 50000,
    })
    const refundCall = fetcher.mock.calls.find(([url]) =>
      String(url).endsWith('/void_refund/refund'),
    )
    expect(JSON.parse(String((refundCall as unknown as [string, RequestInit])[1].body))).toEqual({
      transaction_id: 555,
      amount_cents: 50000,
    })
    expect(await provider.getPaymentMethod('987654')).toBe('card')
  })

  it('reads its configuration from the environment', () => {
    expect(
      paymobConfigFromEnv({} as unknown as NodeJS.ProcessEnv, 'https://balitrips.co'),
    ).toBeNull()
    const config = paymobConfigFromEnv(
      {
        PAYMOB_SECRET_KEY: 'sk',
        PAYMOB_PUBLIC_KEY: 'pk',
        PAYMOB_HMAC_SECRET: 'h',
        PAYMOB_INTEGRATION_IDS: '38257, 38256,38686 39708',
      } as unknown as NodeJS.ProcessEnv,
      'https://balitrips.co/',
    )
    expect(config).toMatchObject({
      baseUrl: 'https://ksa.paymob.com',
      integrationIds: [38257, 38256, 38686, 39708],
      notificationUrl: 'https://balitrips.co/api/payments/webhook',
    })
  })
})
