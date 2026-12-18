/**
 * WhatsApp automations: triggers, the send job and the time-based sweep.
 *
 *   triggerOrderAutomation('booking_confirmed', orderId, { itemId })
 *
 * A trigger never throws (a WhatsApp problem must not fail a payment or a
 * Studio action). It renders the message in the customer's language, writes
 * one row to `whatsapp_messages` under a UNIQUE `dedupe_key` and queues the
 * pg-boss job `whatsapp.auto` with the row id only. A second trigger for the
 * same event finds the key taken and does nothing — no duplicate sends.
 *
 * Consent (proposal §11 «رقم وموافقة العميل»): a message goes only to a
 * customer who ticked «WhatsApp updates» at checkout (order snapshot) or
 * opted in on their account (`users.whatsapp_opt_in`), and only to a number
 * with a country code. Otherwise the row is logged as `skipped`.
 */

import { and, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm'

import { db } from '@/db'
import { customTripRequests, orderItems, orders, users, whatsappMessages } from '@/db/schema'
import type { Locale } from '@/i18n/config'
import { getPathname } from '@/i18n/routing'
import { pick } from '@/lib/content/localize'
import { formatMoneyPlain } from '@/lib/money'
import { toWhatsappNumber } from '@/lib/notify/whatsapp'
import { createOfferCoupon, offerToken } from '@/lib/orders/offer'

import {
  messageLocale,
  renderText,
  RICH,
  richButtonSuffix,
  richValues,
  skipReasonFor,
  templateValues,
  type AutomationKey,
} from './automations'
import {
  ensureInvoiceRender,
  INVOICE_POLL_SECONDS,
  INVOICE_WAIT_MS,
  invoiceStep,
  loadInvoiceFile,
  readInvoiceState,
  WHATSAPP_DOCUMENT_MAX_BYTES,
  type InvoiceFile,
  type InvoiceStep,
} from '@/lib/pdf/invoice-delivery'

import { loadHeaderImage } from './header-image'
import {
  createProvider,
  type OutgoingDocument,
  type OutgoingImage,
  type OutgoingMessage,
  type SendResult,
} from './providers'
import {
  automationRich,
  automationSetting,
  automationTemplate,
  automationText,
  isAutomationOn,
  readWhatsappSettings,
  resolveCredentials,
  type WhatsappSettings,
} from './settings'

const MAX_ATTEMPTS = 5

/** Whether this person (account or number) replied STOP and has not restarted. */
async function isOptedOut(phone: string | null, userId: string | null): Promise<boolean> {
  const digits = (phone ?? '').replace(/\D/g, '')
  const conditions = [
    ...(userId ? [eq(users.id, userId)] : []),
    ...(digits.length >= 8 ? [eq(users.phoneNormalized, `+${digits}`)] : []),
  ]
  if (conditions.length === 0) return false
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(or(...conditions), isNotNull(users.whatsappOptedOutAt)))
    .limit(1)
  return row !== undefined
}

function origin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
}

function link(path: string, locale: Locale): string {
  return `${origin()}${getPathname({ href: path, locale })}`
}

