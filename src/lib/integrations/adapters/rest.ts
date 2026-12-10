import type { BookingResult, SupplierAdapter } from '../adapter'
import { signWebhook } from '../webhook'

/**
 * Isnad (owner, Dec 2026): a supplier whose own booking system takes our
 * bookings. The contract is ours (docs/supplier-dispatch.md,
 * `@/lib/suppliers/dispatch/api-contract`), so one adapter serves every such
 * supplier; a supplier whose system has its own API needs a mapping adapter.
 *
 * Connection keys (Studio → Integrations → the connection):
 *   endpoint  the URL bookings are POSTed to (https only)
 *   api_key   optional, sent as `Authorization: Bearer …`
 * Every request is signed with the connection's webhook secret, the same
 * scheme the supplier uses to sign its answers to us.
 */

const TIMEOUT_MS = 20_000

async function post(
  endpoint: string,
  body: Record<string, unknown>,
  apiKey: string | null,
  secret: string | null,
): Promise<{ status: number; json: unknown }> {
  const text = JSON.stringify(body)
  const timestamp = Math.floor(Date.now() / 1000)
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'BaliTrips-Isnad/1',
    'x-bali-timestamp': String(timestamp),
  }
  if (secret) headers['x-bali-signature'] = signWebhook(secret, timestamp, text)
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: text,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const json = await response.json().catch(() => null)
  return { status: response.status, json }
}

function endpointOf(raw: string | null): string {
  if (!raw) throw new Error('The connection has no «endpoint» key')
  const url = new URL(raw)
  if (url.protocol !== 'https:') throw new Error('The endpoint must be https')
  return url.toString()
}

/** The supplier's reply → our result. */
export function readReply(status: number, json: unknown): BookingResult {
  if (status < 200 || status >= 300) {
    return { supplierRef: null, status: 'failed', note: `HTTP ${status}` }
  }
  const body = (json ?? {}) as Record<string, unknown>
  const word = String(body.status ?? '').toLowerCase()
  const ref = typeof body.supplier_ref === 'string' ? body.supplier_ref.slice(0, 128) : null
  if (word === 'confirmed' || word === 'accepted') {
    return { supplierRef: ref, status: 'confirmed', note: null }
  }
  if (word === 'declined' || word === 'rejected') {
    return {
      supplierRef: ref,
      status: 'failed',
      note: `declined: ${String(body.reason ?? '').slice(0, 200)}`,
    }
  }
  return { supplierRef: ref, status: 'pending_supplier', note: null }
}

export const restAdapter: SupplierAdapter = {
  type: 'rest',
  implemented: true,

  async createBooking(context, booking) {
    const endpoint = endpointOf(context.secrets.get('endpoint'))
    const body = booking.details ?? { event: 'booking.created', reference: booking.reference }
    const { status, json } = await post(
      endpoint,
      body,
      context.secrets.get('api_key'),
      context.webhookSecret ?? null,
    )
    return readReply(status, json)
  },

  async cancelBooking(context, supplierRef) {
    const endpoint = endpointOf(context.secrets.get('endpoint'))
    const { status, json } = await post(
      endpoint,
      { event: 'booking.cancelled', supplier_ref: supplierRef },
      context.secrets.get('api_key'),
      context.webhookSecret ?? null,
    )
    const result = readReply(status, json)
    return result.status === 'failed' ? result : { ...result, status: 'pending_supplier' }
  },

  async handleWebhook(context, payload) {
    const { applyWebhookAnswer } = await import('@/lib/suppliers/dispatch/webhook')
    return applyWebhookAnswer(context.integration.supplierId, payload)
  },
}
