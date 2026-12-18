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

import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { formatPrice } from '@/components/bt'
import { Icon } from '@/components/ui'
import { PayMarks } from '@/components/ui/pay-marks'
import { db } from '@/db'
import { orderItems, orders, payments } from '@/db/schema'
import { readSetting } from '@/app/(admin)/_lib/settings'
import { getPathname } from '@/i18n/routing'
import { getSessionUser } from '@/lib/cart'
import { pick } from '@/lib/content/localize'
import { canViewOrder, readGuestTokenHash } from '@/lib/orders/guest'
import { BANK_METHOD, groupIban, type TransferReceipt } from '@/lib/payments/bank-transfer'
import {
  isClientSecret,
  isPublicKey,
  sameRegion,
  unifiedCheckoutUrl,
} from '@/lib/payments/paymob-pixel'

import { toLocale } from '../../../_seo-hreflang'
import { CONFIRMATION_HREF } from '../../constants'
import { uploadTransferReceiptAction } from './actions'
import { CopyValue } from './copy-value'
import { PixelForm } from './pixel-form'
import { ReceiptInput } from './receipt-input'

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
      settlementCurrency: orders.settlementCurrency,
      settlementTotalMinor: orders.settlementTotalMinor,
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

  const query = await searchParams

  // A bank-transfer order (owner, 18 Dec 2026): the account and the receipt.
  const [transfer] = await db
    .select({
      status: payments.status,
      rawPayload: payments.rawPayload,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, order.id),
        eq(payments.method, BANK_METHOD),
        inArray(payments.status, ['requires_action', 'processing']),
      ),
    )
    .limit(1)
  if (transfer) {
    const bank = await readSetting('bankTransfer')
    const items = await orderLines(order.id)
    const receipts =
      ((transfer.rawPayload ?? {}) as { receipts?: TransferReceipt[] }).receipts ?? []
    const state = typeof query.receipt === 'string' ? query.receipt : ''
    const sar = formatPrice(
      order.settlementTotalMinor ?? order.totalMinor,
      order.settlementCurrency ?? order.presentmentCurrency,
      locale,
    )
    const money = (minor: number) => formatPrice(minor, order.presentmentCurrency, locale)
    const deadline = new Date(transfer.createdAt.getTime() + bank.holdHours * 3_600_000)
    const deadlineText = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Riyadh',
    }).format(deadline)
    const copy = { copyLabel: t('bt_copy'), copiedLabel: t('bt_copied') }
    return (
      <main className="trip-page pay-page">
        <div className="wrap">
          <header className="pay-top">
            <span className="pay-lock" aria-hidden="true">
              <Icon name="card" size={20} />
            </span>
            <div>
              <h1 className="h2">{t('bt_t')}</h1>
              <p className="muted">{t('bt_sub')}</p>
            </div>
          </header>

          <div className="pay-grid">
            <section className="panel pay-card" aria-labelledby="bt-due">
              {state === 'sent' || transfer.status === 'processing' ? (
                <p className="bank-ok" role="status">
                  <Icon name="check" size={18} /> {t('bt_received')}
                </p>
              ) : null}
              {state !== '' && state !== 'sent' ? (
                <p className="bank-err" role="alert">
                  {t(
                    `bt_err_${state === 'missing' || state === 'type' || state === 'rate' ? state : 'error'}`,
                  )}
                </p>
              ) : null}
              <div className="pay-due">
                <span id="bt-due" className="muted">
                  {t('bt_amount')}
                </span>
                <b>
                  <bdi dir="auto">{sar}</bdi>
                </b>
              </div>
              <div className="bank-box">
                <CopyValue label={t('bt_bank')} value={bank.bankName} {...copy} />
                <CopyValue label={t('bt_name')} value={bank.accountName} {...copy} />
                <CopyValue
                  label={t('bt_iban')}
                  value={groupIban(bank.iban)}
                  copyText={bank.iban}
                  mono
                  {...copy}
                />
                <CopyValue label={t('bt_ref')} value={order.orderNumber} mono {...copy} />
              </div>
              <ol className="bank-steps">
                <li>{t('bt_step1', { amount: sar })}</li>
                <li>{t('bt_step2', { order: order.orderNumber })}</li>
                <li>{t('bt_step3')}</li>
              </ol>
              {transfer.status === 'requires_action' ? (
                <p className="muted bank-deadline">
                  <Icon name="clock" size={15} /> {t('bt_deadline', { when: deadlineText })}
                </p>
              ) : null}
              <form action={uploadTransferReceiptAction} className="bank-upload">
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="orderNumber" value={order.orderNumber} />
                <label className="bank-file">
                  <span>{receipts.length > 0 ? t('bt_upload_again') : t('bt_upload_t')}</span>
                  <small className="muted">{t('bt_upload_hint')}</small>
                  <ReceiptInput choose={t('bt_choose')} chosen={t('bt_chosen')} />
                </label>
                <button type="submit" className="btn btn-primary">
                  {t('bt_send')}
                </button>
              </form>
              {receipts.length > 0 ? (
                <p className="muted bank-sent">{t('bt_sent_n', { n: receipts.length })}</p>
              ) : null}
            </section>

            <aside className="pay-side">
              <section className="panel pay-sum" aria-labelledby="pay-sum-t">
                <div className="pay-sum-h">
                  <h2 className="h4" id="pay-sum-t">
                    {t('co_sum_t')}
                  </h2>
                  <small className="muted">
                    {t('cf_order')} <bdi dir="ltr">{order.orderNumber}</bdi>
                  </small>
                </div>
                <ul className="pay-lines">
                  {items.map((line) => (
                    <li key={line.id}>
                      <span>
                        {pick(line.name, locale)}
                        {line.quantity > 1 ? ` × ${line.quantity}` : ''}
                      </span>
                      <bdi dir="auto">{money(line.lineTotalMinor)}</bdi>
                    </li>
                  ))}
                </ul>
                <div className="pay-sum-total">
                  <span>{t('co_final_total')}</span>
                  <b>
                    <bdi dir="auto">{money(order.totalMinor)}</bdi>
                  </b>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
    )
  }

  const rawSecret = query.cs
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
  const lines = await orderLines(order.id)
  const money = (minor: number) => formatPrice(minor, order.presentmentCurrency, locale)
  const total = money(order.totalMinor)

  return (
    <main className="trip-page pay-page">
      <div className="wrap">
        <header className="pay-top">
          <span className="pay-lock" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <div>
            <h1 className="h2">{t('pay_t')}</h1>
            <p className="muted">{t('pay_sub')}</p>
          </div>
        </header>

        <div className="pay-grid">
          <section className="panel pay-card" aria-labelledby="pay-due">
            <div className="pay-due">
              <span id="pay-due" className="muted">
                {t('pay_amount')}
              </span>
              <b>
                <bdi dir="auto">{total}</bdi>
              </b>
            </div>
            <div className="pay-method">
              <b>{t('pay_card_t')}</b>
              <PayMarks ids={['mada', 'visa', 'mastercard', 'applepay']} label={t('pay_card_t')} />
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
            <p className="ck-secure pay-secure">
              <Icon name="shield" size={16} /> {t('pay_secure')}
            </p>
            <a className="pay-alt" href={paymobPage}>
              {t('pay_alt')}
            </a>
          </section>

          <aside className="pay-side">
            <section className="panel pay-sum" aria-labelledby="pay-sum-t">
              <div className="pay-sum-h">
                <h2 className="h4" id="pay-sum-t">
                  {t('co_sum_t')}
                </h2>
                <small className="muted">
                  {t('cf_order')} <bdi dir="ltr">{order.orderNumber}</bdi>
                </small>
              </div>
              <ul className="pay-lines">
                {lines.map((line) => (
                  <li key={line.id}>
                    <span>
                      {pick(line.name, locale)}
                      {line.quantity > 1 ? ` × ${line.quantity}` : ''}
                    </span>
                    <bdi dir="auto">{money(line.lineTotalMinor)}</bdi>
                  </li>
                ))}
              </ul>
              <div className="pay-sum-total">
                <span>{t('co_final_total')}</span>
                <b>
                  <bdi dir="auto">{total}</bdi>
                </b>
              </div>
            </section>
            <section className="panel pay-later" aria-labelledby="pay-later-t">
              <div className="pay-method">
                <span>
                  <b id="pay-later-t">{t('pay_later_t')}</b>
                  <small className="muted">{t('co_pm_later_b')}</small>
                </span>
                <PayMarks ids={['tamara', 'madfu']} label={t('pay_later_t')} />
              </div>
              <a className="btn btn-ghost" href={paymobPage}>
                {t('pay_later_cta')}
              </a>
            </section>
          </aside>
        </div>
      </div>
    </main>
  )
}

/** The order's own lines (not the ones another line pays for), in order. */
async function orderLines(orderId: string) {
  return db
    .select({
      id: orderItems.id,
      name: orderItems.nameSnapshot,
      quantity: orderItems.quantity,
      lineTotalMinor: orderItems.lineTotalMinor,
    })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), isNull(orderItems.parentItemId)))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id))
}
