/**
 * WhatsApp automations — the catalogue from the client proposal
 * («نظام رسائل واتساب التلقائية», Oct 2026, phase one).
 *
 * One entry per automatic message. Each has:
 *  - the variables its text may use (`{name}`, `{order}`…), in the order they
 *    are passed to an approved provider template as {{1}}, {{2}}…;
 *  - a default text in Arabic, English and Indonesian (editable in Studio →
 *    WhatsApp; the defaults are the proposal's sample messages);
 *  - when it is sent (documentation for Studio; the wiring lives in
 *    `./dispatch.ts` and the sweep).
 *
 * Pure: no database, no clock — the tests and the Studio page import it.
 * The proposal's phase two (interactive service menu) is not built.
 */

import { locales, type Locale } from '@/i18n/config'

export const AUTOMATION_KEYS = [
  'order_received',
  'booking_confirmed',
  'booking_cancelled',
  'payment_success',
  'payment_invoice',
  'payment_incomplete',
  'payment_failed',
  'itinerary_purchased',
  'custom_itinerary_ready',
  'driver_confirmed',
  'trip_reminder',
  'trip_thanks',
  'review_request',
  'lead_offer_code',
  'cart_reminder',
  // Isnad (owner, Dec 2026): to the supplier that runs a booking, not the customer.
  'supplier_new_booking',
  'supplier_reminder',
  'supplier_cancelled',
  // Account security (owner, Dec 2026): sent at once, never queued or logged.
  'phone_otp',
  'password_reset_link',
] as const

export type AutomationKey = (typeof AUTOMATION_KEYS)[number]

export function isAutomationKey(value: string): value is AutomationKey {
  return (AUTOMATION_KEYS as readonly string[]).includes(value)
}

export type AutomationTexts = Record<Locale, string>

export interface AutomationSpec {
  /** Variables, in template-parameter order ({{1}} = first). */
  vars: readonly string[]
  /**
   * The variable that also fills the template's dynamic button — the
   * «copy code» button of an authentication template. WhatsApp counts it as a
   * parameter of its own: without it the send fails with #132000.
   */
  button?: string
  /** Default message per language. */
  defaults: AutomationTexts
}

