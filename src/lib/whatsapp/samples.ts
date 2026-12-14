/**
 * Sample data for trying the automated WhatsApp messages from Studio
 * (Studio → واتساب → تجربة الرسائل التلقائية): every variable of every
 * automation filled with a plausible value in the chosen language, so a
 * template can be sent as a customer would receive it. Nothing here is a real
 * order, price or code.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Locale } from '@/i18n/config'
import { shareUrl } from '@/lib/seo/site-origin'

import type { AutomationKey } from './automations'
import type { OutgoingDocument } from './providers'

type Words = Record<Locale, string>

const W = {
  name: { ar: 'زياد', en: 'Ziad', id: 'Ziad' },
  activity: {
    ar: 'جولة أوبود ومدرجات الأرز',
    en: 'Ubud and rice terraces tour',
    id: 'Tur Ubud dan sawah terasering',
  },
  date: { ar: '15 يناير 2027', en: '15 January 2027', id: '15 Januari 2027' },
  people: { ar: '2', en: '2', id: '2' },
  vehicle: { ar: 'سيارة 7 ركاب', en: '7-seat car', id: 'Mobil 7 kursi' },
  itinerary: { ar: 'بالي في 8 أيام', en: 'Bali in 8 days', id: 'Bali 8 hari' },
  pickup: { ar: 'فندق في سيمينياك', en: 'Hotel in Seminyak', id: 'Hotel di Seminyak' },
  due: { ar: '13 يناير 18:00', en: '13 January 18:00', id: '13 Januari 18:00' },
  amount: { ar: '⃁ 1,395', en: '⃁ 1,395', id: '⃁ 1,395' },
} satisfies Record<string, Words>

/** The variables for `key` in `locale`. */
export function sampleVars(key: AutomationKey, locale: Locale): Record<string, string> {
  const pick = (w: Words) => w[locale]
  const link = (path: string) => shareUrl(`/${locale}${path}`)
  const common = {
    name: pick(W.name),
    order: 'BT-1042',
    activity: pick(W.activity),
    date: pick(W.date),
    time: '08:00',
    people: pick(W.people),
    amount: pick(W.amount),
    invoice: 'INV-26-042',
    vehicle: pick(W.vehicle),
    itinerary: pick(W.itinerary),
    code: key === 'lead_offer_code' ? 'BALI10' : key === 'payment_offer' ? 'BTK7M2QX' : '482913',
    percent: key === 'payment_offer' ? '5' : '10',
    hours: '48',
    ref: 'BK-2042',
    service: pick(W.activity),
    pickup: pick(W.pickup),
    due: pick(W.due),
  }
  const links: Partial<Record<AutomationKey, string>> = {
    order_received: link('/account/invoices'),
    booking_confirmed: link('/account/trip'),
    booking_cancelled: link('/account/invoices'),
    payment_incomplete: link('/cart'),
    payment_failed: link('/cart'),
    payment_offer: link('/checkout'),
    itinerary_purchased: link('/account/itineraries'),
    custom_itinerary_ready: link('/account/custom'),
    driver_confirmed: link('/account/trip'),
    trip_reminder: link('/account/trip'),
    review_request: link('/account/reviews'),
    lead_offer_code: link('/activities'),
    cart_reminder: link('/cart'),
    password_reset_link: link('/account'),
  }
  return { ...common, link: links[key] ?? link('') }
}

/**
 * A sample invoice PDF (the current design, sample data) for the invoice
 * message's document header — Studio has no PDF renderer, the worker does.
 */
export async function sampleInvoice(locale: Locale): Promise<OutgoingDocument | null> {
  try {
    const bytes = await readFile(
      join(process.cwd(), 'public', 'samples', `invoice-sample-${locale}.pdf`),
    )
    return { bytes: new Uint8Array(bytes), filename: 'INV-26-042.pdf' }
  } catch {
    return null
  }
}
