import 'server-only'

import { and, eq, inArray } from 'drizzle-orm'

import { db } from '@/db'
import { orderItems, orders, suppliers, transportVehicles } from '@/db/schema'
import { pick } from '@/lib/content/localize'

import {
  parseChannels,
  partnerLanguage,
  revealCustomer,
  type DispatchChannel,
  type PartnerLanguage,
  type RevealCustomer,
  type SupplierAnswer,
} from './channels'

/** Orders whose lines may go to a supplier. */
export const PAID_ORDER_STATUSES = ['paid', 'confirmed', 'partially_refunded'] as const

export interface DispatchSupplier {
  id: string
  name: string
  status: string
  whatsapp: string | null
  phone: string | null
  email: string | null
  channels: DispatchChannel[]
  responseHours: number
  backupSupplierId: string | null
  reveal: RevealCustomer
  language: PartnerLanguage
  sheetId: string | null
  sheetTab: string | null
  portalVersion: number
}

/** Everything a supplier is told about one booking line. */
export interface DispatchLine {
  id: string
  orderId: string
  orderNumber: string
  orderStatus: string
  kind: string
  bookingStatus: string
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
  supplierId: string | null
  supplierRef: string | null
  dispatchedAt: Date | null
  responseDueAt: Date | null
  dispatchTried: string[]
  answer: SupplierAnswer | null
  answerAt: Date | null
  supplierNote: string | null
  pickupTime: string | null
  doneAt: Date | null
  sheetRow: number | null
}

export function toDispatchSupplier(row: typeof suppliers.$inferSelect): DispatchSupplier {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    whatsapp: row.whatsapp,
    phone: row.phone,
    email: row.email,
    channels: parseChannels(row.dispatchChannels),
    responseHours: row.responseHours,
    backupSupplierId: row.backupSupplierId,
    reveal: revealCustomer(row.revealCustomer),
    language: partnerLanguage(row.language),
    sheetId: row.sheetId,
    sheetTab: row.sheetTab,
    portalVersion: row.portalVersion,
  }
}

export async function loadSupplier(id: string): Promise<DispatchSupplier | null> {
  const [row] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1)
  return row && row.deletedAt === null ? toDispatchSupplier(row) : null
}

const ANSWERS = new Set(['accepted', 'declined', 'timeout', 'done'])

/** Lines with what a supplier sees. `where` narrows by id(s). */
export async function loadDispatchLines(ids: readonly string[]): Promise<DispatchLine[]> {
  if (ids.length === 0) return []
  const rows = await db
    .select({ item: orderItems, order: orders })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(inArray(orderItems.id, [...ids]))
  const carIds = [
    ...new Set(
      rows
        .map((row) => row.item.options?.transport?.vehicleId)
        .filter((id): id is string => typeof id === 'string'),
    ),
  ]
  const cars = carIds.length
    ? await db
        .select({ id: transportVehicles.id, name: transportVehicles.name })
        .from(transportVehicles)
        .where(inArray(transportVehicles.id, carIds))
    : []
  return rows.map(({ item, order }) => {
    const options = item.options ?? {}
    const guests = Math.max(1, item.guests ?? item.quantity)
    const children = Math.max(0, options.children ?? 0)
    const infants = Math.max(0, options.infants ?? 0)
    const car = options.transport
      ? cars.find((c) => c.id === options.transport?.vehicleId)
      : undefined
    const snapshot = order.customerSnapshot
    return {
      id: item.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      kind: item.kind,
      bookingStatus: item.bookingStatus,
      service: pick(item.nameSnapshot, 'en', '—'),
      travelDate: item.travelDate,
      travelTime: item.travelTime ? item.travelTime.slice(0, 5) : null,
      guests,
      adults: Math.max(0, guests - children - infants),
      children,
      infants,
      pickup: options.transport?.pickup?.trim() || null,
      car: car ? pick(car.name, 'en', '') || null : null,
      carHours: options.transport?.hours ?? null,
      notes: snapshot?.notes?.trim() || null,
      customerName: snapshot?.name ?? '',
      customerPhone: snapshot?.phone?.trim() || null,
      customerEmail: snapshot?.email?.trim() || null,
      supplierId: item.supplierId,
      supplierRef: item.supplierRef,
      dispatchedAt: item.dispatchedAt,
      responseDueAt: item.responseDueAt,
      dispatchTried: item.dispatchTried ?? [],
      answer: ANSWERS.has(item.supplierAnswer ?? '')
        ? (item.supplierAnswer as SupplierAnswer)
        : null,
      answerAt: item.supplierAnswerAt,
      supplierNote: item.supplierNote,
      pickupTime: item.supplierPickupTime,
      doneAt: item.supplierDoneAt,
      sheetRow: item.sheetRow,
    }
  })
}

export async function loadDispatchLine(id: string): Promise<DispatchLine | null> {
  return (await loadDispatchLines([id]))[0] ?? null
}

/** A supplier's lines, newest travel date last. */
export async function supplierLineIds(supplierId: string): Promise<string[]> {
  const rows = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orderItems.supplierId, supplierId),
        inArray(orders.status, [...PAID_ORDER_STATUSES, 'cancelled', 'refunded']),
      ),
    )
  return rows.map((row) => row.id)
}

/** Can the supplier see who the customer is? */
export function customerVisible(line: DispatchLine, supplier: DispatchSupplier): boolean {
  return supplier.reveal === 'always' || line.answer === 'accepted' || line.answer === 'done'
}