export const AUTOMATIONS: Record<AutomationKey, AutomationSpec> = {
  order_received: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nشكرًا لاختيارك Bali Trips.\n\nتم استلام طلبك رقم #{order} بنجاح، وسيتم إشعارك فور تحديث حالته.\n\nتفاصيل الطلب: {link}',
      en: 'Hello {name},\nThank you for choosing Bali Trips.\n\nWe have received your order #{order} and will let you know as soon as its status changes.\n\nOrder details: {link}',
      id: 'Halo {name},\nTerima kasih telah memilih Bali Trips.\n\nPesanan Anda #{order} sudah kami terima. Kami akan mengabari Anda begitu statusnya berubah.\n\nDetail pesanan: {link}',
    },
  },
  booking_confirmed: {
    vars: ['name', 'activity', 'date', 'people', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nتم تأكيد حجزك بنجاح.\n\nالفعالية: {activity}\nالتاريخ: {date}\nعدد الأشخاص: {people}\n\nنتمنى لك تجربة رائعة مع Bali Trips.\nعرض الحجز: {link}',
      en: 'Hello {name},\nYour booking is confirmed.\n\nActivity: {activity}\nDate: {date}\nPeople: {people}\n\nWe wish you a wonderful experience with Bali Trips.\nView booking: {link}',
      id: 'Halo {name},\nPemesanan Anda sudah dikonfirmasi.\n\nAktivitas: {activity}\nTanggal: {date}\nJumlah orang: {people}\n\nSemoga pengalaman Anda bersama Bali Trips menyenangkan.\nLihat pemesanan: {link}',
    },
  },
  booking_cancelled: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nتم إلغاء حجزك رقم #{order}. يمكنك مراجعة تفاصيل الإلغاء من خلال حسابك.\n\nعرض التفاصيل: {link}',
      en: 'Hello {name},\nYour booking #{order} has been cancelled. You can review the cancellation details in your account.\n\nView details: {link}',
      id: 'Halo {name},\nPemesanan Anda #{order} telah dibatalkan. Detail pembatalan bisa Anda lihat di akun Anda.\n\nLihat detail: {link}',
    },
  },
  payment_success: {
    vars: ['name', 'amount', 'order'],
    defaults: {
      ar: 'مرحبًا {name}،\nتم استلام دفعتك بقيمة {amount} بنجاح للطلب #{order}.\n\nشكرًا لثقتك بمنصة Bali Trips.',
      en: 'Hello {name},\nWe have received your payment of {amount} for order #{order}.\n\nThank you for trusting Bali Trips.',
      id: 'Halo {name},\nPembayaran Anda sebesar {amount} untuk pesanan #{order} telah kami terima.\n\nTerima kasih atas kepercayaan Anda kepada Bali Trips.',
    },
  },
  /**
   * The payment message WITH the invoice PDF as the template's DOCUMENT
   * header. Not a second message: it replaces `payment_success` for the same
   * payment (one row, one dedupe key) when the PDF is ready in time — see
   * `deliverPaymentMessage` in ./dispatch.ts.
   */
  payment_invoice: {
    vars: ['name', 'amount', 'order', 'invoice'],
    defaults: {
      ar: 'مرحبًا {name}،\nتم استلام دفعتك بقيمة {amount} بنجاح للطلب #{order}.\n\nمرفق فاتورتك رقم {invoice}.\n\nشكرًا لثقتك بمنصة Bali Trips.',
      en: 'Hello {name},\nWe have received your payment of {amount} for order #{order}.\n\nYour invoice {invoice} is attached.\n\nThank you for trusting Bali Trips.',
      id: 'Halo {name},\nPembayaran Anda sebesar {amount} untuk pesanan #{order} telah kami terima.\n\nFaktur Anda {invoice} terlampir.\n\nTerima kasih atas kepercayaan Anda kepada Bali Trips.',
    },
  },
  payment_incomplete: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nعملية الدفع الخاصة بحجزك #{order} لم تكتمل بعد.\n\nيمكنك إتمام الدفع بأمان من خلال الرابط التالي:\n{link}',
      en: 'Hello {name},\nThe payment for your booking #{order} has not been completed yet.\n\nYou can complete it securely here:\n{link}',
      id: 'Halo {name},\nPembayaran untuk pemesanan Anda #{order} belum selesai.\n\nAnda dapat menyelesaikannya dengan aman di sini:\n{link}',
    },
  },
  payment_failed: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nتعذّر إتمام عملية الدفع الخاصة بطلبك #{order}.\n\nيمكنك إعادة المحاولة من خلال الرابط التالي:\n{link}',
      en: 'Hello {name},\nWe could not complete the payment for your order #{order}.\n\nYou can try again here:\n{link}',
      id: 'Halo {name},\nPembayaran untuk pesanan Anda #{order} tidak berhasil.\n\nAnda dapat mencoba lagi di sini:\n{link}',
    },
  },
  itinerary_purchased: {
    vars: ['name', 'itinerary', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nتم شراء جدولك السياحي «{itinerary}» بنجاح.\n\nيمكنك تحميل الملف والاحتفاظ به على هاتفك والرجوع إليه في أي وقت:\n{link}',
      en: 'Hello {name},\nYour travel itinerary “{itinerary}” is yours.\n\nDownload it, keep it on your phone and come back to it any time:\n{link}',
      id: 'Halo {name},\nItinerary perjalanan “{itinerary}” berhasil Anda beli.\n\nUnduh file-nya, simpan di ponsel, dan buka kapan saja:\n{link}',
    },
  },
  custom_itinerary_ready: {
    vars: ['name', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nيسعدنا إبلاغك بأن جدولك السياحي المخصص في بالي أصبح جاهزًا.\n\nيمكنك الاطلاع عليه وتحميله من خلال الرابط التالي:\n{link}',
      en: 'Hello {name},\nGood news: your custom Bali itinerary is ready.\n\nYou can view and download it here:\n{link}',
      id: 'Halo {name},\nKabar baik: itinerary Bali khusus Anda sudah siap.\n\nAnda dapat melihat dan mengunduhnya di sini:\n{link}',
    },
  },
  driver_confirmed: {
    vars: ['name', 'date', 'time', 'vehicle', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nتم تأكيد حجز السائق الخاص.\n\nالتاريخ: {date}\nوقت الاستلام: {time}\nالسيارة: {vehicle}\n\nتفاصيل الحجز متاحة في حسابك: {link}',
      en: 'Hello {name},\nYour private driver is confirmed.\n\nDate: {date}\nPick-up time: {time}\nVehicle: {vehicle}\n\nBooking details are in your account: {link}',
      id: 'Halo {name},\nSopir pribadi Anda sudah dikonfirmasi.\n\nTanggal: {date}\nWaktu penjemputan: {time}\nKendaraan: {vehicle}\n\nDetail pemesanan ada di akun Anda: {link}',
    },
  },
  trip_reminder: {
    vars: ['name', 'activity', 'date', 'time', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nنذكّرك بأن موعد رحلتك غدًا ({date}) الساعة {time}.\n\nالفعالية: {activity}\nعرض الحجز: {link}',
      en: 'Hello {name},\nA reminder that your trip is tomorrow ({date}) at {time}.\n\nActivity: {activity}\nView booking: {link}',
      id: 'Halo {name},\nSekadar mengingatkan, perjalanan Anda besok ({date}) pukul {time}.\n\nAktivitas: {activity}\nLihat pemesanan: {link}',
    },
  },
  trip_thanks: {
    vars: ['name'],
    defaults: {
      ar: 'مرحبًا {name}،\nنتمنى أنك استمتعت بتجربتك معنا في بالي.\n\nشكرًا لاختيارك Bali Trips.',
      en: 'Hello {name},\nWe hope you enjoyed your experience with us in Bali.\n\nThank you for choosing Bali Trips.',
      id: 'Halo {name},\nKami harap Anda menikmati pengalaman bersama kami di Bali.\n\nTerima kasih telah memilih Bali Trips.',
    },
  },
  review_request: {
    vars: ['name', 'activity', 'link'],
    defaults: {
      ar: 'رأيك يهمنا!\n\nيسعدنا تقييمك لتجربتك الأخيرة معنا ({activity}).\nقيّم الرحلة: {link}',
      en: 'Your opinion matters!\n\nWe would love to hear how your recent experience with us went ({activity}).\nRate your trip: {link}',
      id: 'Pendapat Anda penting!\n\nKami ingin tahu kesan Anda tentang pengalaman terakhir bersama kami ({activity}).\nBeri ulasan: {link}',
    },
  },
  lead_offer_code: {
    vars: ['name', 'code', 'percent', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nهذا كود خصمك {percent}% على أول حجز مع Bali Trips: {code}\n\nاستخدمه عند إتمام الحجز: {link}\n\nلإيقاف رسائلنا التسويقية ردّ بكلمة «إيقاف».',
      en: 'Hello {name},\nHere is your {percent}% off code for your first Bali Trips booking: {code}\n\nUse it at checkout: {link}\n\nReply STOP to stop our offers.',
      id: 'Halo {name},\nIni kode diskon {percent}% untuk pemesanan pertama Anda di Bali Trips: {code}\n\nGunakan saat checkout: {link}\n\nBalas STOP untuk berhenti menerima penawaran.',
    },
  },
  cart_reminder: {
    vars: ['name', 'link'],
    defaults: {
      ar: 'مرحبًا {name}،\nتركت بعض التجارب في سلتك على Bali Trips. سلتك محفوظة ويمكنك إكمال الحجز متى شئت:\n{link}\n\nلإيقاف رسائلنا التسويقية ردّ بكلمة «إيقاف».',
      en: 'Hello {name},\nYou left a few experiences in your Bali Trips cart. It is saved — finish your booking whenever you like:\n{link}\n\nReply STOP to stop our offers.',
      id: 'Halo {name},\nAda beberapa pengalaman yang tertinggal di keranjang Bali Trips Anda. Keranjang tersimpan — selesaikan pemesanan kapan saja:\n{link}\n\nBalas STOP untuk berhenti menerima penawaran.',
    },
  },
  supplier_new_booking: {
    vars: ['ref', 'service', 'date', 'people', 'pickup', 'due', 'link'],
    defaults: {
      ar: 'Bali Trips — حجز جديد {ref}\n\nالخدمة: {service}\nالتاريخ: {date}\nالأشخاص: {people}\nالاستلام: {pickup}\n\nيرجى القبول أو الرفض قبل {due}:\n{link}',
      en: 'Bali Trips — new booking {ref}\n\nService: {service}\nDate: {date}\nPeople: {people}\nPick-up: {pickup}\n\nPlease accept or decline by {due}:\n{link}',
      id: 'Bali Trips — pesanan baru {ref}\n\nLayanan: {service}\nTanggal: {date}\nOrang: {people}\nPenjemputan: {pickup}\n\nMohon terima atau tolak sebelum {due}:\n{link}',
    },
  },
  supplier_reminder: {
    vars: ['ref', 'service', 'date', 'time', 'people', 'pickup', 'link'],
    defaults: {
      ar: 'Bali Trips — تذكير بحجز الغد {ref}\n\nالخدمة: {service}\nالتاريخ: {date} {time}\nالأشخاص: {people}\nالاستلام: {pickup}\n\nالتفاصيل: {link}',
      en: 'Bali Trips — reminder for tomorrow {ref}\n\nService: {service}\nDate: {date} {time}\nPeople: {people}\nPick-up: {pickup}\n\nDetails: {link}',
      id: 'Bali Trips — pengingat untuk besok {ref}\n\nLayanan: {service}\nTanggal: {date} {time}\nOrang: {people}\nPenjemputan: {pickup}\n\nDetail: {link}',
    },
  },
  /**
   * The sign-up / phone-check code. Meta files code messages under the
   * «Authentication» category; the template's body has one variable, the code.
   */
  phone_otp: {
    vars: ['code'],
    button: 'code',
    defaults: {
      ar: 'رمز التحقق الخاص بك في Bali Trips هو {code}\nصالح لمدة 10 دقائق. لا تشاركه مع أحد.',
      en: 'Your Bali Trips verification code is {code}\nIt is valid for 10 minutes. Do not share it with anyone.',
      id: 'Kode verifikasi Bali Trips Anda adalah {code}\nBerlaku 10 menit. Jangan bagikan kepada siapa pun.',
    },
  },
  /** A password-reset link for an account that signed up with its phone only. */
  password_reset_link: {
    vars: ['link'],
    defaults: {
      ar: 'طلبت إعادة تعيين كلمة المرور في Bali Trips. افتح الرابط خلال ساعة:\n{link}\n\nإن لم تطلب ذلك فتجاهل هذه الرسالة.',
      en: 'You asked to reset your Bali Trips password. Open this link within an hour:\n{link}\n\nIf this was not you, ignore this message.',
      id: 'Anda meminta reset kata sandi Bali Trips. Buka tautan ini dalam satu jam:\n{link}\n\nJika bukan Anda, abaikan pesan ini.',
    },
  },
  supplier_cancelled: {
    vars: ['ref', 'service', 'date'],
    defaults: {
      ar: 'Bali Trips — تم إلغاء الحجز {ref}\n\nالخدمة: {service}\nالتاريخ: {date}\n\nيرجى عدم تنفيذه.',
      en: 'Bali Trips — booking {ref} is cancelled\n\nService: {service}\nDate: {date}\n\nPlease do not run it.',
      id: 'Bali Trips — pesanan {ref} dibatalkan\n\nLayanan: {service}\nTanggal: {date}\n\nMohon jangan dijalankan.',
    },
  },
}

