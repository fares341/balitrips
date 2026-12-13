import Link from 'next/link'

import { can } from '@/lib/auth/roles'
import { inboundTotal } from '@/lib/whatsapp/inbox'

import { adminHref } from '../../../_lib/admin-path'
import { getAdminI18n } from '../../../_lib/i18n'
import { param } from '../../../_lib/result'
import { requireCapability } from '../../../_lib/session'
import { PageHead } from '../../../_ui/shell'
import { inboxSnapshot } from './actions'
import { InboxClient } from './inbox-client'

export const dynamic = 'force-dynamic'

/**
 * Studio → محادثات واتساب (owner, Dec 2026): the business WhatsApp number,
 * live, inside the Studio — read, reply, and see the automatic messages.
 */
export default async function WhatsappInboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await requireCapability('crm.write')
  const { t } = await getAdminI18n()
  const asked = param(await searchParams, 'phone')
  const phone = asked && /^\d{8,15}$/.test(asked) ? asked : null

  const [initial, received] = await Promise.all([
    inboxSnapshot({
      phone,
      search: '',
      unreadOnly: false,
      withAutomations: true,
      markRead: true,
    }),
    inboundTotal(),
  ])
  const canConfigure = can(session.role, 'config.write')
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? '').replace(/\/+$/, '')
  const hook = `${site || 'https://<your-domain>'}/api/whatsapp/webhook`

  const webhookHint =
    received === 0 ? (
      <div className="wai-setup">
        <b>{t('wai.setup_title')}</b>
        <p>{t('wai.setup_hint')}</p>
        <code dir="ltr">{hook}?token=WHATSAPP_WEBHOOK_SECRET</code>
      </div>
    ) : null

  return (
    <>
      <PageHead
        title={t('wai.title')}
        description={t('wai.description')}
        actions={
          canConfigure ? (
            <Link className="a-btn ghost" href={adminHref('/whatsapp')}>
              {t('wai.settings')}
            </Link>
          ) : null
        }
      />
      <InboxClient
        initial={initial}
        initialPhone={phone}
        webhookHint={webhookHint}
        links={{
          media: adminHref('/whatsapp/inbox/media'),
          customers: adminHref('/customers'),
        }}
      />
    </>
  )
}