function formatDay(day: string | null, locale: Locale): string {
  if (!day) return '-'
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return day
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

function formatTime(time: string | null): string {
  return time ? time.slice(0, 5) : '-'
}

interface Recipient {
  userId: string | null
  phone: string | null
  consent: boolean
  /** The person opted out (STOP). Blocks every automation, transactional too. */
  optedOut?: boolean
  locale: Locale
  name: string
}

async function queueMessage(
  settings: WhatsappSettings,
  key: AutomationKey,
  dedupeKey: string,
  recipient: Recipient,
  vars: Record<string, string>,
  orderId: string | null,
): Promise<void> {
  const to = toWhatsappNumber(recipient.phone)
  const skipReason = skipReasonFor(key, recipient, to)
  const body = renderText(automationText(settings, key, recipient.locale), vars)
  const [row] = await db
    .insert(whatsappMessages)
    .values({
      automation: key,
      dedupeKey: dedupeKey.slice(0, 160),
      orderId,
      userId: recipient.userId,
      toPhone: to,
      locale: recipient.locale,
      vars,
      body,
      status: skipReason === null ? 'queued' : 'skipped',
      error: skipReason,
    })
    .onConflictDoNothing({ target: whatsappMessages.dedupeKey })
    .returning({ id: whatsappMessages.id })
  if (row && skipReason === null) {
    const { enqueueWaAuto } = await import('@/worker/queues')
    await enqueueWaAuto({ messageId: row.id })
  }
}

/**
 * Isnad: one message to a supplier about a booking (`supplier_*`). The
 * supplier's channel in Studio is the switch, so only the master switch is
 * checked here; a supplier is a business partner (no marketing consent).
 * Returns false when it was not queued (WhatsApp off, no number, a repeat).
 */
export async function queueSupplierWhatsapp(input: {
  key: Extract<AutomationKey, 'supplier_new_booking' | 'supplier_reminder' | 'supplier_cancelled'>
  dedupeKey: string
  phone: string | null
  locale: Locale
  vars: Record<string, string>
  orderId: string | null
}): Promise<boolean> {
  const settings = await readWhatsappSettings()
  if (!settings.enabled) return false
  if (toWhatsappNumber(input.phone) === null) return false
  await queueMessage(
    settings,
    input.key,
    input.dedupeKey,
    { userId: null, phone: input.phone, consent: true, locale: input.locale, name: '' },
    input.vars,
    input.orderId,
  )
  return true
}

/* ---------------- Order-based triggers ---------------- */

async function loadOrder(orderId: string) {
  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      userId: orders.userId,
      totalMinor: orders.totalMinor,
      currency: orders.presentmentCurrency,
      invoiceNumber: orders.invoiceNumber,
      snapshot: orders.customerSnapshot,
      userPhone: users.phone,
      userName: users.name,
      userLocale: users.locale,
      userOptIn: users.whatsappOptIn,
      userOptedOutAt: users.whatsappOptedOutAt,
    })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.id, orderId))
    .limit(1)
  return row ?? null
}

type LoadedOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>

function orderRecipient(order: LoadedOrder): Recipient {
  const snap = order.snapshot
  return {
    userId: order.userId,
    phone: snap?.phone || order.userPhone || null,
    consent: snap?.whatsappConsent === true || order.userOptIn === true,
    optedOut: order.userOptedOutAt !== null,
    locale: messageLocale(snap?.locale ?? order.userLocale),
    name: (snap?.name || order.userName || '').trim(),
  }
}

export interface OrderTriggerOptions {
  /** One order item (booking/driver confirmation, a cancelled line). */
  itemId?: string | null
  /** Extra part of the dedupe key (e.g. a payment attempt). */
  suffix?: string
}

/**
 * Send one order automation. For `booking_confirmed` without an item, each
 * bookable line of the order gets its own message (a driver line gets
 * `driver_confirmed`); per-item keys keep a later item-level call silent.
 */
