'use server'

import { toWhatsappNumber } from '@/lib/notify/whatsapp'
import { MAX_MEDIA_BYTES } from '@/lib/whatsapp/media-send'
import {
  listConversations,
  listInboxTemplates,
  loadThread,
  markConversationRead,
  sendInboxFile,
  sendInboxMessage,
  type ConversationRow,
  type InboxSendResult,
  type InboxTemplate,
  type Thread,
} from '@/lib/whatsapp/inbox'

import { writeAudit } from '../../../_lib/audit'
import { getAdminI18n } from '../../../_lib/i18n'
import { requireCapability } from '../../../_lib/session'

/*
 * Studio → WhatsApp chats. The page polls `inboxSnapshot` every few seconds
 * while open, which is what makes it live. Answering customers is support
 * work, so `crm.write` (admin, staff, operations, booking and support
 * agents) — not the WhatsApp settings capability.
 */

const PHONE = /^\d{8,15}$/

export interface InboxSnapshot {
  conversations: ConversationRow[]
  thread: Thread | null
  /** Server time, so the client's window countdown does not trust its own clock. */
  now: number
}

export async function inboxSnapshot(input: {
  phone: string | null
  search: string
  unreadOnly: boolean
  withAutomations: boolean
  /** Mark the open conversation read (only while the tab is visible). */
  markRead: boolean
}): Promise<InboxSnapshot> {
  await requireCapability('crm.write')
  const phone = input.phone && PHONE.test(input.phone) ? input.phone : null
  if (phone && input.markRead) await markConversationRead(phone)
  const [conversations, thread] = await Promise.all([
    listConversations({
      search: input.search,
      unreadOnly: input.unreadOnly,
      withAutomations: input.withAutomations,
    }),
    phone ? loadThread(phone) : Promise.resolve(null),
  ])
  return { conversations, thread, now: Date.now() }
}

export type SendOutcome = { ok: true } | { ok: false; error: string }

export async function sendInboxReply(input: {
  phone: string
  text: string
  template: string | null
  params: string[]
}): Promise<SendOutcome> {
  const actor = await requireCapability('crm.write')
  const { t } = await getAdminI18n()
  if (!PHONE.test(input.phone)) return { ok: false, error: t('wai.err_number') }
  const params = input.params.slice(0, 20)
  const result = await sendInboxMessage({
    phone: input.phone,
    text: String(input.text ?? ''),
    template: input.template,
    params,
    actorId: actor.userId,
  })
  await writeAudit({
    actor,
    action: 'whatsapp.reply',
    entityType: 'whatsapp_chat',
    entityId: result.ok ? result.id : (result.id ?? null),
    before: null,
    after: {
      to: `${input.phone.slice(0, 4)}…${input.phone.slice(-3)}`,
      template: input.template,
      ok: result.ok,
    },
  }).catch(() => undefined)
  return outcomeText(result, t)
}

function outcomeText(
  result: InboxSendResult,
  t: (key: string, vars?: Record<string, string>) => string,
): SendOutcome {
  if (result.ok) return { ok: true }
  if (result.reason === 'provider') {
    // WhatsApp's own 24-hour refusal, in words the team can act on.
    if (
      /outside_24h_window|131047|re-?engagement|last 24 hours|24.?h window/i.test(
        result.detail ?? '',
      )
    ) {
      return { ok: false, error: t('wai.err_window_provider') }
    }
    return { ok: false, error: t('wai.err_provider', { error: result.detail ?? '' }) }
  }
  return { ok: false, error: t(`wai.err_${result.reason}`) }
}

/** A photo, video, audio or any file, with an optional caption (FormData: phone, caption, file). */
export async function sendInboxFileAction(form: FormData): Promise<SendOutcome> {
  const actor = await requireCapability('crm.write')
  const { t } = await getAdminI18n()
  const phone = String(form.get('phone') ?? '')
  if (!PHONE.test(phone)) return { ok: false, error: t('wai.err_number') }
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: t('wai.err_empty') }
  if (file.size > MAX_MEDIA_BYTES) return { ok: false, error: t('wai.err_too_large') }
  const result = await sendInboxFile({
    phone,
    bytes: new Uint8Array(await file.arrayBuffer()),
    filename: file.name,
    type: file.type,
    caption: String(form.get('caption') ?? ''),
    actorId: actor.userId,
  })
  await writeAudit({
    actor,
    action: 'whatsapp.file',
    entityType: 'whatsapp_chat',
    entityId: result.ok ? result.id : (result.id ?? null),
    before: null,
    after: {
      to: `${phone.slice(0, 4)}…${phone.slice(-3)}`,
      file: file.name.slice(0, 120),
      bytes: file.size,
      ok: result.ok,
    },
  }).catch(() => undefined)
  return outcomeText(result, t)
}

/** «New chat»: the number in E.164 digits, or an error message. */
export async function normaliseInboxNumber(
  raw: string,
): Promise<{ ok: true; phone: string } | { ok: false; error: string }> {
  await requireCapability('crm.write')
  const value = raw.trim()
  const phone = toWhatsappNumber(
    value.startsWith('+') || value.startsWith('00') ? value : `+${value}`,
  )
  if (phone === null) {
    const { t } = await getAdminI18n()
    return { ok: false, error: t('wai.err_number') }
  }
  return { ok: true, phone }
}

/** Approved templates for the picker (Mazbot). */
export async function inboxTemplates(): Promise<InboxTemplate[]> {
  await requireCapability('crm.write')
  return listInboxTemplates()
}
