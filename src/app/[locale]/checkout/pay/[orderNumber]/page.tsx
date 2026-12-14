/**
 * «الدفع داخل الموقع» (owner, Dec 2026): card and Apple Pay on our own page,
 * through Paymob Pixel, when Studio → Configuration says so. Checkout sends
 * the customer here (instead of to Paymob's page) with the intention's client
 * secret in `cs`; Tamara and Madfu, and any failure, use Paymob's own page for
 * the same intention. Status still comes only from the webhook: this page
 * charges nothing and records nothing.
 *
 * Same visibility as the order page: the account that placed the order, or
 * the guest browser that did. Anything else is a 404.
 */

import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { formatPrice } from '@/components/bt'
import { Icon } from '@/components/ui'
import { PayMarks } from '@/components/ui/pay-marks'
import { db } from '@/db'
import { orders } from '@/db/schema'
import { getPathname } from '@/i18n/routing'
import { getSessionUser } from '@/lib/cart'
import { canViewOrder, readGuestTokenHash } from '@/lib/orders/guest'
import {
  isClientSecret,
  isPublicKey,
  sameRegion,
  unifiedCheckoutUrl,
} from '@/lib/payments/paymob-pixel'

import { toLocale } from '../../../_seo-hreflang'
import { CONFIRMATION_HREF } from '../../constants'
import { PixelForm } from './pixel-form'

import '@/styles/bt-trip.css'

export const dynamic = 'force-dynamic'

type PageParams = Promise<{ locale: string; orderNumber: string }>
type PageSearch = Promise<Record<string, string | string[] | undefined>>

export async function generateMetadata({ params }: { params: PageParams }): Promise<Metadata> {
  const { locale: raw } = await params
  const t = await getTranslations({ locale: toLocale(raw) })
  return { title: t('pay_t'), robots: { index: false, follow: false } }
}

/** The form's own words in Arabic (the SDK is English otherwise). */
const ARABIC_FORM = {
  Label_Text: {
    cardLabel: 'بيانات البطاقة',
    savedCardsLabel: 'البطاقات المحفوظة',
    saveCardConsentLabel: 'حفظ البطاقة',
    cardEndingLabel: 'تنتهي بـ',
  },
  Placeholder_Text: {
    holderName: 'الاسم على البطاقة',
    cardNumber: 'رقم البطاقة',
    expiryDate: 'شهر / سنة',
    securityCode: 'رمز الأمان (CVV)',
  },
  Error_Text: {
    cardNumber: { required: 'أدخل رقم البطاقة', invalid: 'رقم البطاقة غير صحيح' },
    expiryDate: { required: 'أدخل تاريخ الانتهاء', invalid: 'تاريخ الانتهاء غير صحيح' },
    securityCode: 'أدخل رمز الأمان (CVV)',
    holderName: 'أدخل الاسم على البطاقة',
  },
  Button_Text: {
    viewSavedCardsBtn: 'البطاقات المحفوظة',
    addNewCardBtn: 'إضافة بطاقة جديدة',
    payBtn: 'ادفع',
  },
  Hint_Text: {
    saveCardConsentHint: 'ستُحفظ البطاقة لاستخدامها لاحقًا.',
    cvvModalTitle: 'رمز CVV',
    cvvVisaMastercardQuestion: 'بطاقة فيزا أو ماستركارد أو مدى؟',
    cvvVisaMastercardHint: 'الرمز المكوّن من 3 أرقام على ظهر البطاقة.',
    cvvAmexQuestion: 'بطاقة أمريكان إكسبريس؟',
    cvvAmexHint: 'الرمز المكوّن من 4 أرقام على وجه البطاقة.',
  },
}

export default async function PayPage({
  params,
  searchParams,
}: {
  params: PageParams
  searchParams: PageSearch
}) {
  const { locale: raw, orderNumber } = await params
  const locale = toLocale(raw)
  setRequestLocale(locale)
  const t = await getTranslations({ locale })

  const [order] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      userId: orders.userId,
      guestTokenHash: orders.guestTokenHash,
      presentmentCurrency: orders.presentmentCurrency,
      totalMinor: orders.totalMinor,
    })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  const user = await getSessionUser()
  const viewer = { userId: user?.id ?? null, guestTokenHash: await readGuestTokenHash() }
  if (!order || !canViewOrder(order, viewer)) notFound()

  const orderPage = getPathname({ href: `${CONFIRMATION_HREF}/${order.orderNumber}`, locale })
  // Paid, cancelled, or anything but «awaiting payment»: the order page says what.
  if (order.status !== 'pending') redirect(orderPage)

  const rawSecret = (await searchParams).cs
  const clientSecret = typeof rawSecret === 'string' ? rawSecret : ''
  const publicKey = process.env.PAYMOB_PUBLIC_KEY ?? ''
  if (
    !isClientSecret(clientSecret) ||
    !isPublicKey(publicKey) ||
    !sameRegion(publicKey, clientSecret)
  ) {
    redirect(orderPage)
  }
  const paymobPage = unifiedCheckoutUrl(
    process.env.PAYMOB_BASE_URL || 'https://ksa.paymob.com',
    publicKey,
    clientSecret,
  )

  return (
    <main className="trip-page ck-page pay-page">
      <div className="wrap">
        <h1 className="h1 trip-h1 ck-h1">{t('pay_t')}</h1>
        <section className="panel pay-card" aria-labelledby="pay-amount">
          <div className="pay-head">
            <span className="muted">
              {t('cf_order')} <bdi dir="ltr">{order.orderNumber}</bdi>
            </span>
            <b id="pay-amount" className="pay-total">
              <span className="muted">{t('pay_amount')}</span>{' '}
              <bdi dir="auto">
                {formatPrice(order.totalMinor, order.presentmentCurrency, locale)}
              </bdi>
            </b>
          </div>
          <div className="pay-method">
            <span>{t('pay_card_t')}</span>
            <PayMarks ids={['visa', 'mastercard', 'mada', 'applepay']} label={t('pay_card_t')} />
          </div>
          <PixelForm
            publicKey={publicKey}
            clientSecret={clientSecret}
            rtl={locale === 'ar'}
            fallbackUrl={paymobPage}
            texts={{
              loading: t('pay_loading'),
              failed: t('pay_failed'),
              failedCta: t('pay_failed_cta'),
              form: locale === 'ar' ? ARABIC_FORM : null,
            }}
          />
          <a className="pay-alt" href={paymobPage}>
            {t('pay_alt')}
          </a>
          <p className="ck-secure">
            <Icon name="shield" size={16} /> {t('pay_secure')}
          </p>
        </section>
        <section className="panel pay-later">
          <div className="pay-method">
            <span>
              <b>{t('pay_later_t')}</b>
              <small className="muted">{t('co_pm_later_b')}</small>
            </span>
            <PayMarks ids={['tamara', 'madfu']} label={t('pay_later_t')} />
          </div>
          <a className="btn btn-ghost" href={paymobPage}>
            {t('pay_later_cta')}
          </a>
        </section>
      </div>
    </main>
  )
}