export async function triggerOrderAutomation(
  key: AutomationKey,
  orderId: string,
  options: OrderTriggerOptions = {},
): Promise<void> {
  try {
    const settings = await readWhatsappSettings()
    if (!settings.enabled) return
    const order = await loadOrder(orderId)
    if (!order) return
    const recipient = orderRecipient(order)
    const { locale } = recipient
    const orderLink = link(`/checkout/confirmation/${order.orderNumber}`, locale)
    const base = { name: recipient.name || '-', order: order.orderNumber, link: orderLink }

    if (
      key === 'booking_confirmed' ||
      key === 'driver_confirmed' ||
      key === 'itinerary_purchased'
    ) {
      const items = await db
        .select()
        .from(orderItems)
        .where(
          options.itemId
            ? and(eq(orderItems.orderId, orderId), eq(orderItems.id, options.itemId))
            : eq(orderItems.orderId, orderId),
        )
      for (const item of items) {
        if (item.parentItemId !== null) continue
        let itemKey: AutomationKey | null = null
        if (key === 'itinerary_purchased') {
          itemKey = item.kind === 'itinerary' ? 'itinerary_purchased' : null
        } else if (item.kind === 'driver') itemKey = 'driver_confirmed'
        else if (item.kind === 'activity' || item.kind === 'package') itemKey = 'booking_confirmed'
        if (itemKey === null || !isAutomationOn(settings, itemKey)) continue
        const activity = pick(item.nameSnapshot, locale)
        const vars: Record<string, string> = {
          ...base,
          activity,
          itinerary: activity,
          date: formatDay(item.travelDate, locale),
          time: formatTime(item.travelTime),
          people: String(item.guests ?? item.quantity),
          vehicle: activity,
          link: itemKey === 'itinerary_purchased' ? link('/account/schedules', locale) : orderLink,
        }
        // A suffix (an explicit resend) makes a new message; without one the key
        // is the item's own, so every trigger for the same line sends once.
        const itemDedupe = options.suffix
          ? `${itemKey}:${item.id}:${options.suffix}`
          : `${itemKey}:${item.id}`
        await queueMessage(settings, itemKey, itemDedupe, recipient, vars, orderId)
      }
      return
    }

    // The payment message goes out as `payment_success` or, with the invoice
    // PDF, as `payment_invoice` — one row either way (decided at delivery).
    const on =
      key === 'payment_success'
        ? isAutomationOn(settings, 'payment_success') || isAutomationOn(settings, 'payment_invoice')
        : isAutomationOn(settings, key)
    if (!on) return
    const vars: Record<string, string> = {
      ...base,
      amount: formatMoneyPlain(order.totalMinor, order.currency, locale),
      ...(key === 'payment_success' ? { invoice: order.invoiceNumber ?? '' } : {}),
    }
    const dedupe = [key, orderId, options.itemId ?? '', options.suffix ?? '']
      .filter((part) => part !== '')
      .join(':')
    await queueMessage(settings, key, dedupe, recipient, vars, orderId)
  } catch (error) {
    console.error('[whatsapp] trigger failed', { key, orderId, error })
  }
}

/** Custom itinerary marked ready (Studio → Leads, status «completed»). */
export async function triggerCustomItineraryReady(requestId: string): Promise<void> {
  try {
    const settings = await readWhatsappSettings()
    if (!isAutomationOn(settings, 'custom_itinerary_ready')) return
    const [row] = await db
      .select({
        name: customTripRequests.name,
        phone: customTripRequests.phone,
        userId: customTripRequests.userId,
        userPhone: users.phone,
        userLocale: users.locale,
        optIn: users.whatsappOptIn,
        optedOutAt: users.whatsappOptedOutAt,
      })
      .from(customTripRequests)
      .leftJoin(users, eq(users.id, customTripRequests.userId))
      .where(eq(customTripRequests.id, requestId))
      .limit(1)
    if (!row) return
    const locale = messageLocale(row.userLocale)
    const recipient: Recipient = {
      userId: row.userId,
      phone: row.phone || row.userPhone,
      consent: row.optIn === true,
      optedOut: row.optedOutAt !== null,
      locale,
      name: row.name ?? '',
    }
    await queueMessage(
      settings,
      'custom_itinerary_ready',
      `custom_itinerary_ready:${requestId}`,
      recipient,
      { name: recipient.name || '-', link: link('/account/schedules', locale) },
      null,
    )
  } catch (error) {
    console.error('[whatsapp] custom ready trigger failed', { requestId, error })
  }
}

/* ---------------- The send job ---------------- */

export async function sendWithSettings(
  settings: WhatsappSettings,
  message: OutgoingMessage,
): Promise<{ provider: string; result: SendResult }> {
  const creds = await resolveCredentials(settings)
  const provider = createProvider(creds)
  return { provider: provider.name, result: await provider.send(message) }
}

/* ---------------- The payment message (with the invoice PDF) ---------------- */

/**
 * The payment message is ONE row (`payment_success:<order>`), sent one of two
 * ways — never both:
 *
 *  - `payment_invoice` (template with a DOCUMENT header) carrying the invoice
 *    PDF, when that automation is on, has an approved template for the
 *    customer's language, and the PDF is ready within `INVOICE_WAIT_MS` of
 *    the payment and is at most 5 MB;
 *  - otherwise `payment_success` (no header), the fallback — a template with a
 *    document header cannot be sent without the document.
 *
 * While the PDF is being rendered the job re-queues itself every
 * `INVOICE_POLL_SECONDS`. Pure.
 */
