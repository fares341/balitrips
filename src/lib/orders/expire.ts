/**
 * إلغاء طلب لم يُدفع وإعادة سعته (أيام السيارات) — مشترك بين مهمة انتهاء
 * الطلبات المعلّقة (worker) وبدء دفع جديد يحل محل طلب سابق لنفس العميل.
 *
 * لا يلمس طلباً عليه دفعة ما زالت "حيّة" (ناجحة أو قيد التنفيذ).
 */

import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'

import { db } from '@/db'
import { auditLog, entitlements, orderItems, orders, payments } from '@/db/schema'
import { readSetting, SETTING_DEFAULTS } from '@/app/(admin)/_lib/settings'
import { releaseDriverCapacity } from '@/lib/availability/capacity'
import type { VehicleClass } from '@/lib/booking-rules'
import { canTransition, shouldRevokeEntitlements } from '@/lib/orders/state'
import { BANK_METHOD } from '@/lib/payments/bank-transfer'

/**
 * Payment states that veto expiry.
 *
 * `succeeded` is obvious. `requires_action` and `processing` matter just as
 * much: the customer is at the provider's 3-D Secure step right now, and
 * cancelling under them produces exactly the charge-against-a-dead-order this
 * job exists not to cause. Only `failed` and `cancelled` payments — and
 * orders that never got as far as a payment row — are expired.
 */
const LIVE_PAYMENT_STATES = ['succeeded', 'requires_action', 'processing', 'authorized'] as const

/**
 * Dec 2026: an attempt still `requires_action` this long after it was opened
 * is a payment page the customer closed. The provider session is long dead
 * (Paymob intentions expire after 35 minutes, Stripe sessions after 30) and
 * the reconcile sweep has had two hours to notice a lost «paid» webhook, so
 * it no longer vetoes expiry. Before this, every abandoned Paymob checkout
 * stayed «awaiting payment» — and held its van — for ever.
 */
export const DEAD_ATTEMPT_HOURS = 2

/**
 * A bank transfer (owner, 18 Dec 2026) waits longer: the customer has the
 * Studio's «hold hours» (24 by default) to send the money and upload the
 * receipt. Once the receipt is in (`processing`) the order waits for staff.
 */
async function bankHoldHours(): Promise<number> {
  try {
    return (await readSetting('bankTransfer')).holdHours
  } catch {
    return SETTING_DEFAULTS.bankTransfer.holdHours
  }
}

/** Returns the number of vehicle-days handed back, or null when skipped. */
export async function cancelUnpaidOrder(
  orderId: string,
  orderNumber: string,
  reason: string,
  auditAction = 'order.expired',
  /**
   * 'authorized': a released card hold (client, Oct 2026). The caller has
   * already voided the authorisation at the provider, so the payment-in-flight
   * veto does not apply.
   */
  fromStatus: 'pending' | 'authorized' = 'pending',
): Promise<number | null> {
  const holdHours = await bankHoldHours()
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for('update')
      .limit(1)

    // Paid between the candidate query and this lock. Nothing to do, and the
    // whole point of taking the lock.
    if (!locked || locked.status !== fromStatus) return null
    if (!canTransition(fromStatus, 'cancelled')) return null

    const [live] = await tx
      .select({ id: payments.id, status: payments.status })
      .from(payments)
      .where(
        and(
          eq(payments.orderId, orderId),
          inArray(payments.status, [...LIVE_PAYMENT_STATES]),
          // صف حُجز في معاملة الطلب ولم تُنشأ له جلسة (توقف العملية بين الخطوتين):
          // لا مال في الطريق، فلا يمنع الإلغاء.
          isNotNull(payments.providerPaymentId),
          // A payment page abandoned hours ago is not money in play.
          sql`not (${payments.status} = 'requires_action'
            and ${payments.createdAt} < now() - make_interval(hours => (case when ${payments.method} = ${BANK_METHOD}
              then ${holdHours} else ${DEAD_ATTEMPT_HOURS} end)::int))`,
        ),
      )
      .limit(1)

    if (live && fromStatus === 'pending') {
      console.info('[capacity] leaving an order alone; money is still in play', {
        orderId,
        orderNumber,
        paymentStatus: live.status,
      })
      return null
    }

    const lines = await tx
      .select({
        vehicleClass: orderItems.vehicleClass,
        travelDate: orderItems.travelDate,
        endDate: orderItems.endDate,
      })
      .from(orderItems)
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.kind, 'driver')))

    let daysReleased = 0
    for (const line of lines) {
      if (line.vehicleClass === null || line.travelDate === null) continue
      const endDate = line.endDate ?? line.travelDate
      await releaseDriverCapacity(tx, line.vehicleClass as VehicleClass, line.travelDate, endDate)
      daysReleased += countDays(line.travelDate, endDate)
    }

    await tx.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, orderId))

    // A line on a dead order is not redeemable, and the voucher template
    // filters on exactly this.
    await tx
      .update(orderItems)
      .set({ fulfilmentStatus: 'cancelled' })
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.fulfilmentStatus, 'pending')))

    if (shouldRevokeEntitlements('cancelled')) {
      await tx
        .update(entitlements)
        .set({ revokedAt: new Date(), revokedReason: 'checkout expired without payment' })
        .where(and(eq(entitlements.grantedByOrderId, orderId), sql`revoked_at is null`))
    }

    await tx.insert(auditLog).values({
      actorId: null,
      action: auditAction,
      entityType: 'order',
      entityId: orderId,
      before: { status: fromStatus },
      after: {
        status: 'cancelled',
        reason,
        vehicleDaysReleased: daysReleased,
      },
    })

    console.warn('[orders] cancelled an unpaid order and returned its capacity', {
      orderId,
      orderNumber,
      vehicleDaysReleased: daysReleased,
    })

    return daysReleased
  })
}

/** Inclusive, matching `daysInRange` inside the capacity library. */
function countDays(start: string, end: string): number {
  const from = Date.parse(`${start}T00:00:00Z`)
  const to = Date.parse(`${end}T00:00:00Z`)
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return 0
  return Math.round((to - from) / 86_400_000) + 1
}
