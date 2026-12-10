import 'server-only'

/**
 * A supplier's answer about one booking line, from any channel (its private
 * link, its Google Sheet, its system's webhook) or the sweep (no answer in
 * time). One function, so every channel behaves the same:
 *
 *   accepted  → the line is confirmed (with the supplier's reference and
 *               pick-up time) and the customer is told, as when staff confirm.
 *   declined / timeout → the backup supplier gets the line (sent by the next
 *               sweep); with no backup the team is alerted and the line waits
 *               for them in `pending_supplier`.
 *   done      → the supplier ran it: the line is completed and counts in the
 *               supplier's payables.
 *
 * The first answer wins: a supplier who answers after the line moved on (or
 * after another channel answered) gets `too_late`.
 */

import { and, eq } from 'drizzle-orm'

import { db } from '@/db'
import { activityTiers, auditLog, orderItems, orders, suppliers } from '@/db/schema'
import { activityOfLine } from '@/lib/availability/activity'
import { tierPricing } from '@/lib/booking/price'
import { pick } from '@/lib/content/localize'
import { sendAlert } from '@/lib/monitoring/alerts'
import { notifyOrderUpdated } from '@/lib/notify/orders'
import { canMoveBooking, isBookingStatus, type BookingStatus } from '@/lib/orders/booking-status'

import { lineCostMinor, pickOffer } from '../assign'
import { loadOffers } from '../offers'
import { cleanTime, type SupplierAnswer } from './channels'
import { PAID_ORDER_STATUSES } from './load'

export type AnswerVia = 'link' | 'sheet' | 'api' | 'staff' | 'system'

export interface AnswerInput {
  lineId: string
  answer: SupplierAnswer
  via: AnswerVia
  /** Who answers. Checked against the line (not for `staff` / `system`). */
  supplierId: string | null
  supplierRef?: string | null
  pickupTime?: string | null
  note?: string | null
  now?: Date
}

export type AnswerResult =
  | { ok: true; outcome: 'confirmed' | 'reassigned' | 'waiting_for_team' | 'completed' | 'same' }
  | { ok: false; reason: 'not_found' | 'not_yours' | 'unpaid' | 'too_late' }

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** What to do once the answer is committed. */
interface AfterSteps {
  orderId: string
  confirmed?: boolean
  alert?: { order: string; service: string; supplier: string; reason: string }
  syncSheet?: { supplierId: string; status: 'Accepted' | 'Declined' | 'Done' | 'Waiting' }
}

const clean = (text: string | null | undefined, max: number): string | null => {
  const value = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return value === '' ? null : value
}

async function audit(tx: Tx, lineId: string, action: string, after: Record<string, unknown>) {
  await tx.insert(auditLog).values({
    actorId: null,
    action,
    entityType: 'order_item',
    entityId: lineId,
    after,
  })
}

/** The backup supplier's offer for the line, when it has one. */
async function backupAssignment(
  tx: Tx,
  line: typeof orderItems.$inferSelect,
  backupId: string,
  now: Date,
): Promise<{
  supplierOfferId: string | null
  costMinor: number | null
  costCurrency: string | null
}> {
  const target = await activityOfLine(tx, line.kind, line.refId)
  if (!target) return { supplierOfferId: null, costMinor: null, costCurrency: null }
  const offers = (await loadOffers([target.activityId], tx)).get(target.activityId) ?? []
  const offer = pickOffer(
    offers.filter((o) => o.supplierId === backupId),
    { tierId: target.tierId, travelDate: line.travelDate, travelTime: line.travelTime },
    now,
  )
  if (!offer) return { supplierOfferId: null, costMinor: null, costCurrency: null }
  let pricing: ReturnType<typeof tierPricing> = 'per_person'
  if (target.tierId) {
    const [tier] = await tx
      .select({ pricingMode: activityTiers.pricingMode })
      .from(activityTiers)
      .where(eq(activityTiers.id, target.tierId))
      .limit(1)
    pricing = tierPricing(tier?.pricingMode)
  }
  const people = Math.max(1, line.guests ?? line.quantity)
  return {
    supplierOfferId: offer.id,
    costMinor: lineCostMinor(offer, pricing, people, line.quantity),
    costCurrency: offer.currency,
  }
}

