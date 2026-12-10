import 'server-only'

import { and, eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { orderItems, orders } from '@/db/schema'
import type { ImportResult } from '@/lib/integrations/adapter'

import { parseStatusUpdate } from './api-contract'
import { applySupplierAnswer } from './respond'

/** A verified webhook from a supplier's system (rest adapter). */
export async function applyWebhookAnswer(
  supplierId: string,
  payload: unknown,
): Promise<ImportResult> {
  const updates = Array.isArray(payload) ? payload : [payload]
  let applied = 0
  let skipped = 0
  for (const raw of updates.slice(0, 200)) {
    const update = parseStatusUpdate(raw)
    const lineId = update ? await findLine(supplierId, update.lineId, update.reference) : null
    if (!update || !lineId) {
      skipped += 1
      continue
    }
    const result = await applySupplierAnswer({
      lineId,
      answer: update.status,
      via: 'api',
      supplierId,
      supplierRef: update.supplierRef,
      pickupTime: update.pickupTime,
      note: update.note,
    })
    if (result.ok) applied += 1
    else skipped += 1
  }
  return { received: updates.length, applied, skipped }
}

/** The line a supplier means: by our line id, or by the reference we sent («BT-2026-0184-3F2A»). */
export async function findLine(
  supplierId: string,
  lineId: string | null,
  reference: string | null,
): Promise<string | null> {
  if (lineId) {
    const [row] = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(and(eq(orderItems.id, lineId), eq(orderItems.supplierId, supplierId)))
      .limit(1)
    if (row) return row.id
  }
  const m = reference ? /^(.+)-([0-9A-Fa-f]{4})$/.exec(reference.trim()) : null
  if (!m) return null
  const [, orderNumber, prefix] = m as unknown as [string, string, string]
  const rows = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orders.orderNumber, orderNumber),
        eq(orderItems.supplierId, supplierId),
        sql`${orderItems.id}::text like ${`${prefix.toLowerCase()}%`}`,
      ),
    )
    .limit(2)
  return rows.length === 1 ? (rows[0]?.id ?? null) : null
}
