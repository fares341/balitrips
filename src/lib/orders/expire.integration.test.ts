import { randomUUID } from 'node:crypto'

import { eq, sql } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import { db } from '@/db'
import { orders, payments } from '@/db/schema'
import { deleteTestOrder, FIXTURE_ORDER_PREFIX } from '@/test/integration/support'

import { cancelUnpaidOrder, DEAD_ATTEMPT_HOURS } from './expire'

const created: string[] = []
afterEach(async () => {
  for (const id of created.splice(0)) await deleteTestOrder(id)
})

async function unpaidOrderWithAttempt(
  attemptHoursAgo: number,
  bank: { status: 'requires_action' | 'processing' } | null = null,
) {
  const number = `${FIXTURE_ORDER_PREFIX}${randomUUID().slice(0, 8)}`
  const [order] = await db
    .insert(orders)
    .values({
      orderNumber: number,
      status: 'pending',
      presentmentCurrency: 'SAR',
      subtotalMinor: 10000,
      totalMinor: 10000,
      customerSnapshot: { name: 'Fixture', email: 'fixture@example.test', locale: 'ar' },
      placedAt: new Date(Date.now() - attemptHoursAgo * 3_600_000),
    })
    .returning({ id: orders.id })
  if (!order) throw new Error('order')
  created.push(order.id)
  const [payment] = await db
    .insert(payments)
    .values({
      orderId: order.id,
      provider: bank ? 'manual' : 'paymob',
      providerPaymentId: bank ? `bank:${number}` : String(Math.floor(Math.random() * 1e9)),
      ...(bank ? { method: 'bank_transfer' } : {}),
      status: bank?.status ?? 'requires_action',
      amountMinor: 10000,
      currency: 'SAR',
      idempotencyKey: `itest:${order.id}`,
    })
    .returning({ id: payments.id })
  if (!payment) throw new Error('payment')
  await db.execute(
    sql`update payments set created_at = now() - make_interval(mins => ${Math.round(attemptHoursAgo * 60)}) where id = ${payment.id}`,
  )
  return { id: order.id, number }
}

async function statusOf(id: string) {
  const [row] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id))
  return row?.status
}

describe('expiring an unpaid order', () => {
  it('leaves an order alone while its payment page may still be open', async () => {
    const order = await unpaidOrderWithAttempt(0.5)
    expect(await cancelUnpaidOrder(order.id, order.number, 'test')).toBeNull()
    expect(await statusOf(order.id)).toBe('pending')
  })

  it('expires an order whose payment page was abandoned hours ago', async () => {
    const order = await unpaidOrderWithAttempt(DEAD_ATTEMPT_HOURS + 1)
    expect(await cancelUnpaidOrder(order.id, order.number, 'test')).toBe(0)
    expect(await statusOf(order.id)).toBe('cancelled')
  })

  // Bank transfer (owner, 18 Dec 2026): held for the Studio's hold hours (24).
  it('holds a bank-transfer order for its hold hours, then releases it', async () => {
    const fresh = await unpaidOrderWithAttempt(DEAD_ATTEMPT_HOURS + 1, {
      status: 'requires_action',
    })
    expect(await cancelUnpaidOrder(fresh.id, fresh.number, 'test')).toBeNull()
    expect(await statusOf(fresh.id)).toBe('pending')
    const late = await unpaidOrderWithAttempt(25, { status: 'requires_action' })
    expect(await cancelUnpaidOrder(late.id, late.number, 'test')).toBe(0)
    expect(await statusOf(late.id)).toBe('cancelled')
  })

  it('keeps a bank-transfer order whose receipt is in, however old', async () => {
    const order = await unpaidOrderWithAttempt(72, { status: 'processing' })
    expect(await cancelUnpaidOrder(order.id, order.number, 'test')).toBeNull()
    expect(await statusOf(order.id)).toBe('pending')
  })
})