export type PaymentPlan =
  | { kind: 'invoice' }
  | { kind: 'wait'; afterSeconds: number }
  | { kind: 'plain'; reason: string }
  | { kind: 'skip'; reason: string }

export function planPaymentMessage(input: {
  /** `payment_invoice` on and an approved template for this language. */
  invoiceUsable: boolean
  /** `payment_success` on. */
  plainOn: boolean
  /** Where the invoice stands (null when not usable). */
  step: InvoiceStep | null
}): PaymentPlan {
  const fallback = (reason: string): PaymentPlan =>
    input.plainOn
      ? { kind: 'plain', reason }
      : { kind: 'skip', reason: `payment_success_off:${reason}` }
  if (!input.invoiceUsable || input.step === null) return fallback('invoice_off')
  switch (input.step.action) {
    case 'attach':
      return { kind: 'invoice' }
    case 'wait':
      return { kind: 'wait', afterSeconds: input.step.afterSeconds }
    case 'without':
      return fallback(input.step.reason)
  }
}

export interface DeliveryHooks {
  /** Run this message's job again later (the worker's own boss). */
  requeue?: (messageId: string, afterSeconds: number) => Promise<string | null>
  /** Make sure the order's invoice render is queued. */
  renderInvoice?: (orderId: string) => Promise<unknown>
  now?: () => Date
}

interface PreparedSend {
  key: AutomationKey
  text: string
  template: string | null
  params: string[]
  buttonParams?: string[]
  document: OutgoingDocument | null
  image?: OutgoingImage | null
}

/**
 * The parameters for this language's template: the rich layout (image header,
 * body in `RICH` order, the link as the URL button) when Studio says so,
 * otherwise the plain values as before.
 */
export async function templateParts(
  settings: WhatsappSettings,
  key: AutomationKey,
  locale: Locale,
  vars: Record<string, string>,
): Promise<Pick<PreparedSend, 'params' | 'buttonParams' | 'image'>> {
  const spec = RICH[key]
  if (!spec || !automationRich(settings, key, locale)) {
    return { params: templateValues(key, vars), buttonParams: [], image: null }
  }
  const suffix = spec.button ? richButtonSuffix(vars.link) : null
  const override = automationSetting(settings, key).image
  const image = spec.image === null ? null : await loadHeaderImage(override || spec.image)
  return {
    params: richValues(key, vars),
    buttonParams: spec.button ? [suffix ?? ''] : [],
    image,
  }
}

type Row = typeof whatsappMessages.$inferSelect

