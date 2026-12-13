/**
 * Paymob (Saudi Arabia) — Unified Checkout through the Intention API.
 *
 * Card data never touches our servers: the customer pays on Paymob's hosted
 * page (cards with 3-D Secure, Apple Pay, Tamara, Madfu — whatever integration
 * IDs the account passes in `payment_methods`).
 *
 * Mapping onto `PaymentProvider`:
 *  - `providerPaymentId` = the Paymob **order id** (`intention_order_id`).
 *    It is what every transaction callback carries (`obj.order.id`), so a
 *    webhook matches our `payments` row directly.
 *  - `createIntent` → POST /v1/intention/ (Token <secret key>) → redirect to
 *    /unifiedcheckout/?publicKey=…&clientSecret=…
 *  - `getIntent`    → legacy auth token (API key) → POST
 *    /api/ecommerce/orders/transaction_inquiry {order_id} (reconcile job)
 *  - `refund`       → the order's transaction (inquiry) → POST
 *    /api/acceptance/void_refund/refund {transaction_id, amount_cents}
 *  - `parseWebhook` → the transaction-processed callback (POST JSON). Paymob
 *    signs a fixed list of 20 fields with HMAC-SHA512 and sends it as the
 *    `hmac` QUERY parameter, which the webhook route hands over in the
 *    `x-request-query` pseudo-header.
 *
 * Manual capture needs a separate «Auth» integration ID; this account has
 * sale integrations, so `captureMethod: 'manual'` is ignored and the payment
 * is captured at once (allowed by the interface).
 *
 * No SDK: a handful of JSON endpoints, `fetch` is enough.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

import { isPlaceholderEmail } from '@/lib/auth/phone'

import {
  normalisePaymentMethod,
  PaymentProviderError,
  type CreateIntentInput,
  type PaymentIntent,
  type PaymentProvider,
  type PaymentStatus,
  type RefundInput,
  type RefundResult,
  type WebhookEvent,
} from './types'

type Fetch = typeof fetch

export interface PaymobConfig {
  /** https://ksa.paymob.com (default), https://accept.paymob.com, … */
  baseUrl?: string
  /** sk_live_… / sk_test_… (Dashboard → Settings → API keys). */
  secretKey: string
  /** pk_live_… / pk_test_… */
  publicKey: string
  /** Dashboard → Settings → API keys → HMAC. */
  hmacSecret: string
  /** The legacy API key — needed to look transactions up (reconcile, refunds). */
  apiKey?: string
  /** Integration IDs offered on the checkout (cards, Apple Pay, Tamara…). */
  integrationIds: number[]
  /** Where Paymob POSTs the transaction-processed callback. */
  notificationUrl: string
}

/** The transaction object of a callback / inquiry (only what we read). */
interface PaymobTransaction {
  id: number
  pending: boolean
  success: boolean
  amount_cents: number
  currency: string
  created_at: string
  error_occured: boolean
  has_parent_transaction: boolean
  integration_id: number
  is_3d_secure: boolean
  is_auth: boolean
  is_capture: boolean
  is_refunded: boolean
  is_standalone_payment: boolean
  is_voided: boolean
  is_refund?: boolean
  is_void?: boolean
  owner: number
  order: { id: number } | number
  source_data?: { pan?: string | null; sub_type?: string | null; type?: string | null }
  data?: { message?: string }
}

interface IntentionResponse {
  id: string
  client_secret: string
  intention_order_id: number
  status?: string
}

/** The 20 fields Paymob signs, in order (transaction callbacks). */
const TRANSACTION_HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const

/** Card-token callbacks (`type: TOKEN`) sign another list. */
const TOKEN_HMAC_FIELDS = [
  'card_subtype',
  'created_at',
  'email',
  'id',
  'masked_pan',
  'merchant_id',
  'order_id',
  'token',
] as const

function pick(obj: Record<string, unknown>, path: string): unknown {
  let value: unknown = obj
  for (const key of path.split('.')) {
    if (value === null || typeof value !== 'object') return undefined
    value = (value as Record<string, unknown>)[key]
  }
  // `order` is an object in callbacks and sometimes a bare id.
  if (path === 'order.id' && value === undefined && typeof obj.order === 'number') return obj.order
  return value
}

