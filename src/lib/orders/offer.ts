/**
 * «خصم إكمال الحجز» (owner, Dec 2026): a customer who reached payment and did
 * not pay gets, once, a single-use discount code by WhatsApp — a day after
 * (Studio → WhatsApp: the percent, the delay and how long the code lasts).
 *
 * The unpaid order itself is long gone by then (the expiry sweep cancels it
 * after an hour), but the cart it came from is not: carts are emptied only
 * when an order is PAID. So the message's button is a private «resume» link,
 * `/checkout/resume/<order>.<mac>`, that reopens that cart on any phone, puts
 * the code on it and lands on checkout — a new order, at the new price.
 *
 * `mac` is an HMAC-SHA256 (128 bits) of the order id. Secret:
 * PARTNER_LINK_SECRET, else BETTER_AUTH_SECRET (as the partner links).
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { db } from '@/db'
import { coupons } from '@/db/schema'

function secret(): string {
  const value = process.env.PARTNER_LINK_SECRET || process.env.BETTER_AUTH_SECRET || ''
  if (value.length < 16) throw new Error('PARTNER_LINK_SECRET (or BETTER_AUTH_SECRET) is not set')
  return value
}

function mac(text: string, key: string): string {
  return createHmac('sha256', key).update(text).digest().subarray(0, 16).toString('base64url')
}

const HEX = /^[0-9a-f]{32}$/

/** The resume link's last segment for an order. */
export function offerToken(orderId: string, key: string = secret()): string {
  return `${orderId.replace(/-/g, '').toLowerCase()}.${mac(`offer:${orderId}`, key)}`
}

/** The order a resume token names, or null when it is malformed or forged. */
export function offerTokenOrder(token: string, key: string = secret()): string | null {
  const [hex, sig] = token.split('.', 2)
  if (!hex || !sig || !HEX.test(hex) || !/^[\w-]{20,24}$/.test(sig)) return null
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  const expected = Buffer.from(offerToken(id, key))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null
}

/** Readable code, no look-alike letters: `BT` + 6 characters. */
export function offerCodeFrom(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = 'BT'
  for (let i = 0; i < 6; i += 1) out += alphabet[(bytes[i] ?? 0) % alphabet.length]
  return out
}

/** A single-use percent code for one unpaid order. Null if no code could be made. */
export async function createOfferCoupon(
  orderNumber: string,
  percent: number,
  validHours: number,
  now: Date = new Date(),
): Promise<{ code: string; validTo: Date } | null> {
  const validTo = new Date(now.getTime() + validHours * 60 * 60 * 1000)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [created] = await db
      .insert(coupons)
      .values({
        code: offerCodeFrom(randomBytes(6)),
        type: 'percent',
        value: Math.round(percent * 100),
        validFrom: now,
        validTo,
        maxUses: 1,
        maxUsesPerCustomer: 1,
        appliesTo: 'all',
        active: true,
        internalNote: `Unpaid order offer — ${orderNumber}`,
      })
      .onConflictDoNothing()
      .returning({ code: coupons.code })
    if (created) return { code: created.code, validTo }
  }
  return null
}