/** The payment row: what to send now, or null when it waits / is skipped. */
async function preparePaymentMessage(
  row: Row,
  settings: WhatsappSettings,
  locale: Locale,
  hooks: DeliveryHooks,
): Promise<PreparedSend | null> {
  const now = hooks.now?.() ?? new Date()
  const invoiceTemplate = automationTemplate(settings, 'payment_invoice', locale)
  const invoiceUsable =
    row.orderId !== null && isAutomationOn(settings, 'payment_invoice') && invoiceTemplate !== null
  const state = invoiceUsable && row.orderId ? await readInvoiceState(row.orderId) : null
  let plan = planPaymentMessage({
    invoiceUsable,
    plainOn: isAutomationOn(settings, 'payment_success'),
    step:
      state === null ? null : invoiceStep(state, row.createdAt, now, WHATSAPP_DOCUMENT_MAX_BYTES),
  })

  let file: InvoiceFile | null = null
  if (plan.kind === 'invoice' && row.orderId) {
    file = await loadInvoiceFile(row.orderId, WHATSAPP_DOCUMENT_MAX_BYTES)
    if (file === null) {
      // Recorded as rendered but not readable (storage hiccup, or over 5 MB).
      plan =
        now.getTime() - row.createdAt.getTime() < INVOICE_WAIT_MS
          ? { kind: 'wait', afterSeconds: INVOICE_POLL_SECONDS }
          : planPaymentMessage({
              invoiceUsable: false,
              plainOn: isAutomationOn(settings, 'payment_success'),
              step: null,
            })
    }
  }

  if (plan.kind === 'wait' && row.orderId) {
    await ensureInvoiceRender(row.orderId, hooks.renderInvoice)
    // Keep the stale-row sweep away from a row that is only waiting.
    await db
      .update(whatsappMessages)
      .set({ updatedAt: new Date() })
      .where(eq(whatsappMessages.id, row.id))
    const requeue =
      hooks.requeue ??
      (async (messageId: string, afterSeconds: number) => {
        const { enqueueWaAuto } = await import('@/worker/queues')
        return enqueueWaAuto({ messageId }, { startAfterSeconds: afterSeconds })
      })
    const job = await requeue(row.id, plan.afterSeconds)
    // No follow-up job: let pg-boss retry this one rather than lose the message.
    if (job === null) throw new Error('WhatsApp payment message: could not re-queue the wait')
    return null
  }

  if (plan.kind === 'skip') {
    await db
      .update(whatsappMessages)
      .set({ status: 'skipped', error: plan.reason.slice(0, 500), updatedAt: new Date() })
      .where(eq(whatsappMessages.id, row.id))
    return null
  }

  if (plan.kind === 'invoice' && file !== null) {
    const vars = { ...row.vars, invoice: file.invoiceNumber }
    return {
      key: 'payment_invoice',
      text: renderText(automationText(settings, 'payment_invoice', locale), vars),
      template: invoiceTemplate,
      ...(await templateParts(settings, 'payment_invoice', locale, vars)),
      document: { bytes: file.bytes, filename: file.filename },
    }
  }

  if (plan.kind === 'plain' && plan.reason !== 'invoice_off') {
    console.info('[whatsapp] payment message sent without the invoice', {
      messageId: row.id,
      orderId: row.orderId,
      reason: plan.reason,
    })
  }
  return {
    key: 'payment_success',
    text: row.body ?? '',
    template: automationTemplate(settings, 'payment_success', locale),
    ...(await templateParts(settings, 'payment_success', locale, row.vars)),
    document: null,
  }
}

/** pg-boss `whatsapp.auto`. Throws only for a retryable provider failure. */
export async function deliverWhatsappMessage(
  messageId: string,
  hooks: DeliveryHooks = {},
): Promise<void> {
  const [row] = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.id, messageId))
    .limit(1)
  if (!row || row.status !== 'queued' || row.toPhone === null) return
  const settings = await readWhatsappSettings()
  const key = row.automation as AutomationKey
  if (!settings.enabled) {
    await db
      .update(whatsappMessages)
      .set({ status: 'skipped', error: 'disabled', updatedAt: new Date() })
      .where(eq(whatsappMessages.id, row.id))
    return
  }
  const locale = messageLocale(row.locale)
  const prepared: PreparedSend | null =
    key === 'payment_success' || key === 'payment_invoice'
      ? await preparePaymentMessage(row, settings, locale, hooks)
      : {
          key,
          text: row.body ?? '',
          template: automationTemplate(settings, key, locale),
          ...(await templateParts(settings, key, locale, row.vars)),
          document: null,
        }
  if (prepared === null) return
  const attempts = row.attempts + 1
  const { provider, result } = await sendWithSettings(settings, {
    to: row.toPhone,
    text: prepared.text,
    locale,
    template: prepared.template,
    params: prepared.params,
    buttonParams: prepared.buttonParams ?? [],
    document: prepared.document,
    image: prepared.image ?? null,
  })
  if (result.ok) {
    await db
      .update(whatsappMessages)
      .set({
        status: 'sent',
        // The log shows which of the two payment messages went out.
        automation: prepared.key,
        body: prepared.text,
        provider,
        providerMessageId: result.messageId,
        error: null,
        attempts,
        sentAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(whatsappMessages.id, row.id))
    return
  }
  const retry = result.retryable && attempts < MAX_ATTEMPTS
  await db
    .update(whatsappMessages)
    .set({
      status: retry ? 'queued' : 'failed',
      provider,
      error: result.error.slice(0, 500),
      attempts,
      updatedAt: new Date(),
    })
    .where(eq(whatsappMessages.id, row.id))
  if (retry) throw new Error(`WhatsApp send failed (will retry): ${result.error}`)
}