/** Paymob concatenates the raw values: booleans as true/false, null as empty. */
function hmacString(obj: Record<string, unknown>, fields: readonly string[]): string {
  return fields
    .map((field) => {
      const value = pick(obj, field)
      return value === null || value === undefined ? '' : String(value)
    })
    .join('')
}

export function paymobHmac(
  obj: Record<string, unknown>,
  secret: string,
  kind: 'TRANSACTION' | 'TOKEN' = 'TRANSACTION',
): string {
  const fields = kind === 'TOKEN' ? TOKEN_HMAC_FIELDS : TRANSACTION_HMAC_FIELDS
  return createHmac('sha512', secret).update(hmacString(obj, fields)).digest('hex')
}

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a.toLowerCase(), 'utf8')
  const y = Buffer.from(b.toLowerCase(), 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

function orderIdOf(tx: PaymobTransaction): string | null {
  const id = typeof tx.order === 'number' ? tx.order : tx.order?.id
  return id === undefined || id === null ? null : String(id)
}

function statusOf(tx: PaymobTransaction): PaymentStatus {
  if (tx.is_voided || tx.is_void) return 'cancelled'
  if (tx.pending) return 'processing'
  if (tx.success) return 'succeeded'
  return 'failed'
}

function eventTypeOf(tx: PaymobTransaction): WebhookEvent['type'] {
  // A refund is its own transaction (`is_refund`); the parent is re-sent with
  // `is_refunded` — that one changes nothing on our side.
  if (tx.is_refund) return tx.success && !tx.pending ? 'refund.succeeded' : 'unknown'
  if (tx.is_void || tx.is_voided) return 'payment.cancelled'
  if (tx.is_refunded) return 'unknown'
  if (tx.pending) return 'unknown'
  if (tx.success) return tx.is_auth && !tx.is_capture ? 'payment.authorized' : 'payment.succeeded'
  return 'payment.failed'
}

/** Paymob's `source_data.type` → our payment-method values. */
function methodOf(tx: PaymobTransaction): string | null {
  const type = (tx.source_data?.type ?? '').toLowerCase()
  const sub = (tx.source_data?.sub_type ?? '').toLowerCase()
  if (type.includes('apple') || sub.includes('apple')) return 'apple_pay'
  if (type === 'card') return 'card'
  return normalisePaymentMethod(type || null)
}

function splitName(name: string | undefined): { first: string; last: string } {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { first: 'Bali', last: 'Traveller' }
  if (parts.length === 1) return { first: parts[0]!, last: parts[0]! }
  return { first: parts[0]!, last: parts.slice(1).join(' ') }
}

export class PaymobPaymentProvider implements PaymentProvider {
  readonly name = 'paymob'
  private readonly base: string
  private authToken: { value: string; until: number } | null = null

  constructor(
    private readonly config: PaymobConfig,
    private readonly fetcher: Fetch = fetch,
  ) {
    this.base = (config.baseUrl ?? 'https://ksa.paymob.com').replace(/\/+$/, '')
    if (config.integrationIds.length === 0) {
      throw new Error('Paymob needs at least one integration ID (PAYMOB_INTEGRATION_IDS)')
    }
  }

  private async request<T>(
    path: string,
    init: { method?: string; body?: unknown; auth?: 'secret' | 'bearer' | 'none'; token?: string },
  ): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (init.auth === 'secret') headers.authorization = `Token ${this.config.secretKey}`
    if (init.auth === 'bearer' && init.token) headers.authorization = `Bearer ${init.token}`
    let response: Response
    try {
      response = await this.fetcher(`${this.base}${path}`, {
        method: init.method ?? 'POST',
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: AbortSignal.timeout(20_000),
      })
    } catch (error) {
      throw new PaymentProviderError(
        `Paymob unreachable: ${error instanceof Error ? error.message : String(error)}`,
        'network',
        true,
      )
    }
    const text = await response.text()
    let json: unknown = null
    try {
      json = text === '' ? null : JSON.parse(text)
    } catch {
      json = { detail: text.slice(0, 300) }
    }
    if (!response.ok) {
      const detail =
        json && typeof json === 'object'
          ? JSON.stringify(json).slice(0, 400)
          : `HTTP ${response.status}`
      throw new PaymentProviderError(
        `Paymob ${path} failed (${response.status}): ${detail}`,
        `http_${response.status}`,
        response.status >= 500 || response.status === 429,
      )
    }
    return json as T
  }

  /** Legacy auth token (valid one hour on Paymob's side; we keep it 50 minutes). */
  private async legacyToken(): Promise<string> {
    if (this.authToken && this.authToken.until > Date.now()) return this.authToken.value
    if (!this.config.apiKey) {
      throw new PaymentProviderError(
        'PAYMOB_API_KEY is needed to look Paymob transactions up',
        'not_configured',
      )
    }
    const json = await this.request<{ token: string }>('/api/auth/tokens', {
      body: { api_key: this.config.apiKey },
      auth: 'none',
    })
    this.authToken = { value: json.token, until: Date.now() + 50 * 60_000 }
    return json.token
  }

  /** The order's latest transaction, or null when nothing was attempted yet. */
  private async inquire(orderId: string): Promise<PaymobTransaction | null> {
    const token = await this.legacyToken()
    try {
      return await this.request<PaymobTransaction>('/api/ecommerce/orders/transaction_inquiry', {
        body: { auth_token: token, order_id: Number(orderId) },
        auth: 'bearer',
        token,
      })
    } catch (error) {
      if (error instanceof PaymentProviderError && error.code === 'http_404') return null
      throw error
    }
  }

  async createIntent(input: CreateIntentInput): Promise<PaymentIntent> {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new PaymentProviderError('amountMinor must be a positive integer', 'invalid_amount')
    }
    const currency = input.currency.toUpperCase()
    const { first, last } = splitName(input.customer.name)
    const email = isPlaceholderEmail(input.customer.email)
      ? 'no-email@balitrips.co'
      : input.customer.email
    const description = `Bali Trips — ${input.orderNumber}`

    const json = await this.request<IntentionResponse>('/v1/intention/', {
      auth: 'secret',
      body: {
        amount: input.amountMinor,
        currency,
        payment_methods: this.config.integrationIds,
        items: [{ name: description, amount: input.amountMinor, description, quantity: 1 }],
        billing_data: {
          first_name: first,
          last_name: last,
          email,
          phone_number: input.customer.phone?.trim() || 'NA',
          country: input.customer.country ?? 'SA',
          apartment: 'NA',
          floor: 'NA',
          street: 'NA',
          building: 'NA',
          city: 'NA',
          state: 'NA',
          postal_code: 'NA',
        },
        // Unique per attempt: a retry on the same order gets its own intention.
        special_reference: input.idempotencyKey.slice(0, 64),
        // 35 minutes — the capacity hold lasts an hour, the session ends first.
        expiration: 35 * 60,
        notification_url: this.config.notificationUrl,
        redirection_url: input.returnUrl,
        extras: { orderId: input.orderId, orderNumber: input.orderNumber },
      },
    })

    if (!json.client_secret || !json.intention_order_id) {
      throw new PaymentProviderError('Paymob returned no client secret', 'bad_response')
    }

    const url =
      `${this.base}/unifiedcheckout/?publicKey=${encodeURIComponent(this.config.publicKey)}` +
      `&clientSecret=${encodeURIComponent(json.client_secret)}`

    return {
      providerPaymentId: String(json.intention_order_id),
      status: 'requires_action',
      amountMinor: input.amountMinor,
      currency,
      nextAction: { type: 'redirect', url },
      // No client secret in the stored payload.
      raw: { intentionId: json.id, orderId: json.intention_order_id, status: json.status ?? null },
    }
  }

  async getIntent(providerPaymentId: string): Promise<PaymentIntent> {
    const tx = await this.inquire(providerPaymentId)
    return {
      providerPaymentId,
      status: tx === null ? 'requires_action' : statusOf(tx),
      amountMinor: tx?.amount_cents ?? 0,
      currency: tx?.currency ?? '',
      nextAction: null,
      raw: tx === null ? null : { transactionId: tx.id, success: tx.success, pending: tx.pending },
    }
  }

  async getPaymentMethod(providerPaymentId: string): Promise<string | null> {
    const tx = await this.inquire(providerPaymentId)
    return tx !== null && tx.success && !tx.pending ? methodOf(tx) : null
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    const tx = await this.inquire(input.providerPaymentId)
    if (tx === null || !tx.success) {
      throw new PaymentProviderError('No settled Paymob transaction to refund', 'not_paid')
    }
    const amount = input.amountMinor ?? tx.amount_cents
    const result = await this.request<PaymobTransaction>('/api/acceptance/void_refund/refund', {
      auth: 'secret',
      body: { transaction_id: tx.id, amount_cents: amount },
    })
    return {
      providerRefundId: String(result.id),
      status: result.pending ? 'pending' : result.success ? 'succeeded' : 'failed',
      amountMinor: amount,
      raw: { transactionId: result.id, success: result.success, pending: result.pending },
    }
  }

  async parseWebhook(rawBody: string, headers: Record<string, string>): Promise<WebhookEvent> {
    const query = new URLSearchParams(headers['x-request-query'] ?? '')
    const given = query.get('hmac') ?? ''
    if (given === '') throw new Error('missing hmac')

    let payload: { type?: string; obj?: Record<string, unknown> }
    try {
      payload = JSON.parse(rawBody) as typeof payload
    } catch {
      throw new Error('invalid json')
    }
    const obj = payload.obj
    if (!obj || typeof obj !== 'object') throw new Error('no obj')

    if (payload.type === 'TOKEN') {
      if (!sameHex(paymobHmac(obj, this.config.hmacSecret, 'TOKEN'), given)) {
        throw new Error('invalid signature')
      }
      return {
        providerEventId: `paymob:token:${String(obj.id ?? '')}`,
        type: 'unknown',
        providerPaymentId: obj.order_id === undefined ? null : String(obj.order_id),
        amountMinor: null,
        currency: null,
        raw: { type: 'TOKEN' },
      }
    }

    if (!sameHex(paymobHmac(obj, this.config.hmacSecret), given)) {
      throw new Error('invalid signature')
    }

    const tx = obj as unknown as PaymobTransaction
    const type = eventTypeOf(tx)
    return {
      providerEventId: `paymob:${tx.id}:${type}`,
      type,
      providerPaymentId: orderIdOf(tx),
      amountMinor: typeof tx.amount_cents === 'number' ? tx.amount_cents : null,
      currency: typeof tx.currency === 'string' ? tx.currency.toUpperCase() : null,
      raw: {
        transactionId: tx.id,
        success: tx.success,
        pending: tx.pending,
        isRefund: tx.is_refund ?? false,
        isVoid: tx.is_void ?? false,
        integrationId: tx.integration_id,
        method: methodOf(tx),
        message: tx.data?.message ?? null,
      },
    }
  }
}

/** PAYMOB_* environment → config (null when not configured). */
export function paymobConfigFromEnv(env: NodeJS.ProcessEnv, siteUrl: string): PaymobConfig | null {
  const secretKey = env.PAYMOB_SECRET_KEY
  const publicKey = env.PAYMOB_PUBLIC_KEY
  const hmacSecret = env.PAYMOB_HMAC_SECRET
  const integrationIds = (env.PAYMOB_INTEGRATION_IDS ?? '')
    .split(/[\s,]+/)
    .map((part) => Number(part))
    .filter((id) => Number.isInteger(id) && id > 0)
  if (!secretKey || !publicKey || !hmacSecret || integrationIds.length === 0) return null
  return {
    baseUrl: env.PAYMOB_BASE_URL || 'https://ksa.paymob.com',
    secretKey,
    publicKey,
    hmacSecret,
    ...(env.PAYMOB_API_KEY ? { apiKey: env.PAYMOB_API_KEY } : {}),
    integrationIds,
    notificationUrl:
      env.PAYMOB_NOTIFICATION_URL || `${siteUrl.replace(/\/+$/, '')}/api/payments/webhook`,
  }
}
