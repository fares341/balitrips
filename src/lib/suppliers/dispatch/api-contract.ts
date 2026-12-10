/**
 * The booking API contract — what a supplier's own system receives from us
 * and sends back (docs/supplier-dispatch.md). Pure.
 *
 * OUT  POST <the connection's endpoint>
 *      Content-Type: application/json
 *      X-Bali-Timestamp / X-Bali-Signature: as our inbound webhooks
 *      (HMAC-SHA256 of "<timestamp>.<body>" with the connection's signing secret)
 *      Authorization: Bearer <api key>   (when the connection has one)
 *      body: BookingPayload (event "booking.created" | "booking.cancelled")
 *
 *      The reply may confirm at once: {"status":"confirmed","supplier_ref":"AY-5521"}
 *      or {"status":"pending"} (the answer comes later by webhook), or
 *      {"status":"declined","reason":"fully booked"}.
 *
 * IN   POST https://balitrips.co/api/integrations/<connection id>/webhook
 *      signed the same way, body: StatusUpdate
 *      {"reference":"BT-2026-0184-3F2A","status":"accepted|declined|done",
 *       "supplier_ref":"AY-5521","pickup_time":"07:00","note":"…"}
 */

import type { PartnerLanguage } from './channels'

export interface PayloadLine {
  id: string
  orderNumber: string
  service: string
  travelDate: string | null
  travelTime: string | null
  guests: number
  adults: number
  children: number
  infants: number
  pickup: string | null
  car: string | null
  carHours: number | null
  notes: string | null
  customerName: string
  customerPhone: string | null
  customerEmail: string | null
  responseDueAt: Date | null
  answer: string | null
}

export interface PayloadSupplier {
  reveal: 'after_accept' | 'always'
  language: PartnerLanguage
}

export function bookingPayload(
  line: PayloadLine,
  supplier: PayloadSupplier,
  reference: string,
  url: string,
  event: 'booking.created' | 'booking.cancelled' = 'booking.created',
): Record<string, unknown> {
  const visible =
    supplier.reveal === 'always' || line.answer === 'accepted' || line.answer === 'done'
  return {
    event,
    reference,
    line_id: line.id,
    order: line.orderNumber,
    service: line.service,
    date: line.travelDate,
    time: line.travelTime,
    people: {
      total: line.guests,
      adults: line.adults,
      children: line.children,
      infants: line.infants,
    },
    pickup: line.pickup,
    car: line.car ? { name: line.car, hours: line.carHours } : null,
    notes: line.notes,
    customer: visible
      ? { name: line.customerName, phone: line.customerPhone, email: line.customerEmail }
      : null,
    answer_by: line.responseDueAt ? line.responseDueAt.toISOString() : null,
    url,
  }
}

export interface StatusUpdate {
  reference: string | null
  lineId: string | null
  status: 'accepted' | 'declined' | 'done'
  supplierRef: string | null
  pickupTime: string | null
  note: string | null
}

const STATUS_WORDS: Record<string, StatusUpdate['status']> = {
  accepted: 'accepted',
  accept: 'accepted',
  confirmed: 'accepted',
  declined: 'declined',
  decline: 'declined',
  rejected: 'declined',
  cancelled_by_supplier: 'declined',
  done: 'done',
  completed: 'done',
}

const str = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const text = String(value).trim().slice(0, max)
  return text === '' ? null : text
}

/** A webhook body or a createBooking reply, read leniently. Null = not a status update. */
export function parseStatusUpdate(raw: unknown): StatusUpdate | null {
  if (typeof raw !== 'object' || raw === null) return null
  const body = raw as Record<string, unknown>
  const word = str(body.status ?? body.state ?? body.event, 40)
    ?.toLowerCase()
    .replace(/^booking\./, '')
  const status = word ? STATUS_WORDS[word] : undefined
  if (!status) return null
  const lineId = str(body.line_id ?? body.lineId, 36)
  const reference = str(body.reference ?? body.booking ?? body.ref, 64)
  if (!lineId && !reference) return null
  return {
    reference,
    lineId: lineId && /^[0-9a-f-]{36}$/i.test(lineId) ? lineId.toLowerCase() : null,
    status,
    supplierRef: str(body.supplier_ref ?? body.supplierRef ?? body.confirmation, 128),
    pickupTime: str(body.pickup_time ?? body.pickupTime, 5),
    note: str(body.note ?? body.reason ?? body.message, 500),
  }
}
