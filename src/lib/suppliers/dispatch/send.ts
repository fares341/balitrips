import 'server-only'

/**
 * Sending a booking line to its supplier, by every channel the supplier is
 * set up for (./channels.ts), and the follow-ups: the day-before reminder, a
 * cancellation, keeping the Google Sheet's Status cell in step.
 */

import { and, eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { orderItems, supplierIntegrations } from '@/db/schema'
import { sendEmail } from '@/lib/email'
import { renderDocument, type Block } from '@/lib/email/render'
import { adapterFor } from '@/lib/integrations/registry'
import { loadAdapterContext, logIntegration } from '@/lib/integrations/service'
import { sendAlert } from '@/lib/monitoring/alerts'
import { canMoveBooking, isBookingStatus } from '@/lib/orders/booking-status'
import { SHARE_ORIGIN } from '@/lib/seo/site-origin'
import { queueSupplierWhatsapp } from '@/lib/whatsapp/dispatch'

import type { DispatchChannel, PartnerLanguage } from './channels'
import { partnerDate, partnerMoment, partnerText, type PartnerKey } from './copy'
import {
  customerVisible,
  loadDispatchLine,
  loadSupplier,
  PAID_ORDER_STATUSES,
  type DispatchLine,
  type DispatchSupplier,
} from './load'
import { bookingPayload } from './api-contract'
import { appendRow, sheetsAccountEmail, writeStatus, type SheetStatus } from './sheets'
import { lineToken, supplierToken } from './token'
import { sheetTabName } from './channels'

/** Booking reference a supplier quotes: order number + the line's first 4 hex. */
export function lineRef(line: Pick<DispatchLine, 'orderNumber' | 'id'>): string {
  return `${line.orderNumber}-${line.id.slice(0, 4).toUpperCase()}`
}

export function bookingUrl(line: DispatchLine, supplier: DispatchSupplier): string {
  if (!line.supplierId) return SHARE_ORIGIN
  return `${SHARE_ORIGIN}/partner/b/${lineToken(line.id, supplier.id, supplier.portalVersion)}`
}

export function portalUrl(supplier: Pick<DispatchSupplier, 'id' | 'portalVersion'>): string {
  return `${SHARE_ORIGIN}/partner/s/${supplierToken(supplier.id, supplier.portalVersion)}`
}

export function peopleText(line: DispatchLine, language: PartnerLanguage): string {
  const parts = [`${line.adults} ${partnerText(language, 'adults')}`]
  if (line.children > 0) {
    parts.push(
      `${line.children} ${partnerText(language, line.children === 1 ? 'child' : 'children')}`,
    )
  }
  if (line.infants > 0) parts.push(`${line.infants} ${partnerText(language, 'infants')}`)
  return parts.join(', ')
}

export function pickupText(line: DispatchLine): string {
  const car = line.car ? ` · ${line.car}${line.carHours ? ` ${line.carHours}h` : ''}` : ''
  return `${line.pickup ?? '—'}${car}`
}

/** Facts rows shared by the e-mail and the sheet. */
function facts(line: DispatchLine, supplier: DispatchSupplier): { label: string; value: string }[] {
  const t = (key: PartnerKey) => partnerText(supplier.language, key)
  const rows = [
    { label: t('ref'), value: lineRef(line) },
    { label: t('service'), value: line.service },
    { label: t('date'), value: partnerDate(line.travelDate, supplier.language) },
    { label: t('time'), value: line.travelTime ?? '—' },
    { label: t('people'), value: peopleText(line, supplier.language) },
    { label: t('pickup'), value: pickupText(line) },
  ]
  if (line.notes) rows.push({ label: t('notes'), value: line.notes })
  if (customerVisible(line, supplier)) {
    rows.push({ label: t('customer'), value: line.customerName || '—' })
    if (line.customerPhone) rows.push({ label: t('phone'), value: line.customerPhone })
  }
  return rows
}

async function emailSupplier(
  line: DispatchLine,
  supplier: DispatchSupplier,
  kind: 'new' | 'reminder' | 'cancelled',
): Promise<boolean> {
  if (!supplier.email) return false
  const lang = supplier.language
  const t = (key: PartnerKey, vars: Record<string, string> = {}) => partnerText(lang, key, vars)
  const due = partnerMoment(line.responseDueAt, lang)
  const ref = lineRef(line)
  const blocks: Block[] = [
    { kind: 'heading', text: t(`${kind}_heading` as PartnerKey) },
    { kind: 'text', text: t(`${kind}_intro` as PartnerKey, { due }) },
    { kind: 'facts', rows: facts(line, supplier) },
  ]
  if (kind !== 'cancelled') {
    blocks.push({ kind: 'button', label: t('open'), href: bookingUrl(line, supplier) })
    if (!customerVisible(line, supplier)) blocks.push({ kind: 'muted', text: t('customer_hidden') })
    blocks.push({
      kind: 'button',
      label: t('all_bookings'),
      href: portalUrl(supplier),
      variant: 'secondary',
    })
  }
  const { html, text } = renderDocument({
    locale: 'en',
    preheader: t(`${kind}_subject` as PartnerKey, { ref }),
    blocks,
    footer: [t('footer')],
  })
  const result = await sendEmail({
    to: supplier.email,
    subject: t(`${kind}_subject` as PartnerKey, { ref }),
    html,
    text,
  })
  return result.delivered
}

async function whatsappSupplier(
  line: DispatchLine,
  supplier: DispatchSupplier,
  kind: 'new' | 'reminder' | 'cancelled',
): Promise<boolean> {
  const phone = supplier.whatsapp || supplier.phone
  const lang = supplier.language
  const key =
    kind === 'new'
      ? ('supplier_new_booking' as const)
      : kind === 'reminder'
        ? ('supplier_reminder' as const)
        : ('supplier_cancelled' as const)
  return queueSupplierWhatsapp({
    key,
    // One per line, supplier and kind: a backup supplier gets its own message.
    dedupeKey: `${key}:${line.id}:${supplier.id}`,
    phone,
    locale: lang,
    vars: {
      ref: lineRef(line),
      service: line.service,
      date: partnerDate(line.travelDate, lang),
      time: line.travelTime ?? '',
      people: peopleText(line, lang),
      pickup: pickupText(line),
      due: partnerMoment(line.responseDueAt, lang),
      link: bookingUrl(line, supplier),
    },
    orderId: line.orderId,
  })
}

/** The row a booking takes in the supplier's sheet. */
export function sheetRowValues(line: DispatchLine, supplier: DispatchSupplier): string[] {
  const visible = customerVisible(line, supplier)
  return [
    lineRef(line),
    line.service,
    line.travelDate ?? '',
    line.travelTime ?? '',
    peopleText(line, supplier.language),
    pickupText(line),
    line.notes ?? '',
    visible ? line.customerName : '(after accepting)',
    visible ? (line.customerPhone ?? '') : '',
    partnerMoment(line.responseDueAt, supplier.language),
    'Waiting',
    '',
    '',
    '',
    bookingUrl(line, supplier),
  ]
}

async function apiSupplier(
  line: DispatchLine,
  supplier: DispatchSupplier,
): Promise<{ ok: boolean; confirmedRef: string | null | undefined; error?: string }> {
  const [row] = await db
    .select({ id: supplierIntegrations.id, type: supplierIntegrations.connectionType })
    .from(supplierIntegrations)
    .where(
      and(
        eq(supplierIntegrations.supplierId, supplier.id),
        eq(supplierIntegrations.status, 'active'),
        sql`${supplierIntegrations.services} ? 'bookings'`,
      ),
    )
    .limit(1)
  if (!row)
    return { ok: false, confirmedRef: undefined, error: 'no active connection with «bookings»' }
  const loaded = await loadAdapterContext(row.id)
  if (!loaded) return { ok: false, confirmedRef: undefined, error: 'connection not found' }
  const adapter = adapterFor(loaded.context.integration.connectionType)
  if (!adapter.createBooking) {
    return { ok: false, confirmedRef: undefined, error: `${row.type} cannot send bookings` }
  }
  const started = Date.now()
  try {
    const result = await adapter.createBooking(loaded.context, {
      orderItemId: line.id,
      externalProductId: null,
      travelDate: line.travelDate,
      travelTime: line.travelTime,
      guests: line.guests,
      reference: lineRef(line),
      details: bookingPayload(line, supplier, lineRef(line), bookingUrl(line, supplier)),
    })
    await logIntegration({
      integrationId: row.id,
      direction: 'out',
      operation: 'booking.create',
      status: result.status === 'failed' ? 'error' : 'ok',
      durationMs: Date.now() - started,
      error: result.status === 'failed' ? result.note : null,
      details: { orderItemId: line.id, status: result.status },
    })
    if (result.status === 'failed') {
      return { ok: false, confirmedRef: undefined, error: result.note ?? 'failed' }
    }
    return {
      ok: true,
      confirmedRef: result.status === 'confirmed' ? result.supplierRef : undefined,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await logIntegration({
      integrationId: row.id,
      direction: 'out',
      operation: 'booking.create',
      status: 'error',
      durationMs: Date.now() - started,
      error: message,
      details: { orderItemId: line.id },
    })
    return { ok: false, confirmedRef: undefined, error: message }
  }
}

/** When the supplier must answer by: its hours, but never later than 2 hours before the start. */
export function responseDue(
  line: Pick<DispatchLine, 'travelDate' | 'travelTime'>,
  hours: number,
  now: Date,
): Date {
  const due = new Date(now.getTime() + hours * 3_600_000)
  if (!line.travelDate) return due
  const start = new Date(`${line.travelDate}T${line.travelTime ?? '08:00'}:00+08:00`)
  const latest = new Date(start.getTime() - 2 * 3_600_000)
  const floor = new Date(now.getTime() + 30 * 60_000)
  if (latest < due) return latest > floor ? latest : floor
  return due
}

export type DispatchOutcome =
  | { sent: DispatchChannel[]; errors: string[]; confirmed: boolean }
  | {
      skipped: 'not_found' | 'unpaid' | 'no_supplier' | 'manual' | 'paused' | 'answered' | 'status'
    }

/** Send one line to its supplier now. Safe to repeat (`force` re-sends a sent line). */
export async function dispatchLine(
  lineId: string,
  options: { now?: Date; force?: boolean } = {},
): Promise<DispatchOutcome> {
  const now = options.now ?? new Date()
  const line = await loadDispatchLine(lineId)
  if (!line) return { skipped: 'not_found' }
  if (!(PAID_ORDER_STATUSES as readonly string[]).includes(line.orderStatus))
    return { skipped: 'unpaid' }
  if (!line.supplierId) return { skipped: 'no_supplier' }
  if (line.answer === 'accepted' || line.answer === 'done') return { skipped: 'answered' }
  if (line.dispatchedAt && !options.force) return { skipped: 'answered' }
  const status = isBookingStatus(line.bookingStatus) ? line.bookingStatus : 'created'
  if (!['created', 'pending_supplier', 'sent_to_provider'].includes(status))
    return { skipped: 'status' }
  const supplier = await loadSupplier(line.supplierId)
  if (!supplier) return { skipped: 'no_supplier' }
  if (supplier.status !== 'active') return { skipped: 'paused' }
  if (supplier.channels.length === 0) return { skipped: 'manual' }

  const due = responseDue(line, supplier.responseHours, now)
  // The supplier reads the deadline in its message: set it first.
  line.responseDueAt = due
  const sent: DispatchChannel[] = []
  const errors: string[] = []
  let sheetRow: number | null = null
  let confirmedRef: string | null | undefined

  for (const channel of supplier.channels) {
    try {
      if (channel === 'link') {
        const wa = await whatsappSupplier(line, supplier, 'new')
        const mail = await emailSupplier(line, supplier, 'new')
        if (wa || mail) sent.push('link')
        else errors.push('link: no WhatsApp number / e-mail that could be used')
      } else if (channel === 'sheet') {
        if (!supplier.sheetId) errors.push('sheet: no Google Sheet set')
        else if (!sheetsAccountEmail()) errors.push('sheet: GOOGLE_SHEETS_CREDENTIALS is not set')
        else {
          sheetRow = await appendRow(
            supplier.sheetId,
            sheetTabName(supplier.sheetTab),
            sheetRowValues(line, supplier),
          )
          sent.push('sheet')
        }
      } else if (channel === 'api') {
        const api = await apiSupplier(line, supplier)
        if (api.ok) {
          sent.push('api')
          if (api.confirmedRef !== undefined) confirmedRef = api.confirmedRef
        } else errors.push(`api: ${api.error ?? 'failed'}`)
      }
    } catch (error) {
      errors.push(`${channel}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const tried = [...new Set([...line.dispatchTried, supplier.id])]
  await db
    .update(orderItems)
    .set({
      dispatchedAt: now,
      responseDueAt: sent.length > 0 ? due : null,
      dispatchChannels: sent,
      dispatchError: errors.length ? errors.join(' · ').slice(0, 1000) : null,
      dispatchTried: tried,
      ...(sheetRow ? { sheetRow } : {}),
      ...(sent.length > 0 && canMoveBooking(status, 'sent_to_provider')
        ? { bookingStatus: 'sent_to_provider', bookingStatusAt: now }
        : {}),
    })
    .where(eq(orderItems.id, line.id))

  if (sent.length === 0) {
    await sendAlert(
      'staff_alert_supplier',
      `supplier-send:${line.id}`,
      {
        order: line.orderNumber,
        service: line.service,
        supplier: supplier.name,
        reason: errors.join(' · ').slice(0, 300),
      },
      24,
      `/orders/${line.orderId}`,
    )
  }
  if (confirmedRef !== undefined) {
    const { applySupplierAnswer } = await import('./respond')
    await applySupplierAnswer({
      lineId: line.id,
      answer: 'accepted',
      via: 'api',
      supplierId: supplier.id,
      supplierRef: confirmedRef,
      now,
    })
  }
  return { sent, errors, confirmed: confirmedRef !== undefined }
}

/** The day-before reminder (link channel). Returns true when something went out. */
export async function remindSupplier(lineId: string, now = new Date()): Promise<boolean> {
  const line = await loadDispatchLine(lineId)
  if (!line?.supplierId) return false
  const supplier = await loadSupplier(line.supplierId)
  if (!supplier || !supplier.channels.includes('link')) return false
  const wa = await whatsappSupplier(line, supplier, 'reminder')
  const mail = await emailSupplier(line, supplier, 'reminder')
  await db.update(orderItems).set({ supplierRemindedAt: now }).where(eq(orderItems.id, line.id))
  return wa || mail
}

/** A sent line was cancelled: tell its supplier (link + sheet). Never throws. */
export async function notifySupplierCancelled(lineId: string): Promise<void> {
  try {
    const line = await loadDispatchLine(lineId)
    if (!line?.supplierId || !line.dispatchedAt) return
    const supplier = await loadSupplier(line.supplierId)
    if (!supplier) return
    if (supplier.channels.includes('link')) {
      await whatsappSupplier(line, supplier, 'cancelled')
      await emailSupplier(line, supplier, 'cancelled')
    }
    await syncSheetStatus(line.id, supplier.id, 'Cancelled')
  } catch (error) {
    console.error('[isnad] cancel notice failed', { lineId, error })
  }
}

/** Writes the line's status into its row of the supplier's sheet. Never throws. */
export async function syncSheetStatus(
  lineId: string,
  supplierId: string,
  status: SheetStatus,
): Promise<void> {
  try {
    const [row] = await db
      .select({ sheetRow: orderItems.sheetRow })
      .from(orderItems)
      .where(eq(orderItems.id, lineId))
      .limit(1)
    const supplier = await loadSupplier(supplierId)
    if (!row?.sheetRow || !supplier?.sheetId || !supplier.channels.includes('sheet')) return
    if (!sheetsAccountEmail()) return
    await writeStatus(supplier.sheetId, sheetTabName(supplier.sheetTab), row.sheetRow, status)
  } catch (error) {
    console.error('[isnad] sheet status update failed', { lineId, error })
  }
}
