'use server'

/**
 * The bank-transfer receipt (owner, 18 Dec 2026): the customer who placed the
 * order uploads a photo or PDF of the transfer. It is stored privately, the
 * order's transfer row moves to `processing` (held until staff decide) and
 * the team is told. Staff check the bank and press «تم الدفع» on the order.
 */

import { randomUUID } from 'node:crypto'

import { and, eq, inArray } from 'drizzle-orm'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'

import { db } from '@/db'
import { auditLog, orders, payments } from '@/db/schema'
import { isLocale, defaultLocale } from '@/i18n/config'
import { getPathname } from '@/i18n/routing'
import { getSessionUser } from '@/lib/cart'
import { formatMoneyPlain } from '@/lib/money'
import { notifyStaff } from '@/lib/notify'
import { canViewOrder, readGuestTokenHash } from '@/lib/orders/guest'
import {
  BANK_METHOD,
  MAX_RECEIPT_BYTES,
  RECEIPT_TYPES,
  type TransferReceipt,
} from '@/lib/payments/bank-transfer'
import { consumeRateLimits } from '@/lib/rate-limit'
import { clientIp } from '@/lib/security/ip'
import { isPrivateStorageAvailable, uploadPrivate } from '@/lib/storage'

export async function uploadTransferReceiptAction(formData: FormData): Promise<never> {
  const rawLocale = String(formData.get('locale') ?? '')
  const locale = isLocale(rawLocale) ? rawLocale : defaultLocale
  const orderNumber = String(formData.get('orderNumber') ?? '').slice(0, 40)
  const page: (state: string) => never = (state) =>
    redirect(
      getPathname({
        href: { pathname: `/checkout/pay/${orderNumber}`, query: { receipt: state } },
        locale,
      }),
    )

  const [order] = await db
    .select({
      id: orders.id,
      status: orders.status,
      userId: orders.userId,
      guestTokenHash: orders.guestTokenHash,
      customerSnapshot: orders.customerSnapshot,
      settlementTotalMinor: orders.settlementTotalMinor,
      settlementCurrency: orders.settlementCurrency,
    })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  const user = await getSessionUser()
  const viewer = { userId: user?.id ?? null, guestTokenHash: await readGuestTokenHash() }
  if (!order || !canViewOrder(order, viewer)) page('error')
  if (order.status !== 'pending') page('error')

  const limit = await consumeRateLimits('receipt', [clientIp(await headers()), `order:${order.id}`])
  if (!limit.allowed) page('rate')

  const file = formData.get('receipt')
  if (!(file instanceof File) || file.size === 0) page('missing')
  const extension = RECEIPT_TYPES[file.type]
  if (!extension || file.size > MAX_RECEIPT_BYTES) page('type')
  if (!isPrivateStorageAvailable()) page('error')

  const [row] = await db
    .select({ id: payments.id, rawPayload: payments.rawPayload, status: payments.status })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, order.id),
        eq(payments.method, BANK_METHOD),
        inArray(payments.status, ['requires_action', 'processing']),
      ),
    )
    .limit(1)
  if (!row) page('error')

  const bytes = new Uint8Array(await file.arrayBuffer())
  const key = `receipts/${order.id}/${randomUUID()}.${extension}`
  try {
    await uploadPrivate({ key, body: bytes, contentType: file.type })
  } catch (error) {
    console.error('[receipt] upload failed', { orderNumber, error })
    page('error')
  }
  const receipt: TransferReceipt = {
    key,
    filename: (file.name || `receipt.${extension}`).replace(/[\r\n"]/g, '').slice(0, 120),
    bytes: bytes.byteLength,
    contentType: file.type,
    uploadedAt: new Date().toISOString(),
  }
  const before = (row.rawPayload ?? {}) as { receipts?: TransferReceipt[] }
  const receipts = [...(before.receipts ?? []), receipt].slice(-5)

  await db.transaction(async (tx) => {
    await tx
      .update(payments)
      .set({ status: 'processing', rawPayload: { ...before, receipts } })
      .where(eq(payments.id, row.id))
    await tx.insert(auditLog).values({
      actorId: user?.id ?? null,
      action: 'order.transfer_receipt',
      entityType: 'order',
      entityId: order.id,
      before: { paymentStatus: row.status },
      after: { paymentStatus: 'processing', receipt: receipt.filename },
    })
  })

  await notifyStaff(
    'staff_transfer_receipt',
    {
      name: order.customerSnapshot?.name ?? '',
      order: orderNumber,
      total: formatMoneyPlain(
        order.settlementTotalMinor ?? 0,
        order.settlementCurrency ?? 'SAR',
        'en',
      ),
    },
    `/orders/${order.id}`,
  )
  return page('sent')
}
