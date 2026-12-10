/**
 * Everything a supplier reads — the e-mail and the private pages — in English
 * or Indonesian (the supplier's `language`). Bali companies, drivers and
 * photographers; never Arabic. Pure.
 */

import type { PartnerLanguage } from './channels'

const EN = {
  brand: 'Bali Trips',
  new_subject: 'New booking {ref} — please accept or decline',
  new_heading: 'New booking waiting for you',
  new_intro: 'A traveller booked a service you run. Please accept or decline it by {due}.',
  reminder_subject: 'Reminder: booking {ref} tomorrow',
  reminder_heading: 'Booking tomorrow',
  reminder_intro: 'A reminder of the booking you accepted for tomorrow.',
  cancelled_subject: 'Booking {ref} is cancelled',
  cancelled_heading: 'This booking is cancelled',
  cancelled_intro: 'The traveller cancelled. Please do not run this booking.',
  open: 'Open the booking',
  all_bookings: 'All your bookings',
  footer: 'Sent by Bali Trips to its partner. Do not share this link: it opens your bookings.',
  ref: 'Booking',
  service: 'Service',
  date: 'Date',
  time: 'Time',
  people: 'People',
  adults: 'adults',
  children: 'children',
  child: 'child',
  infants: 'infants',
  pickup: 'Pick-up',
  car: 'Car',
  hours: 'hours',
  notes: 'Notes',
  customer: 'Customer',
  phone: 'Phone',
  customer_hidden: 'The customer’s name and phone show after you accept.',
  status_waiting: 'Waiting for your answer',
  status_accepted: 'Accepted',
  status_declined: 'Declined',
  status_done: 'Done',
  status_cancelled: 'Cancelled',
  status_moved: 'No longer yours',
  answer_by: 'Answer by {due}',
  your_ref: 'Your confirmation number (optional)',
  pickup_time: 'Pick-up time (optional)',
  note_for_us: 'Note (optional)',
  accept: 'Accept the booking',
  decline: 'Decline',
  decline_reason: 'Why? (e.g. fully booked)',
  mark_done: 'Mark as done',
  accepted_ok: 'Thank you — the booking is accepted and the traveller is told.',
  declined_ok: 'Thank you — we will arrange it another way.',
  done_ok: 'Marked as done. Thank you!',
  too_late: 'This booking was already answered or handed to someone else.',
  not_found: 'This link does not open a booking. It may have expired — ask Bali Trips.',
  portal_title: 'Your Bali Trips bookings',
  portal_waiting: 'Waiting for your answer',
  portal_upcoming: 'Upcoming',
  portal_past: 'Done and past',
  portal_empty: 'Nothing here yet.',
} as const

export type PartnerKey = keyof typeof EN

const ID: Record<PartnerKey, string> = {
  brand: 'Bali Trips',
  new_subject: 'Pesanan baru {ref} — mohon terima atau tolak',
  new_heading: 'Pesanan baru menunggu Anda',
  new_intro: 'Seorang wisatawan memesan layanan Anda. Mohon terima atau tolak sebelum {due}.',
  reminder_subject: 'Pengingat: pesanan {ref} besok',
  reminder_heading: 'Pesanan besok',
  reminder_intro: 'Pengingat untuk pesanan yang Anda terima untuk besok.',
  cancelled_subject: 'Pesanan {ref} dibatalkan',
  cancelled_heading: 'Pesanan ini dibatalkan',
  cancelled_intro: 'Wisatawan membatalkan. Mohon jangan jalankan pesanan ini.',
  open: 'Buka pesanan',
  all_bookings: 'Semua pesanan Anda',
  footer:
    'Dikirim oleh Bali Trips untuk mitranya. Jangan bagikan tautan ini: tautan ini membuka pesanan Anda.',
  ref: 'Pesanan',
  service: 'Layanan',
  date: 'Tanggal',
  time: 'Waktu',
  people: 'Orang',
  adults: 'dewasa',
  children: 'anak',
  child: 'anak',
  infants: 'bayi',
  pickup: 'Penjemputan',
  car: 'Mobil',
  hours: 'jam',
  notes: 'Catatan',
  customer: 'Pelanggan',
  phone: 'Telepon',
  customer_hidden: 'Nama dan telepon pelanggan tampil setelah Anda menerima.',
  status_waiting: 'Menunggu jawaban Anda',
  status_accepted: 'Diterima',
  status_declined: 'Ditolak',
  status_done: 'Selesai',
  status_cancelled: 'Dibatalkan',
  status_moved: 'Bukan lagi milik Anda',
  answer_by: 'Jawab sebelum {due}',
  your_ref: 'Nomor konfirmasi Anda (opsional)',
  pickup_time: 'Waktu jemput (opsional)',
  note_for_us: 'Catatan (opsional)',
  accept: 'Terima pesanan',
  decline: 'Tolak',
  decline_reason: 'Alasannya? (mis. penuh)',
  mark_done: 'Tandai selesai',
  accepted_ok: 'Terima kasih — pesanan diterima dan wisatawan sudah diberi tahu.',
  declined_ok: 'Terima kasih — kami akan mengaturnya dengan cara lain.',
  done_ok: 'Ditandai selesai. Terima kasih!',
  too_late: 'Pesanan ini sudah dijawab atau dialihkan ke pihak lain.',
  not_found: 'Tautan ini tidak membuka pesanan. Mungkin sudah kedaluwarsa — tanyakan Bali Trips.',
  portal_title: 'Pesanan Bali Trips Anda',
  portal_waiting: 'Menunggu jawaban Anda',
  portal_upcoming: 'Mendatang',
  portal_past: 'Selesai dan lampau',
  portal_empty: 'Belum ada apa-apa.',
}

export function partnerText(
  language: PartnerLanguage,
  key: PartnerKey,
  vars: Record<string, string> = {},
): string {
  const template = language === 'id' ? ID[key] : EN[key]
  return template.replace(/\{(\w+)\}/g, (all, name: string) => vars[name] ?? all)
}

/** «Fri 18 Dec 2026» in the supplier's language. */
export function partnerDate(day: string | null, language: PartnerLanguage): string {
  if (!day) return '—'
  return new Intl.DateTimeFormat(language === 'id' ? 'id-ID' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))
}

/** A moment in Bali time, «Fri 18 Dec, 14:30». */
export function partnerMoment(at: Date | null, language: PartnerLanguage): string {
  if (!at) return '—'
  return new Intl.DateTimeFormat(language === 'id' ? 'id-ID' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar',
  }).format(at)
}