/** Studio «retry»: back to the queue. */
export async function retryWhatsappMessage(messageId: string): Promise<boolean> {
  const rows = await db
    .update(whatsappMessages)
    .set({ status: 'queued', error: null, updatedAt: new Date() })
    .where(
      and(
        eq(whatsappMessages.id, messageId),
        inArray(whatsappMessages.status, ['failed', 'queued']),
        sql`${whatsappMessages.toPhone} is not null`,
      ),
    )
    .returning({ id: whatsappMessages.id })
  if (rows.length === 0) return false
  const { enqueueWaAuto } = await import('@/worker/queues')
  await enqueueWaAuto({ messageId })
  return true
}

/* ---------------- The sweep (every 10 minutes) ---------------- */

const START = sql`((oi.travel_date + coalesce(oi.travel_time, time '09:00')) at time zone 'Asia/Makassar')`
const LAST_DAY = sql`coalesce(oi.end_date, oi.travel_date)`

async function rows<T>(query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await db.execute(query)
  return result as unknown as T[]
}

/**
 * Time-based automations, asked of the database each run (idempotent through
 * the dedupe keys). Windows are bounded, so the first run after enabling
 * does not message old bookings.
 */
export async function runWhatsappSweep(): Promise<Record<string, number>> {
  const settings = await readWhatsappSettings()
  const counts: Record<string, number> = {}
  if (!settings.enabled) return counts

  if (isAutomationOn(settings, 'trip_reminder')) {
    // 24 hours before the start (not for a booking made less than an hour before).
    const due = await rows<{ id: string; order_id: string }>(sql`
      select oi.id, oi.order_id from order_items oi join orders o on o.id = oi.order_id
      where oi.parent_item_id is null and oi.kind in ('activity','package','driver')
        and oi.booking_status in ('confirmed','sent_to_provider')
        and o.status not in ('cancelled','refunded','pending')
        and oi.travel_date is not null
        and ${START} > now() + interval '1 hour' and ${START} <= now() + interval '24 hours'
        and not exists (select 1 from whatsapp_messages w where w.dedupe_key = 'trip_reminder:' || oi.id::text)
      limit 200`)
    for (const item of due) await triggerItemTimed('trip_reminder', item.order_id, item.id)
    counts.trip_reminder = due.length
  }

  for (const key of ['trip_thanks', 'review_request'] as const) {
    if (!isAutomationOn(settings, key)) continue
    // Once per order, after its LAST trip day (owner, Dec 2026: a trip with
    // activities on several days gets one thanks and one review request, not
    // one per day). Thanks: that evening, 20:00 Bali. Review: next day, 11:00.
    const at = (day: ReturnType<typeof sql>) =>
      key === 'trip_thanks'
        ? sql`((${day} + time '20:00') at time zone 'Asia/Makassar')`
        : sql`(((${day} + 1) + time '11:00') at time zone 'Asia/Makassar')`
    const due = await rows<{ id: string; order_id: string }>(sql`
      with eligible as (
        select oi.id, oi.order_id, ${LAST_DAY} as last_day
        from order_items oi join orders o on o.id = oi.order_id
        where oi.parent_item_id is null and oi.kind in ('activity','package','driver')
          and oi.booking_status not in ('cancelled','failed','cancel_requested')
          and o.status not in ('cancelled','refunded','pending')
          and oi.travel_date is not null
      ), trip as (
        select order_id, max(last_day) as last_day from eligible group by order_id
      )
      select distinct on (t.order_id) e.id, t.order_id
      from trip t join eligible e on e.order_id = t.order_id and e.last_day = t.last_day
      where now() >= ${at(sql`t.last_day`)} and now() < ${at(sql`t.last_day`)} + interval '12 hours'
        and not exists (select 1 from whatsapp_messages w
          where w.dedupe_key like ${key}::text || ':' || t.order_id::text || ':%')
      order by t.order_id, e.id
      limit 200`)
    for (const item of due) await triggerItemTimed(key, item.order_id, item.id)
    counts[key] = due.length
  }

  if (isAutomationOn(settings, 'payment_incomplete')) {
    const minutes = settings.incompleteAfterMinutes
    const due = await rows<{ id: string }>(sql`
      select o.id from orders o
      where o.status = 'pending'
        and o.created_at <= now() - make_interval(mins => ${minutes})
        and o.created_at > now() - interval '24 hours'
        and not exists (select 1 from whatsapp_messages w where w.order_id = o.id
          and w.automation in ('payment_incomplete','payment_failed','payment_success','payment_invoice'))
        -- A bank transfer whose receipt is in (owner, 18 Dec 2026) is not unpaid.
        and not exists (select 1 from payments p where p.order_id = o.id
          and p.method = 'bank_transfer' and p.status = 'processing')
      limit 200`)
    for (const order of due) await triggerOrderAutomation('payment_incomplete', order.id)
    counts.payment_incomplete = due.length
  }

  if (isAutomationOn(settings, 'payment_offer')) {
    // «خصم إكمال الحجز»: an unpaid checkout (still pending, or cancelled by the
    // expiry sweep — never one staff cancelled) a day old, with no code on it,
    // whose customer has not paid for another order since. Once per order;
    // `triggerPaymentOffer` keeps it to once per customer.
    const after = settings.offerAfterHours
    const due = await rows<{ id: string }>(sql`
      select o.id from orders o
      where (o.status = 'pending' or (o.status = 'cancelled' and exists (
          select 1 from audit_log a where a.entity_id = o.id and a.action = 'order.expired')))
        and coalesce(o.placed_at, o.created_at) <= now() - make_interval(hours => ${after})
        and coalesce(o.placed_at, o.created_at) > now() - make_interval(hours => ${after + 24})
        and o.coupon_id is null and o.total_minor > 0
        and not exists (select 1 from payments p where p.order_id = o.id
          and p.status in ('succeeded','processing'))
        and not exists (select 1 from orders o2 where o2.id <> o.id
          and o2.status not in ('pending','cancelled')
          and o2.created_at > o.created_at
          and ((o.user_id is not null and o2.user_id = o.user_id)
            or (o.customer_snapshot->>'email' is not null
              and o2.customer_snapshot->>'email' = o.customer_snapshot->>'email')))
        and not exists (select 1 from whatsapp_messages w
          where w.dedupe_key = 'payment_offer:' || o.id::text)
      limit 100`)
    for (const order of due) await triggerPaymentOffer(order.id, settings)
    counts.payment_offer = due.length
  }

  // Lost enqueues (queue briefly down): put stale queued rows back.
  const stale = await db
    .select({ id: whatsappMessages.id })
    .from(whatsappMessages)
    .where(
      and(
        eq(whatsappMessages.status, 'queued'),
        lt(whatsappMessages.updatedAt, new Date(Date.now() - 2 * 60 * 60 * 1000)),
        lt(whatsappMessages.attempts, MAX_ATTEMPTS),
        sql`${whatsappMessages.toPhone} is not null`,
      ),
    )
    .limit(100)
  if (stale.length > 0) {
    const { enqueueWaAuto } = await import('@/worker/queues')
    for (const row of stale) {
      await db
        .update(whatsappMessages)
        .set({ updatedAt: new Date() })
        .where(eq(whatsappMessages.id, row.id))
      await enqueueWaAuto({ messageId: row.id })
    }
  }
  counts.requeued = stale.length
  return counts
}

