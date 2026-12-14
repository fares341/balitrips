/**
 * «خصم إكمال الحجز» (owner, Dec 2026): the WhatsApp button. Reopens the cart
 * an unpaid order came from — on whatever phone the customer taps it — puts
 * the offer's code on it and lands on checkout. See `@/lib/orders/offer`.
 *
 * A signed-out cart: this browser takes over its cookie. A customer's own
 * cart: the code is put on it, and checkout asks them to sign in as usual.
 * A cart that is gone (paid, emptied): the trip page, with nothing changed.
 */

import { and, desc, eq } from 'drizzle-orm'

import { db } from '@/db'
import { cartItems, carts, orders, whatsappMessages } from '@/db/schema'
import { fallbackLocale, isLocale } from '@/i18n/config'
import { getPathname } from '@/i18n/routing'
import { CART_TOKEN_COOKIE } from '@/lib/cart'
import { localRedirect } from '@/lib/http/local-redirect'
import { offerTokenOrder } from '@/lib/orders/offer'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' }
const SIXTY_DAYS = 60 * 60 * 24 * 60

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string; token: string }> },
) {
  const { locale: raw, token } = await params
  const locale = isLocale(raw) ? raw : fallbackLocale
  const trip = () => localRedirect(getPathname({ href: '/my-trip', locale }), { headers: NO_STORE })

  const orderId = offerTokenOrder(token)
  if (orderId === null) return trip()

  const [order] = await db
    .select({ cartId: orders.sourceCartId, status: orders.status })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1)
  if (!order?.cartId || (order.status !== 'pending' && order.status !== 'cancelled')) return trip()

  const [cart] = await db
    .select({ id: carts.id, anonymousToken: carts.anonymousToken })
    .from(carts)
    .where(eq(carts.id, order.cartId))
    .limit(1)
  const [item] = cart
    ? await db
        .select({ id: cartItems.id })
        .from(cartItems)
        .where(eq(cartItems.cartId, cart.id))
        .limit(1)
    : []
  if (!cart || !item) return trip()

  const [message] = await db
    .select({ vars: whatsappMessages.vars })
    .from(whatsappMessages)
    .where(
      and(eq(whatsappMessages.orderId, orderId), eq(whatsappMessages.automation, 'payment_offer')),
    )
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(1)
  const code = message?.vars?.code
  if (code && code !== '-') {
    await db
      .update(carts)
      .set({ couponCode: code.slice(0, 40), updatedAt: new Date() })
      .where(eq(carts.id, cart.id))
  }

  const headers: Record<string, string> = { ...NO_STORE }
  if (cart.anonymousToken) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
    headers['Set-Cookie'] =
      `${CART_TOKEN_COOKIE}=${encodeURIComponent(cart.anonymousToken)}; Path=/; Max-Age=${SIXTY_DAYS}; HttpOnly; SameSite=Lax${secure}`
  }
  return localRedirect(getPathname({ href: '/checkout', locale }), { headers })
}
