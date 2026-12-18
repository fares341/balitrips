/**
 * Payment methods.
 *
 * Linked from the footer's "General information" column. Describes what the
 * checkout really accepts: cards and wallets through Stripe Checkout
 * (src/lib/payments/stripe.ts). Stripe is the only way to pay (client decision,
 * A9): no bank-transfer option is offered to travellers.
 */

import type { Metadata } from 'next'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { policyLink } from '@/components/layout/routes'
import { Icon, type IconName } from '@/components/ui'
import { PayMarks, type PayMarkId } from '@/components/ui/pay-marks'
import { locales } from '@/i18n/config'
import { Link } from '@/i18n/routing'

import { pageView } from '@/lib/content/page-content-server'
import { readSetting } from '@/app/(admin)/_lib/settings'
import { bankTransferActive } from '@/lib/payments/bank-transfer'

import { pageMetadata } from '../_meta'
import { toLocale } from '../_seo-hreflang'
import { PageBanner } from '../_ui/page-banner'

const PATH = '/payment-methods'

const METHODS: readonly {
  icon: IconName
  title: string
  body: string
  marks?: PayMarkId[]
}[] = [
  { icon: 'tag', title: 'pm_card_t', body: 'pm_card_b', marks: ['visa', 'mastercard', 'mada'] },
  { icon: 'phone', title: 'pm_wallet_t', body: 'pm_wallet_b', marks: ['applepay'] },
  { icon: 'clock', title: 'pm_later_t', body: 'pm_later_b', marks: ['tamara', 'madfu'] },
  { icon: 'shield', title: 'pm_secure_t', body: 'pm_secure_b' },
  { icon: 'globe', title: 'pm_currency_t', body: 'pm_currency_b' },
]

type PageProps = { params: Promise<{ locale: string }> }

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }))
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale: raw } = await params
  const locale = toLocale(raw)
  const t = await getTranslations({ locale })
  return pageMetadata({ locale, path: PATH, title: t('pm_title'), description: t('pm_sub') })
}

export default async function PaymentMethodsPage({ params }: PageProps) {
  const { locale: raw } = await params
  const locale = toLocale(raw)
  setRequestLocale(locale)

  const t = await getTranslations({ locale })
  const { shown } = await pageView('payment-methods')
  // «تحويل بنكي فقط» (owner, 18 Dec 2026): until Paymob is switched back on,
  // the page lists the transfer only.
  const bankOnly = bankTransferActive(await readSetting('bankTransfer').catch(() => null))
  const methods = bankOnly
    ? [
        { icon: 'card' as IconName, title: 'pm_bank_only_t', body: 'pm_bank_only_b' },
        ...METHODS.filter((one) => one.title === 'pm_currency_t'),
      ]
    : METHODS

  return (
    <main>
      <PageBanner
        tag={t('foot_info')}
        title={t('pm_title')}
        subtitle={t('pm_sub')}
        trail={[{ label: t('c_home'), href: '/' }, { label: t('pm_title') }]}
        breadcrumbLabel={t('c_breadcrumb')}
      />

      <div className="bt-band bt-band-ivory">
        <div className="wrap" style={{ maxWidth: 920 }}>
          <ul className="bt-pmlist">
            {methods.map((method) => (
              <li key={method.title} className="bt-inc bt-pm">
                <span className="bt-inc-ic" aria-hidden="true">
                  <Icon name={method.icon} size={24} stroke={1.6} />
                </span>
                <div>
                  <h2 className="bt-inc-t">{t(method.title)}</h2>
                  <p className="bt-inc-b">{t(method.body)}</p>
                  {'marks' in method && method.marks !== undefined && (
                    <div className="bt-pm-marks">
                      <PayMarks ids={method.marks} label={t(method.title)} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {shown('refund') && (
            <p className="bt-pm-refund">
              {t('pm_refund_b')}{' '}
              <Link href={policyLink('/refund', locale)}>{t('ft_p_refund')}</Link>
            </p>
          )}
        </div>
      </div>
    </main>
  )
}
