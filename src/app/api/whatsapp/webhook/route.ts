/**
 * Inbound WhatsApp webhook — every customer message (the Studio inbox) and
 * the STOP / START replies.
 *
 *   GET  /api/whatsapp/webhook  Meta's subscription check (hub.challenge),
 *        answered only with WHATSAPP_WEBHOOK_VERIFY_TOKEN.
 *   POST /api/whatsapp/webhook  a message event, from either provider:
 *        - Meta Cloud API: signed with the app secret
 *          (`X-Hub-Signature-256`, WHATSAPP_APP_SECRET);
 *        - Mazbot: `X-Mazbot-Signature: sha256=<HMAC-SHA256 of the raw body>`
 *          with the endpoint's signing secret from Mazbot → Settings →
 *          Webhook, pasted in Studio → WhatsApp (or set on the server as
 *          WHATSAPP_WEBHOOK_SECRET, which wins);
 *        - others: that same secret in the `X-Webhook-Secret` header or
 *          `?token=`.
 *        Unsigned or wrongly signed → 401; nothing configured → 503.
 *
 * Every incoming message (text, buttons, media) is stored for Studio →
 * WhatsApp → Inbox (`whatsapp_chats`, unique per provider id), and Meta
 * delivery updates move the ticks of messages typed there
 * (src/lib/whatsapp/inbound.ts). Whole-message STOP / START words also act
 * (src/lib/whatsapp/stop.ts), each provider id once (`webhook_events`), so
 * a redelivery changes nothing. Answers 200 quickly: providers retry on
 * anything else.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db } from '@/db'
import { webhookEvents } from '@/db/schema'
import { recordError } from '@/lib/monitoring/errors'
import { consumeRateLimit } from '@/lib/rate-limit'
import { parseWebhook } from '@/lib/whatsapp/inbound'
import { applyDeliveryUpdates, storeInbound } from '@/lib/whatsapp/inbox'
import { inboundTexts, parseStopCommand } from '@/lib/whatsapp/stop'
import { applyStopCommand } from '@/lib/whatsapp/stop-server'
import { webhookSecret } from '@/lib/whatsapp/settings'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BODY_BYTES = 512 * 1024

function reply(status: number, body: object): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim()
  const token = url.searchParams.get('hub.verify_token') ?? ''
  if (expected && url.searchParams.get('hub.mode') === 'subscribe' && same(token, expected)) {
    return new Response(url.searchParams.get('hub.challenge') ?? '', {
      status: 200,
      headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
    })
  }
  return reply(403, { error: 'forbidden' })
}

/** Which check this request passes, or why not. */
async function authorise(
  request: Request,
  body: string,
): Promise<'ok' | 'unauthorised' | 'not_configured'> {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim()
  // The server's env, or Mazbot's signing secret pasted in Studio → WhatsApp.
  const shared = await webhookSecret()
  if (!appSecret && !shared) return 'not_configured'

  const signature = request.headers.get('x-hub-signature-256')
  if (appSecret && signature) {
    const expected = `sha256=${createHmac('sha256', appSecret).update(body).digest('hex')}`
    return same(signature, expected) ? 'ok' : 'unauthorised'
  }
  const mazbot = request.headers.get('x-mazbot-signature')
  if (shared && mazbot) {
    const expected = `sha256=${createHmac('sha256', shared).update(body).digest('hex')}`
    return same(mazbot.trim(), expected) ? 'ok' : 'unauthorised'
  }
  if (shared) {
    const given =
      request.headers.get('x-webhook-secret') ??
      new URL(request.url).searchParams.get('token') ??
      ''
    return given !== '' && same(given, shared) ? 'ok' : 'unauthorised'
  }
  return 'unauthorised'
}

export async function POST(request: Request): Promise<NextResponse> {
  const limit = await consumeRateLimit('webhook', 'whatsapp-inbound')
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
    )
  }
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) return reply(413, { error: 'too_large' })
  const body = await request.text()
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return reply(413, { error: 'too_large' })

  const auth = await authorise(request, body)
  if (auth === 'not_configured') return reply(503, { error: 'not_configured' })
  if (auth === 'unauthorised') return reply(401, { error: 'invalid_signature' })

  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return reply(400, { error: 'invalid_json' })
  }

  // The inbox first: a stored message is never lost to a STOP failure.
  let stored = 0
  let parsed: ReturnType<typeof parseWebhook>
  try {
    parsed = parseWebhook(payload)
    stored = await storeInbound(parsed.messages)
    if (parsed.statuses.length > 0) await applyDeliveryUpdates(parsed.statuses)
  } catch (error) {
    await recordError(error, { source: 'route', path: '/api/whatsapp/webhook#inbox' })
    // 500 so the provider redelivers; storing is idempotent per message id.
    return reply(500, { error: 'failed' })
  }

  let handled = 0
  try {
    // STOP / START from the same parse (Meta, Mazbot events, flat bodies).
    const texts = parsed.messages
      .filter((m) => (m.kind === 'text' || m.kind === 'button') && m.text !== null)
      .map((m) => ({ from: m.from, text: m.text ?? '', id: m.id }))
    for (const message of texts.length > 0 ? texts : inboundTexts(payload)) {
      const command = parseStopCommand(message.text)
      if (command === null) continue
      if (message.id) {
        const [fresh] = await db
          .insert(webhookEvents)
          .values({
            provider: 'whatsapp',
            providerEventId: message.id,
            eventType: `reply.${command}`,
            // No message text or number stored beyond what is needed.
            payload: { command },
          })
          .onConflictDoNothing()
          .returning({ id: webhookEvents.id })
        if (!fresh) continue
        try {
          await applyStopCommand(message, command)
        } catch (error) {
          // Let the provider's redelivery try again.
          await db.delete(webhookEvents).where(eq(webhookEvents.id, fresh.id))
          throw error
        }
      } else {
        await applyStopCommand(message, command)
      }
      handled += 1
    }
  } catch (error) {
    await recordError(error, { source: 'route', path: '/api/whatsapp/webhook' })
    // 500 so the provider redelivers (STOP/START are idempotent anyway).
    return reply(500, { error: 'failed' })
  }
  return reply(200, { received: true, stored, handled })
}
