/**
 * Account-security messages on WhatsApp: the verification code and the
 * password-reset link (owner, Dec 2026: «كود الواتس عند التسجيل»).
 *
 * Sent at once, never through the automation queue or `whatsapp_messages`:
 * a code or a reset link must not be written anywhere that is read later.
 *
 * Channel, in order:
 *   1. The WhatsApp provider set up in Studio → واتساب (Mazbot), when the
 *      master switch and this message's automation are on and it has an
 *      approved template for the language (or for Arabic / English).
 *   2. Meta's Cloud API from the environment (`WHATSAPP_TOKEN`…), the
 *      original integration (`src/lib/notify/whatsapp.ts`).
 * Neither: `not_configured`, and sign-up asks for no code.
 */

import type { Locale } from '@/i18n/config'
import { sendWhatsappTemplate, toWhatsappNumber, whatsappConfig } from '@/lib/notify/whatsapp'
import {
  AUTOMATIONS,
  renderText,
  templateButtonValues,
  templateValues,
} from '@/lib/whatsapp/automations'
import { createProvider } from '@/lib/whatsapp/providers'
import {
  automationTemplate,
  isAutomationOn,
  readWhatsappSettings,
  resolveCredentials,
  type WhatsappSettings,
} from '@/lib/whatsapp/settings'

export type SecurityMessage = 'phone_otp' | 'password_reset_link'

export type OtpSendResult = { sent: true } | { sent: false; reason: 'not_configured' | 'failed' }

/** Meta Cloud API template type for each message (`src/lib/notify/types.ts`). */
const META_TYPE = {
  phone_otp: 'phone_otp',
  password_reset_link: 'password_reset_whatsapp',
} as const

/** The Studio template for `locale`, else the Arabic, else the English one. */
function studioTemplate(s: WhatsappSettings, key: SecurityMessage, locale: Locale): string | null {
  for (const one of [locale, 'ar', 'en'] as const) {
    const id = automationTemplate(s, key, one)
    if (id) return id
  }
  return null
}

async function studioChannel(key: SecurityMessage) {
  const settings = await readWhatsappSettings()
  if (!settings.enabled || !isAutomationOn(settings, key)) return null
  const creds = await resolveCredentials(settings)
  if (!creds.apiKey) return null
  return { settings, creds }
}

/** Whether a message of this kind can be sent right now (no message sent). */
export async function securityChannelReady(key: SecurityMessage): Promise<boolean> {
  const studio = await studioChannel(key)
  if (studio !== null && studioTemplate(studio.settings, key, 'ar') !== null) return true
  return whatsappConfig() !== null
}

/** Send `vars` (the code, or the link) to an E.164 number. Never throws. */
export async function sendSecurityMessage(
  key: SecurityMessage,
  phoneE164: string,
  vars: Record<string, string>,
  locale: Locale,
): Promise<OtpSendResult> {
  const to = toWhatsappNumber(phoneE164)
  if (to === null) return { sent: false, reason: 'failed' }
  try {
    const studio = await studioChannel(key)
    const template = studio === null ? null : studioTemplate(studio.settings, key, locale)
    if (studio !== null && template !== null) {
      const result = await createProvider(studio.creds).send({
        to,
        text: renderText(AUTOMATIONS[key].defaults[locale], vars),
        locale,
        template,
        params: templateValues(key, vars),
        buttonParams: templateButtonValues(key, vars),
      })
      if (result.ok) return { sent: true }
      console.error(`[auth] ${key} not sent via ${studio.creds.provider}`, result.error)
      return { sent: false, reason: 'failed' }
    }
    if (whatsappConfig() === null) return { sent: false, reason: 'not_configured' }
    const result = await sendWhatsappTemplate(to, META_TYPE[key], vars, locale)
    if (result.sent) return { sent: true }
    return { sent: false, reason: result.reason === 'not_configured' ? 'not_configured' : 'failed' }
  } catch (error) {
    console.error(`[auth] ${key} send failed`, error)
    return { sent: false, reason: 'failed' }
  }
}