/**
 * One «خصم إكمال الحجز» message. The code is made only when the message will
 * really go out (consent, a number, no STOP, no offer to this person in the
 * last 30 days); otherwise the row is written as skipped so the sweep moves on.
 */
async function triggerPaymentOffer(orderId: string, settings: WhatsappSettings): Promise<void> {
  try {
    const order = await loadOrder(orderId)
    if (!order) return
    const recipient = orderRecipient(order)
    const { locale } = recipient
    const to = toWhatsappNumber(recipient.phone)
    const dedupeKey = `payment_offer:${order.id}`
    const vars: Record<string, string> = {
      name: recipient.name || '-',
      order: order.orderNumber,
      percent: String(settings.offerPercent),
      code: '-',
      hours: String(settings.offerValidHours),
      link: link(`/checkout/resume/${offerToken(order.id)}`, locale),
    }
    const recent =
      to === null && recipient.userId === null
        ? []
        : await db
            .select({ id: whatsappMessages.id })
            .from(whatsappMessages)
            .where(
              and(
                eq(whatsappMessages.automation, 'payment_offer'),
                eq(whatsappMessages.status, 'sent'),
                sql`${whatsappMessages.createdAt} > now() - interval '30 days'`,
                or(
                  to === null ? undefined : eq(whatsappMessages.toPhone, to),
                  recipient.userId === null
                    ? undefined
                    : eq(whatsappMessages.userId, recipient.userId),
                ),
              ),
            )
            .limit(1)
    if (recent.length > 0 || skipReasonFor('payment_offer', recipient, to) !== null) {
      // Written as skipped (the recipient's real reason, or no consent for a
      // repeat), so it is visible in Studio and never retried.
      await queueMessage(
        settings,
        'payment_offer',
        dedupeKey,
        recent.length > 0 ? { ...recipient, consent: false } : recipient,
        vars,
        order.id,
      )
      return
    }
    const coupon = await createOfferCoupon(
      order.orderNumber,
      settings.offerPercent,
      settings.offerValidHours,
    )
    if (!coupon) return
    await queueMessage(
      settings,
      'payment_offer',
      dedupeKey,
      recipient,
      { ...vars, code: coupon.code },
      order.id,
    )
  } catch (error) {
    console.error('[whatsapp] payment offer failed', { orderId, error })
  }
}

