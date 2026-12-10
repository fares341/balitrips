import 'server-only'

/**
 * Isnad sweep — pg-boss `supplier.dispatch`, every two minutes and right after
 * a payment:
 *
 *   1. send paid lines that have a supplier with a channel and were not sent;
 *   2. a supplier that did not answer by `response_due_at` → backup / team;
 *   3. the day-before reminder to the supplier (from 09:00 Bali time);
 *   4. read back the Google Sheets of suppliers on the sheet channel.
 *
 * Each step is capped and every line is handled on its own, so one bad row
 * never stops the rest.
 */

import { and, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'

import { db } from '@/db'
import { orderItems, orders, suppliers } from '@/db/schema'

import { parseChannels, sheetTabName } from './channels'
import { PAID_ORDER_STATUSES, toDispatchSupplier } from './load'
import { applySupplierAnswer } from './respond'
import { dispatchLine, lineRef, remindSupplier } from './send'
import { readRows, readStatus, sheetsAccountEmail, SHEET_HEADER } from './sheets'

const BATCH = 40

/** Bali's calendar day (UTC+8) of a moment, `YYYY-MM-DD`. */
export function baliDay(at: Date, plusDays = 0): string {
  return new Date(at.getTime() + 8 * 3_600_000 + plusDays * 86_400_000).toISOString().slice(0, 10)
}

export function baliHour(at: Date): number {
  return new Date(at.getTime() + 8 * 3_600_000).getUTCHours()
}

async function sendPending(now: Date): Promise<number> {
  const rows = await db
    .select({ id: orderItems.id, channels: suppliers.dispatchChannels })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(suppliers, eq(suppliers.id, orderItems.supplierId))
    .where(
      and(
        inArray(orders.status, [...PAID_ORDER_STATUSES]),
        inArray(orderItems.bookingStatus, ['created', 'pending_supplier']),
        isNull(orderItems.dispatchedAt),
        isNull(orderItems.supplierAnswer),
        eq(suppliers.status, 'active'),
        isNull(suppliers.deletedAt),
        sql`jsonb_array_length(${suppliers.dispatchChannels}) > 0`,
        sql`(${orderItems.travelDate} is null or ${orderItems.travelDate} >= ${baliDay(now)})`,
      ),
    )
    .limit(BATCH)
  let sent = 0
  for (const row of rows) {
    if (parseChannels(row.channels).length === 0) continue
    try {
      const outcome = await dispatchLine(row.id, { now })
      if ('sent' in outcome && outcome.sent.length > 0) sent += 1
    } catch (error) {
      console.error('[isnad] send failed', { line: row.id, error })
    }
  }
  return sent
}

async function expireOverdue(now: Date): Promise<number> {
  const rows = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.bookingStatus, 'sent_to_provider'),
        isNull(orderItems.supplierAnswer),
        isNotNull(orderItems.responseDueAt),
        lt(orderItems.responseDueAt, now),
      ),
    )
    .limit(BATCH)
  let moved = 0
  for (const row of rows) {
    try {
      const result = await applySupplierAnswer({
        lineId: row.id,
        answer: 'timeout',
        via: 'system',
        supplierId: null,
        now,
      })
      if (result.ok) moved += 1
    } catch (error) {
      console.error('[isnad] timeout failed', { line: row.id, error })
    }
  }
  return moved
}

async function remindTomorrow(now: Date): Promise<number> {
  if (baliHour(now) < 9) return 0
  const rows = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(suppliers, eq(suppliers.id, orderItems.supplierId))
    .where(
      and(
        inArray(orders.status, [...PAID_ORDER_STATUSES]),
        eq(orderItems.bookingStatus, 'confirmed'),
        eq(orderItems.travelDate, baliDay(now, 1)),
        isNull(orderItems.supplierRemindedAt),
        isNotNull(orderItems.dispatchedAt),
        sql`${suppliers.dispatchChannels} ? 'link'`,
      ),
    )
    .limit(BATCH)
  let sent = 0
  for (const row of rows) {
    try {
      if (await remindSupplier(row.id, now)) sent += 1
    } catch (error) {
      console.error('[isnad] reminder failed', { line: row.id, error })
    }
  }
  return sent
}

const COL = (name: (typeof SHEET_HEADER)[number]) => SHEET_HEADER.indexOf(name)

async function readSheets(now: Date): Promise<number> {
  if (!sheetsAccountEmail()) return 0
  const rows = await db
    .select()
    .from(suppliers)
    .where(
      and(
        isNull(suppliers.deletedAt),
        isNotNull(suppliers.sheetId),
        sql`${suppliers.dispatchChannels} ? 'sheet'`,
      ),
    )
  let applied = 0
  for (const row of rows) {
    const supplier = toDispatchSupplier(row)
    if (!supplier.sheetId) continue
    try {
      // This supplier's open lines that were written to its sheet.
      const lines = await db
        .select({
          id: orderItems.id,
          orderNumber: orders.orderNumber,
          answer: orderItems.supplierAnswer,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(
          and(
            eq(orderItems.supplierId, supplier.id),
            isNotNull(orderItems.sheetRow),
            sql`coalesce(${orderItems.supplierAnswer}, '') <> 'done'`,
            sql`(${orderItems.travelDate} is null or ${orderItems.travelDate} >= ${baliDay(now, -14)})`,
          ),
        )
      if (lines.length === 0) continue
      const byRef = new Map(lines.map((line) => [lineRef(line), line]))
      const sheet = await readRows(supplier.sheetId, sheetTabName(supplier.sheetTab))
      for (const cells of sheet) {
        const line = byRef.get(cells[COL('Booking')] ?? '')
        if (!line) continue
        const status = readStatus(cells[COL('Status')] ?? '')
        if (status === null) continue
        if (status === line.answer) continue
        const result = await applySupplierAnswer({
          lineId: line.id,
          answer: status,
          via: 'sheet',
          supplierId: supplier.id,
          supplierRef: cells[COL('Their ref')] || null,
          pickupTime: cells[COL('Pick-up time')] || null,
          note: cells[COL('Note')] || null,
          now,
        })
        if (result.ok && result.outcome !== 'same') applied += 1
      }
    } catch (error) {
      console.error('[isnad] sheet read failed', { supplier: supplier.id, error })
    }
  }
  return applied
}

export async function runSupplierDispatchSweep(now = new Date()): Promise<Record<string, number>> {
  const sent = await sendPending(now)
  const timedOut = await expireOverdue(now)
  // A line moved to a backup by a timeout goes out in the same run.
  const resent = timedOut > 0 ? await sendPending(now) : 0
  const reminded = await remindTomorrow(now)
  const fromSheets = await readSheets(now)
  return { sent: sent + resent, timedOut, reminded, fromSheets }
}
