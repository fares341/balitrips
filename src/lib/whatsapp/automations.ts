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
  // Owner, Dec 2026: a single-use code a day after an unpaid checkout.
  'payment_offer',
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
      ar: 'هلا {name} 👋\n*حجزك مؤكد ✅*\n\n📍 {activity}\n📅 {date}\n👥 {people}\n\nنتمنى لك تجربة ممتعة.\n\n{link}',
      en: 'Hi {name} 👋\n*Your booking is confirmed ✅*\n\n📍 {activity}\n📅 {date}\n👥 {people}\n\nWe wish you a wonderful experience.\n\n{link}',
      id: 'Halo {name} 👋\n*Pemesanan Anda dikonfirmasi ✅*\n\n📍 {activity}\n📅 {date}\n👥 {people}\n\nSemoga pengalaman Anda menyenangkan.\n\n{link}',
    },
  },
  booking_cancelled: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*تم إلغاء الحجز*\n\nنود إعلامك بإلغاء حجزك رقم *{order}*.\nالتفاصيل متاحة في حسابك، ونسعد بالرد على أي استفسار هنا.\n\n{link}',
      en: 'Hi {name} 👋\n*Booking cancelled*\n\nWe would like to let you know that your booking *{order}* has been cancelled.\nThe details are in your account, and we are happy to answer any question here.\n\n{link}',
      id: 'Halo {name} 👋\n*Pemesanan dibatalkan*\n\nKami informasikan bahwa pemesanan Anda *{order}* telah dibatalkan.\nDetailnya ada di akun Anda, dan kami siap menjawab pertanyaan Anda di sini.\n\n{link}',
    },
  },
  payment_success: {
    vars: ['name', 'amount', 'order'],
    defaults: {
      ar: 'هلا {name} 👋\n*تم الدفع بنجاح ✅*\n\nشكرًا لحجزك مع Bali Trips.\n\n🧾 رقم الطلب: *{order}*\n💳 المبلغ: *{amount}*\n\nيمكنك متابعة حجزك من الزر أدناه.',
      en: 'Hi {name} 👋\n*Payment successful ✅*\n\nThank you for booking with Bali Trips.\n\n🧾 Order number: *{order}*\n💳 Amount: *{amount}*\n\nYou can follow your booking from the button below.',
      id: 'Halo {name} 👋\n*Pembayaran berhasil ✅*\n\nTerima kasih telah memesan bersama Bali Trips.\n\n🧾 Nomor pesanan: *{order}*\n💳 Jumlah: *{amount}*\n\nAnda dapat memantau pemesanan melalui tombol di bawah.',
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
      ar: 'هلا {name} 👋\n*تم الدفع بنجاح ✅*\n\nشكرًا لحجزك مع Bali Trips.\n\n🧾 رقم الطلب: *{order}*\n💳 المبلغ: *{amount}*\n\nفاتورتك مرفقة بهذه الرسالة.',
      en: 'Hi {name} 👋\n*Payment successful ✅*\n\nThank you for booking with Bali Trips.\n\n🧾 Order number: *{order}*\n💳 Amount: *{amount}*\n\nYour invoice is attached to this message.',
      id: 'Halo {name} 👋\n*Pembayaran berhasil ✅*\n\nTerima kasih telah memesan bersama Bali Trips.\n\n🧾 Nomor pesanan: *{order}*\n💳 Jumlah: *{amount}*\n\nFaktur Anda terlampir dalam pesan ini.',
    },
  },
  payment_incomplete: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*طلبك بانتظار الدفع ⏳*\n\nحجزك رقم *{order}* ما زال محفوظًا ولم يُخصم أي مبلغ.\nيمكنك إكمال الدفع بأمان من الزر أدناه.\n\n{link}',
      en: 'Hi {name} 👋\n*Your order is awaiting payment ⏳*\n\nYour booking *{order}* is still reserved and nothing has been charged.\nYou can complete the payment securely from the button below.\n\n{link}',
      id: 'Halo {name} 👋\n*Pesanan Anda menunggu pembayaran ⏳*\n\nPemesanan *{order}* masih kami simpan dan belum ada dana yang ditarik.\nAnda dapat menyelesaikan pembayaran dengan aman melalui tombol di bawah.\n\n{link}',
    },
  },
  payment_failed: {
    vars: ['name', 'order', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*لم تتم عملية الدفع*\n\nلم يتمكن البنك من إتمام الدفع لطلبك *{order}*.\nيمكنك المحاولة مرة أخرى ببطاقة أو وسيلة دفع مختلفة.\n\n{link}',
      en: 'Hi {name} 👋\n*Payment not completed*\n\nThe bank could not complete the payment for your order *{order}*.\nYou can try again with a different card or payment method.\n\n{link}',
      id: 'Halo {name} 👋\n*Pembayaran tidak berhasil*\n\nBank tidak dapat menyelesaikan pembayaran untuk pesanan *{order}*.\nAnda dapat mencoba lagi dengan kartu atau metode pembayaran lain.\n\n{link}',
    },
  },
  /**
   * «خصم إكمال الحجز» (owner, Dec 2026): once per customer, a day after a
   * checkout that was not paid — see `@/lib/orders/offer`. Needs the
   * customer's WhatsApp consent (a Meta «marketing» template).
   */
  payment_offer: {
    vars: ['name', 'order', 'percent', 'code', 'hours', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*خصم خاص لإكمال حجزك 🎁*\n\nلاحظنا أن حجزك لم يكتمل، فجهّزنا لك خصم *{percent}%* عليه.\n\n🏷️ كود الخصم: *{code}*\n⏳ صالح لمدة {hours} ساعة ولمرة واحدة.\n\nيمكنك إكمال حجزك من الزر أدناه.\n\n{link}',
      en: 'Hi {name} 👋\n*A special discount to complete your booking 🎁*\n\nWe noticed your booking was not completed, so here is *{percent}%* off.\n\n🏷️ Discount code: *{code}*\n⏳ Valid for {hours} hours, one use.\n\nYou can complete your booking from the button below.\n\n{link}',
      id: 'Halo {name} 👋\n*Diskon khusus untuk menyelesaikan pemesanan Anda 🎁*\n\nKami melihat pemesanan Anda belum selesai, jadi kami siapkan diskon *{percent}%* untuk Anda.\n\n🏷️ Kode diskon: *{code}*\n⏳ Berlaku {hours} jam, untuk satu kali pemakaian.\n\nAnda dapat menyelesaikan pemesanan melalui tombol di bawah.\n\n{link}',
    },
  },
  itinerary_purchased: {
    vars: ['name', 'itinerary', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*جدولك جاهز للتحميل 🗺️*\n\n*{itinerary}*\n\nاحفظه على هاتفك وارجع إليه في أي وقت خلال رحلتك.\n\n{link}',
      en: 'Hi {name} 👋\n*Your itinerary is ready to download 🗺️*\n\n*{itinerary}*\n\nSave it on your phone and come back to it any time during your trip.\n\n{link}',
      id: 'Halo {name} 👋\n*Itinerary Anda siap diunduh 🗺️*\n\n*{itinerary}*\n\nSimpan di ponsel Anda dan buka kapan saja selama perjalanan.\n\n{link}',
    },
  },
  custom_itinerary_ready: {
    vars: ['name', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*جدولك المخصص جاهز 🗺️*\n\nأعددنا لك جدول رحلتك في بالي حسب طلبك.\nيمكنك الاطلاع عليه وتحميله من الزر أدناه.\n\n{link}',
      en: 'Hi {name} 👋\n*Your custom itinerary is ready 🗺️*\n\nWe have prepared your Bali itinerary as you requested.\nYou can view and download it from the button below.\n\n{link}',
      id: 'Halo {name} 👋\n*Itinerary khusus Anda sudah siap 🗺️*\n\nKami telah menyiapkan itinerary perjalanan Bali sesuai permintaan Anda.\nAnda dapat melihat dan mengunduhnya melalui tombol di bawah.\n\n{link}',
    },
  },
  driver_confirmed: {
    vars: ['name', 'date', 'time', 'vehicle', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*سائقك الخاص مؤكد 🚘*\n\n📅 {date}\n⏰ يصلك السائق: {time}\n🚐 السيارة: {vehicle}\n\nسنرسل لك اسم السائق ورقمه قبل الموعد.\n\n{link}',
      en: "Hi {name} 👋\n*Your private driver is confirmed 🚘*\n\n📅 {date}\n⏰ Pick-up time: {time}\n🚐 Vehicle: {vehicle}\n\nWe will send you the driver's name and number before the pick-up.\n\n{link}",
      id: 'Halo {name} 👋\n*Sopir pribadi Anda dikonfirmasi 🚘*\n\n📅 {date}\n⏰ Waktu penjemputan: {time}\n🚐 Kendaraan: {vehicle}\n\nKami akan mengirimkan nama dan nomor sopir sebelum penjemputan.\n\n{link}',
    },
  },
  trip_reminder: {
    vars: ['name', 'activity', 'date', 'time', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*موعد رحلتك غدًا 🔔*\n\n📍 {activity}\n📅 {date}\n⏰ {time}\n\nنتمنى لك يومًا ممتعًا.\n\n{link}',
      en: 'Hi {name} 👋\n*Your trip is tomorrow 🔔*\n\n📍 {activity}\n📅 {date}\n⏰ {time}\n\nWe wish you a lovely day.\n\n{link}',
      id: 'Halo {name} 👋\n*Perjalanan Anda besok 🔔*\n\n📍 {activity}\n📅 {date}\n⏰ {time}\n\nSemoga hari Anda menyenangkan.\n\n{link}',
    },
  },
  trip_thanks: {
    vars: ['name'],
    defaults: {
      ar: 'هلا {name} 👋\n*شكرًا لاختيارك Bali Trips 🌴*\n\nنأمل أن رحلتك في بالي كانت كما تمنيت، ويسعدنا أن نكون معك في رحلتك القادمة.',
      en: 'Hi {name} 👋\n*Thank you for choosing Bali Trips 🌴*\n\nWe hope your time in Bali was everything you wished for, and we would love to be with you on your next trip.',
      id: 'Halo {name} 👋\n*Terima kasih telah memilih Bali Trips 🌴*\n\nKami harap perjalanan Anda di Bali sesuai harapan, dan kami senang bisa menemani perjalanan Anda berikutnya.',
    },
  },
  review_request: {
    vars: ['name', 'activity', 'link'],
    defaults: {
      ar: 'هلا {name} 👋\n*كيف كانت تجربتك؟ ⭐*\n\nيهمنا رأيك في *{activity}*.\nتقييمك يستغرق دقيقة، ويساعدنا على تقديم خدمة أفضل.\n\n{link}',
      en: 'Hi {name} 👋\n*How was your experience? ⭐*\n\nWe would love your feedback on *{activity}*.\nIt takes a minute and helps us serve you better.\n\n{link}',
      id: 'Halo {name} 👋\n*Bagaimana pengalaman Anda? ⭐*\n\nKami ingin tahu pendapat Anda tentang *{activity}*.\nUlasan Anda hanya butuh satu menit dan membantu kami melayani lebih baik.\n\n{link}',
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

/**
 * «Rich» templates (owner-approved Dec 2026): an image header, a short body
 * that greets with «هلا {name} 👋», and the link as a URL button instead of
 * text. Meta template, per language, built as:
 *
 *   header  IMAGE (the picture below; Studio can swap it any time — the image
 *           travels with each message, the template does not change)
 *   body    the text in `body.ar`, `{{n}}` = `vars[n-1]`
 *   button  «Visit website», URL `https://balitrips.co/{{1}}` (the path of
 *           `{link}` goes in as the suffix)
 *
 * A language switches to its rich template in Studio («قالب بصورة وزر»);
 * until then the plain template keeps working.
 */
export interface RichSpec {
  /** Body placeholders in order: `{{1}}` = vars[0]. */
  vars: readonly string[]
  /** A URL button whose suffix is the path of `{link}`. */
  button: boolean
  /** Header picture under /public, or null (no header, or the invoice PDF). */
  image: string | null
  /** The approved body (Arabic), with `{{n}}` placeholders, for Meta. */
  body: { ar: string; en: string; id: string }
  /** The button's words, for Meta. */
  buttonText?: { ar: string; en: string; id: string }
}

export const RICH: Partial<Record<AutomationKey, RichSpec>> = {
  payment_invoice: {
    vars: ['name', 'order', 'amount'],
    button: true,
    image: null,
    body: {
      ar: 'هلا {{1}} 👋\n*تم الدفع بنجاح ✅*\n\nشكرًا لحجزك مع Bali Trips.\n\n🧾 رقم الطلب: *{{2}}*\n💳 المبلغ: *{{3}}*\n\nفاتورتك مرفقة بهذه الرسالة.',
      en: 'Hi {{1}} 👋\n*Payment successful ✅*\n\nThank you for booking with Bali Trips.\n\n🧾 Order number: *{{2}}*\n💳 Amount: *{{3}}*\n\nYour invoice is attached to this message.',
      id: 'Halo {{1}} 👋\n*Pembayaran berhasil ✅*\n\nTerima kasih telah memesan bersama Bali Trips.\n\n🧾 Nomor pesanan: *{{2}}*\n💳 Jumlah: *{{3}}*\n\nFaktur Anda terlampir dalam pesan ini.',
    },
    buttonText: { ar: 'عرض الحجز', en: 'View booking', id: 'Lihat pemesanan' },
  },
  payment_success: {
    vars: ['name', 'order', 'amount'],
    button: true,
    image: '/whatsapp/payment.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*تم الدفع بنجاح ✅*\n\nشكرًا لحجزك مع Bali Trips.\n\n🧾 رقم الطلب: *{{2}}*\n💳 المبلغ: *{{3}}*\n\nيمكنك متابعة حجزك من الزر أدناه.',
      en: 'Hi {{1}} 👋\n*Payment successful ✅*\n\nThank you for booking with Bali Trips.\n\n🧾 Order number: *{{2}}*\n💳 Amount: *{{3}}*\n\nYou can follow your booking from the button below.',
      id: 'Halo {{1}} 👋\n*Pembayaran berhasil ✅*\n\nTerima kasih telah memesan bersama Bali Trips.\n\n🧾 Nomor pesanan: *{{2}}*\n💳 Jumlah: *{{3}}*\n\nAnda dapat memantau pemesanan melalui tombol di bawah.',
    },
    buttonText: { ar: 'عرض الحجز', en: 'View booking', id: 'Lihat pemesanan' },
  },
  payment_incomplete: {
    vars: ['name', 'order'],
    button: true,
    image: '/whatsapp/incomplete.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*طلبك بانتظار الدفع ⏳*\n\nحجزك رقم *{{2}}* ما زال محفوظًا ولم يُخصم أي مبلغ.\nيمكنك إكمال الدفع بأمان من الزر أدناه.',
      en: 'Hi {{1}} 👋\n*Your order is awaiting payment ⏳*\n\nYour booking *{{2}}* is still reserved and nothing has been charged.\nYou can complete the payment securely from the button below.',
      id: 'Halo {{1}} 👋\n*Pesanan Anda menunggu pembayaran ⏳*\n\nPemesanan *{{2}}* masih kami simpan dan belum ada dana yang ditarik.\nAnda dapat menyelesaikan pembayaran dengan aman melalui tombol di bawah.',
    },
    buttonText: { ar: 'إكمال الدفع', en: 'Complete payment', id: 'Selesaikan pembayaran' },
  },
  payment_failed: {
    vars: ['name', 'order'],
    button: true,
    image: null,
    body: {
      ar: 'هلا {{1}} 👋\n*لم تتم عملية الدفع*\n\nلم يتمكن البنك من إتمام الدفع لطلبك *{{2}}*.\nيمكنك المحاولة مرة أخرى ببطاقة أو وسيلة دفع مختلفة.',
      en: 'Hi {{1}} 👋\n*Payment not completed*\n\nThe bank could not complete the payment for your order *{{2}}*.\nYou can try again with a different card or payment method.',
      id: 'Halo {{1}} 👋\n*Pembayaran tidak berhasil*\n\nBank tidak dapat menyelesaikan pembayaran untuk pesanan *{{2}}*.\nAnda dapat mencoba lagi dengan kartu atau metode pembayaran lain.',
    },
    buttonText: { ar: 'إعادة المحاولة', en: 'Try again', id: 'Coba lagi' },
  },
  payment_offer: {
    vars: ['name', 'percent', 'code', 'hours'],
    button: true,
    image: '/whatsapp/offer.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*خصم خاص لإكمال حجزك 🎁*\n\nلاحظنا أن حجزك لم يكتمل، فجهّزنا لك خصم *{{2}}%* عليه.\n\n🏷️ كود الخصم: *{{3}}*\n⏳ صالح لمدة {{4}} ساعة ولمرة واحدة.\n\nيمكنك إكمال حجزك من الزر أدناه.',
      en: 'Hi {{1}} 👋\n*A special discount to complete your booking 🎁*\n\nWe noticed your booking was not completed, so here is *{{2}}%* off.\n\n🏷️ Discount code: *{{3}}*\n⏳ Valid for {{4}} hours, one use.\n\nYou can complete your booking from the button below.',
      id: 'Halo {{1}} 👋\n*Diskon khusus untuk menyelesaikan pemesanan Anda 🎁*\n\nKami melihat pemesanan Anda belum selesai, jadi kami siapkan diskon *{{2}}%* untuk Anda.\n\n🏷️ Kode diskon: *{{3}}*\n⏳ Berlaku {{4}} jam, untuk satu kali pemakaian.\n\nAnda dapat menyelesaikan pemesanan melalui tombol di bawah.',
    },
    buttonText: { ar: 'أكمل الحجز', en: 'Complete booking', id: 'Selesaikan pemesanan' },
  },
  booking_confirmed: {
    vars: ['name', 'activity', 'date', 'people'],
    button: true,
    image: '/whatsapp/booking.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*حجزك مؤكد ✅*\n\n📍 {{2}}\n📅 {{3}}\n👥 {{4}}\n\nنتمنى لك تجربة ممتعة.',
      en: 'Hi {{1}} 👋\n*Your booking is confirmed ✅*\n\n📍 {{2}}\n📅 {{3}}\n👥 {{4}}\n\nWe wish you a wonderful experience.',
      id: 'Halo {{1}} 👋\n*Pemesanan Anda dikonfirmasi ✅*\n\n📍 {{2}}\n📅 {{3}}\n👥 {{4}}\n\nSemoga pengalaman Anda menyenangkan.',
    },
    buttonText: { ar: 'عرض الحجز', en: 'View booking', id: 'Lihat pemesanan' },
  },
  booking_cancelled: {
    vars: ['name', 'order'],
    button: true,
    image: null,
    body: {
      ar: 'هلا {{1}} 👋\n*تم إلغاء الحجز*\n\nنود إعلامك بإلغاء حجزك رقم *{{2}}*.\nالتفاصيل متاحة في حسابك، ونسعد بالرد على أي استفسار هنا.',
      en: 'Hi {{1}} 👋\n*Booking cancelled*\n\nWe would like to let you know that your booking *{{2}}* has been cancelled.\nThe details are in your account, and we are happy to answer any question here.',
      id: 'Halo {{1}} 👋\n*Pemesanan dibatalkan*\n\nKami informasikan bahwa pemesanan Anda *{{2}}* telah dibatalkan.\nDetailnya ada di akun Anda, dan kami siap menjawab pertanyaan Anda di sini.',
    },
    buttonText: { ar: 'عرض التفاصيل', en: 'View details', id: 'Lihat detail' },
  },
  driver_confirmed: {
    vars: ['name', 'date', 'time', 'vehicle'],
    button: true,
    image: '/whatsapp/driver.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*سائقك الخاص مؤكد 🚘*\n\n📅 {{2}}\n⏰ يصلك السائق: {{3}}\n🚐 السيارة: {{4}}\n\nسنرسل لك اسم السائق ورقمه قبل الموعد.',
      en: "Hi {{1}} 👋\n*Your private driver is confirmed 🚘*\n\n📅 {{2}}\n⏰ Pick-up time: {{3}}\n🚐 Vehicle: {{4}}\n\nWe will send you the driver's name and number before the pick-up.",
      id: 'Halo {{1}} 👋\n*Sopir pribadi Anda dikonfirmasi 🚘*\n\n📅 {{2}}\n⏰ Waktu penjemputan: {{3}}\n🚐 Kendaraan: {{4}}\n\nKami akan mengirimkan nama dan nomor sopir sebelum penjemputan.',
    },
    buttonText: { ar: 'تفاصيل الحجز', en: 'Booking details', id: 'Detail pemesanan' },
  },
  itinerary_purchased: {
    vars: ['name', 'itinerary'],
    button: true,
    image: '/whatsapp/itinerary.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*جدولك جاهز للتحميل 🗺️*\n\n*{{2}}*\n\nاحفظه على هاتفك وارجع إليه في أي وقت خلال رحلتك.',
      en: 'Hi {{1}} 👋\n*Your itinerary is ready to download 🗺️*\n\n*{{2}}*\n\nSave it on your phone and come back to it any time during your trip.',
      id: 'Halo {{1}} 👋\n*Itinerary Anda siap diunduh 🗺️*\n\n*{{2}}*\n\nSimpan di ponsel Anda dan buka kapan saja selama perjalanan.',
    },
    buttonText: { ar: 'تحميل الجدول', en: 'Download itinerary', id: 'Unduh itinerary' },
  },
  custom_itinerary_ready: {
    vars: ['name'],
    button: true,
    image: '/whatsapp/custom.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*جدولك المخصص جاهز 🗺️*\n\nأعددنا لك جدول رحلتك في بالي حسب طلبك.\nيمكنك الاطلاع عليه وتحميله من الزر أدناه.',
      en: 'Hi {{1}} 👋\n*Your custom itinerary is ready 🗺️*\n\nWe have prepared your Bali itinerary as you requested.\nYou can view and download it from the button below.',
      id: 'Halo {{1}} 👋\n*Itinerary khusus Anda sudah siap 🗺️*\n\nKami telah menyiapkan itinerary perjalanan Bali sesuai permintaan Anda.\nAnda dapat melihat dan mengunduhnya melalui tombol di bawah.',
    },
    buttonText: { ar: 'عرض الجدول', en: 'View itinerary', id: 'Lihat itinerary' },
  },
  trip_reminder: {
    vars: ['name', 'activity', 'date', 'time'],
    button: true,
    image: '/whatsapp/reminder.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*موعد رحلتك غدًا 🔔*\n\n📍 {{2}}\n📅 {{3}}\n⏰ {{4}}\n\nنتمنى لك يومًا ممتعًا.',
      en: 'Hi {{1}} 👋\n*Your trip is tomorrow 🔔*\n\n📍 {{2}}\n📅 {{3}}\n⏰ {{4}}\n\nWe wish you a lovely day.',
      id: 'Halo {{1}} 👋\n*Perjalanan Anda besok 🔔*\n\n📍 {{2}}\n📅 {{3}}\n⏰ {{4}}\n\nSemoga hari Anda menyenangkan.',
    },
    buttonText: { ar: 'عرض الحجز', en: 'View booking', id: 'Lihat pemesanan' },
  },
  trip_thanks: {
    vars: ['name'],
    button: false,
    image: '/whatsapp/thanks.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*شكرًا لاختيارك Bali Trips 🌴*\n\nنأمل أن رحلتك في بالي كانت كما تمنيت، ويسعدنا أن نكون معك في رحلتك القادمة.',
      en: 'Hi {{1}} 👋\n*Thank you for choosing Bali Trips 🌴*\n\nWe hope your time in Bali was everything you wished for, and we would love to be with you on your next trip.',
      id: 'Halo {{1}} 👋\n*Terima kasih telah memilih Bali Trips 🌴*\n\nKami harap perjalanan Anda di Bali sesuai harapan, dan kami senang bisa menemani perjalanan Anda berikutnya.',
    },
  },
  review_request: {
    vars: ['name', 'activity'],
    button: true,
    image: '/whatsapp/review.jpg',
    body: {
      ar: 'هلا {{1}} 👋\n*كيف كانت تجربتك؟ ⭐*\n\nيهمنا رأيك في *{{2}}*.\nتقييمك يستغرق دقيقة، ويساعدنا على تقديم خدمة أفضل.',
      en: 'Hi {{1}} 👋\n*How was your experience? ⭐*\n\nWe would love your feedback on *{{2}}*.\nIt takes a minute and helps us serve you better.',
      id: 'Halo {{1}} 👋\n*Bagaimana pengalaman Anda? ⭐*\n\nKami ingin tahu pendapat Anda tentang *{{2}}*.\nUlasan Anda hanya butuh satu menit dan membantu kami melayani lebih baik.',
    },
    buttonText: { ar: 'قيّم تجربتك', en: 'Rate your experience', id: 'Beri ulasan' },
  },
}

/** Rich template values: the body in `RICH[key].vars` order. */
export function richValues(key: AutomationKey, vars: Record<string, string>): string[] {
  const spec = RICH[key]
  return spec ? spec.vars.map((name) => (vars[name] ?? '').trim() || '-') : []
}

/**
 * The URL button suffix: `{link}` without the site's origin, for a template
 * button `https://balitrips.co/{{1}}`. Null when there is no link.
 */
export function richButtonSuffix(link: string | undefined): string | null {
  if (!link) return null
  try {
    const url = new URL(link)
    const path = `${url.pathname}${url.search}`.replace(/^\/+/, '')
    return path === '' ? null : path
  } catch {
    return link.replace(/^\/+/, '') || null
  }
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