/** Replace `{var}` placeholders; unknown ones are left visible so an editor notices. */
export function renderText(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? (vars[key] ?? '') : whole,
  )
}

/** Values in template-parameter order ({{1}}, {{2}}…), never empty (Meta rejects ''). */
export function templateValues(key: AutomationKey, vars: Record<string, string>): string[] {
  return AUTOMATIONS[key].vars.map((name) => {
    const value = (vars[name] ?? '').trim()
    return value === '' ? '-' : value.slice(0, 900)
  })
}

/** The value for the template's dynamic button (copy code), when it has one. */
export function templateButtonValues(key: AutomationKey, vars: Record<string, string>): string[] {
  const name = AUTOMATIONS[key].button
  if (name === undefined) return []
  const value = (vars[name] ?? '').trim()
  return value === '' ? [] : [value.slice(0, 15)]
}

/** The customer's language for a message: theirs if supported, otherwise English. */
export function messageLocale(raw: string | null | undefined): Locale {
  return raw && (locales as readonly string[]).includes(raw) ? (raw as Locale) : 'en'
}

/**
 * Transactional automations (Meta «utility» templates): a message about
 * something the person bought. They need a valid number and the automation
 * on — not marketing consent. An opt-out (STOP) still blocks them.
 * Everything else (lead_offer_code, cart_reminder, campaigns…) needs consent.
 */
export const TRANSACTIONAL_AUTOMATIONS: ReadonlySet<AutomationKey> = new Set([
  'itinerary_purchased',
  // To our partners about their bookings: business, never marketing.
  'supplier_new_booking',
  'supplier_reminder',
  'supplier_cancelled',
])

export type SkipReason = 'opted_out' | 'no_consent' | 'no_number'

/** Why a message is not sent, or null to send it. Pure. */
export function skipReasonFor(
  key: AutomationKey,
  recipient: { consent: boolean; optedOut?: boolean },
  to: string | null,
): SkipReason | null {
  if (recipient.optedOut === true) return 'opted_out'
  if (!recipient.consent && !TRANSACTIONAL_AUTOMATIONS.has(key)) return 'no_consent'
  if (to === null) return 'no_number'
  return null
}