export async function applySupplierAnswer(input: AnswerInput): Promise<AnswerResult> {
  const now = input.now ?? new Date()
  let after: AfterSteps | null = null

  const result = await db.transaction(async (tx): Promise<AnswerResult> => {
    const [row] = await tx
      .select({ line: orderItems, orderStatus: orders.status, orderNumber: orders.orderNumber })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(eq(orderItems.id, input.lineId))
      .for('update')
      .limit(1)
    if (!row) return { ok: false, reason: 'not_found' }
    const { line } = row
    if (!(PAID_ORDER_STATUSES as readonly string[]).includes(row.orderStatus)) {
      return { ok: false, reason: 'unpaid' }
    }
    const external = input.via === 'link' || input.via === 'sheet' || input.via === 'api'
    if (external && (line.supplierId === null || line.supplierId !== input.supplierId)) {
      return { ok: false, reason: 'not_yours' }
    }
    const from: BookingStatus = isBookingStatus(line.bookingStatus) ? line.bookingStatus : 'created'
    const previous = line.supplierAnswer

    // ---------------- accepted ----------------
    if (input.answer === 'accepted') {
      if (previous === 'accepted' || previous === 'done') return { ok: true, outcome: 'same' }
      if (previous === 'declined' || !canMoveBooking(from, 'confirmed')) {
        return { ok: false, reason: 'too_late' }
      }
      const ref = clean(input.supplierRef, 128)
      await tx
        .update(orderItems)
        .set({
          supplierAnswer: 'accepted',
          supplierAnswerAt: now,
          supplierAnswerVia: input.via,
          supplierRef: ref ?? line.supplierRef ?? `${row.orderNumber}`,
          supplierPickupTime: cleanTime(input.pickupTime) ?? line.supplierPickupTime,
          supplierNote: clean(input.note, 500) ?? line.supplierNote,
          supplierConfirmedAt: now,
          bookingStatus: 'confirmed',
          bookingStatusAt: from === 'confirmed' ? undefined : now,
          fulfilmentStatus:
            line.fulfilmentStatus === 'pending' ? 'confirmed' : line.fulfilmentStatus,
          responseDueAt: null,
        })
        .where(eq(orderItems.id, line.id))
      await audit(tx, line.id, 'order_item.supplier_accepted', { via: input.via, ref })
      after = {
        orderId: line.orderId,
        confirmed: from !== 'confirmed',
        syncSheet:
          input.via !== 'sheet' && line.supplierId
            ? { supplierId: line.supplierId, status: 'Accepted' }
            : undefined,
      }
      return { ok: true, outcome: 'confirmed' }
    }

    // ---------------- done ----------------
    if (input.answer === 'done') {
      if (previous === 'done') return { ok: true, outcome: 'same' }
      if (previous !== 'accepted' && from !== 'confirmed' && from !== 'in_progress') {
        return { ok: false, reason: 'too_late' }
      }
      await tx
        .update(orderItems)
        .set({
          supplierAnswer: 'done',
          supplierAnswerAt: now,
          supplierAnswerVia: input.via,
          supplierDoneAt: now,
          ...(canMoveBooking(from, 'completed')
            ? { bookingStatus: 'completed', bookingStatusAt: now, fulfilmentStatus: 'delivered' }
            : {}),
        })
        .where(eq(orderItems.id, line.id))
      await audit(tx, line.id, 'order_item.supplier_done', { via: input.via })
      after = {
        orderId: line.orderId,
        syncSheet:
          input.via !== 'sheet' && line.supplierId
            ? { supplierId: line.supplierId, status: 'Done' }
            : undefined,
      }
      return { ok: true, outcome: 'completed' }
    }

    // ---------------- declined / timeout ----------------
    if (previous === 'accepted' || previous === 'done' || previous === 'declined') {
      return previous === 'declined' && input.answer === 'declined'
        ? { ok: true, outcome: 'same' }
        : { ok: false, reason: 'too_late' }
    }
    if (from !== 'sent_to_provider' && from !== 'pending_supplier' && from !== 'created') {
      return { ok: false, reason: 'too_late' }
    }
    const reason =
      clean(input.note, 500) ?? (input.answer === 'timeout' ? 'no answer in time' : 'declined')
    const [current] = line.supplierId
      ? await tx.select().from(suppliers).where(eq(suppliers.id, line.supplierId)).limit(1)
      : []
    const tried = [
      ...new Set([...(line.dispatchTried ?? []), ...(line.supplierId ? [line.supplierId] : [])]),
    ]
    const backupId = current?.backupSupplierId ?? null
    const [backup] =
      backupId && !tried.includes(backupId)
        ? await tx.select().from(suppliers).where(eq(suppliers.id, backupId)).limit(1)
        : []
    const backupUsable = backup && backup.status === 'active' && backup.deletedAt === null

    if (backupUsable) {
      const assignment = await backupAssignment(tx, line, backup.id, now)
      await tx
        .update(orderItems)
        .set({
          supplierId: backup.id,
          ...assignment,
          dispatchTried: tried,
          dispatchedAt: null,
          responseDueAt: null,
          dispatchChannels: null,
          dispatchError: null,
          supplierAnswer: null,
          supplierAnswerAt: null,
          supplierAnswerVia: null,
          supplierNote: `${current?.name ?? 'Supplier'}: ${reason}`.slice(0, 500),
          sheetRow: null,
          ...(canMoveBooking(from, 'pending_supplier')
            ? { bookingStatus: 'pending_supplier', bookingStatusAt: now }
            : {}),
        })
        .where(eq(orderItems.id, line.id))
      await audit(tx, line.id, 'order_item.supplier_reassigned', {
        via: input.via,
        answer: input.answer,
        from: line.supplierId,
        to: backup.id,
      })
      after = {
        orderId: line.orderId,
        syncSheet:
          input.via !== 'sheet' && line.supplierId
            ? { supplierId: line.supplierId, status: 'Declined' }
            : undefined,
      }
      return { ok: true, outcome: 'reassigned' }
    }

    await tx
      .update(orderItems)
      .set({
        supplierAnswer: input.answer,
        supplierAnswerAt: now,
        supplierAnswerVia: input.via,
        supplierNote: reason,
        dispatchTried: tried,
        responseDueAt: null,
        ...(canMoveBooking(from, 'pending_supplier')
          ? { bookingStatus: 'pending_supplier', bookingStatusAt: now }
          : {}),
      })
      .where(eq(orderItems.id, line.id))
    await audit(tx, line.id, `order_item.supplier_${input.answer}`, { via: input.via, reason })
    after = {
      orderId: line.orderId,
      alert: {
        order: row.orderNumber,
        service: pick(line.nameSnapshot, 'ar', '—'),
        supplier: current?.name ?? '—',
        reason,
      },
      syncSheet:
        input.via !== 'sheet' && line.supplierId && input.answer === 'declined'
          ? { supplierId: line.supplierId, status: 'Declined' }
          : undefined,
    }
    return { ok: true, outcome: 'waiting_for_team' }
  })

  // After the commit: tell the customer, the team, the sheet. Never throws.
  const done = after as AfterSteps | null
  if (result.ok && done) {
    try {
      if (done.confirmed) {
        await notifyOrderUpdated(done.orderId, 'confirmed', { item: input.lineId })
      }
      if (done.alert) {
        await sendAlert(
          'staff_alert_supplier',
          `supplier-line:${input.lineId}`,
          done.alert,
          24,
          `/orders/${done.orderId}`,
        )
      }
      if (done.syncSheet) {
        const { syncSheetStatus } = await import('./send')
        await syncSheetStatus(input.lineId, done.syncSheet.supplierId, done.syncSheet.status)
      }
    } catch (error) {
      console.error('[isnad] after-answer step failed', { lineId: input.lineId, error })
    }
  }
  return result
}

/** Supplier answers only while their line is with them. */
export async function lineBelongsTo(lineId: string, supplierId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(and(eq(orderItems.id, lineId), eq(orderItems.supplierId, supplierId)))
    .limit(1)
  return row !== undefined
}