async function triggerItemTimed(
  key: 'trip_reminder' | 'trip_thanks' | 'review_request',
  orderId: string,
  itemId: string,
): Promise<void> {
  try {
    const settings = await readWhatsappSettings()
    const order = await loadOrder(orderId)
    const [item] = await db.select().from(orderItems).where(eq(orderItems.id, itemId)).limit(1)
    if (!order || !item) return
    const recipient = orderRecipient(order)
    const { locale } = recipient
    const lastDay = item.endDate ?? item.travelDate ?? ''
    const vars: Record<string, string> = {
      name: recipient.name || '-',
      order: order.orderNumber,
      activity: pick(item.nameSnapshot, locale),
      date: formatDay(item.travelDate, locale),
      time: formatTime(item.travelTime ?? '09:00'),
      link:
        key === 'review_request'
          ? link('/account/reviews', locale)
          : link(`/checkout/confirmation/${order.orderNumber}`, locale),
    }
    const dedupe = key === 'trip_reminder' ? `${key}:${item.id}` : `${key}:${orderId}:${lastDay}`
    await queueMessage(settings, key, dedupe, recipient, vars, orderId)
  } catch (error) {
    console.error('[whatsapp] timed trigger failed', { key, orderId, error })
  }
}

/* ---------------- Lead capture (not tied to an order) ---------------- */

/**
 * The «first booking» code and the abandoned-cart reminder. Same rules as
 * every automation: master switch + this automation on, consent, a number
 * with a country code, and one message per `dedupeKey`. Never throws.
 */
export async function triggerContactAutomation(
  key: 'lead_offer_code' | 'cart_reminder',
  dedupeKey: string,
  recipient: {
    userId: string | null
    phone: string | null
    consent: boolean
    locale: Locale
    name: string
  },
  vars: Record<string, string>,
): Promise<boolean> {
  try {
    const settings = await readWhatsappSettings()
    if (!isAutomationOn(settings, key)) return false
    // A number that replied STOP gets nothing, whatever the lead row says.
    const optedOut = await isOptedOut(recipient.phone, recipient.userId)
    await queueMessage(settings, key, dedupeKey, { ...recipient, optedOut }, vars, null)
    return recipient.consent && !optedOut
  } catch (error) {
    console.error('[whatsapp] contact trigger failed', { key, error })
    return false
  }
}
