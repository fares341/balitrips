'use server'

import { FormError } from '../../_lib/form'
import { redirect } from 'next/navigation'

import { locales } from '@/i18n/config'
import { toWhatsappNumber } from '@/lib/notify/whatsapp'
import {
  AUTOMATION_KEYS,
  AUTOMATIONS,
  isAutomationKey,
  renderText,
  templateButtonValues,
  type AutomationKey,
} from '@/lib/whatsapp/automations'
import { retryWhatsappMessage, sendWithSettings, templateParts } from '@/lib/whatsapp/dispatch'
import { sampleInvoice, sampleVars } from '@/lib/whatsapp/samples'
import {
  automationTemplate,
  deleteWaSecret,
  isAutomationOn,
  PROVIDERS,
  readWhatsappSettings,
  writeWaSecret,
  writeWhatsappSettings,
  type AutomationSetting,
} from '@/lib/whatsapp/settings'

import { adminHref } from '../../_lib/admin-path'
import { writeAudit } from '../../_lib/audit'
import { fbool, fenum, fint, fstr } from '../../_lib/form'
import { getAdminI18n } from '../../_lib/i18n'
import { errorMessage, isRedirectError, withOutcome, type ActionOutcome } from '../../_lib/result'
import { requireCapability } from '../../_lib/session'

const PAGE = adminHref('/whatsapp')

/** Connection: provider, endpoint, credentials (write-only), master switch. */
export async function saveWhatsappConnection(form: FormData): Promise<void> {
  const actor = await requireCapability('config.write')
  const { t } = await getAdminI18n()
  let outcome: ActionOutcome
  try {
    const current = await readWhatsappSettings()
    const next = {
      ...current,
      enabled: fbool(form, 'enabled'),
      provider: fenum(form, 'provider', PROVIDERS, 'mazbot'),
      apiUrl: (fstr(form, 'apiUrl') ?? '').slice(0, 300),
      loginEmail: (fstr(form, 'loginEmail') ?? '').slice(0, 200),
      senderNumber: (fstr(form, 'senderNumber') ?? '').slice(0, 32),
      staffAlertNumber: (fstr(form, 'staffAlertNumber') ?? '').slice(0, 32),
      incompleteAfterMinutes: Math.min(
        24 * 60,
        Math.max(15, fint(form, 'incompleteAfterMinutes', 60)),
      ),
      offerPercent: Math.min(50, Math.max(1, fint(form, 'offerPercent', current.offerPercent))),
      offerAfterHours: Math.min(
        72,
        Math.max(1, fint(form, 'offerAfterHours', current.offerAfterHours)),
      ),
      offerValidHours: Math.min(
        168,
        Math.max(6, fint(form, 'offerValidHours', current.offerValidHours)),
      ),
    }
    if (next.staffAlertNumber !== '' && toWhatsappNumber(next.staffAlertNumber) === null) {
      throw new Error(t('wa.err_staff_number'))
    }
    if (next.apiUrl !== '' && !/^https:\/\/[^\s]+$/.test(next.apiUrl)) {
      throw new FormError('API endpoint must start with https://', 'err.https_only', {
        field: 'i18n:field.apiUrl',
      })
    }
    await writeWhatsappSettings(next, actor.userId)

    const apiKey = fstr(form, 'apiKey')
    if (fbool(form, 'clearKey')) await deleteWaSecret('whatsapp_api_key')
    else if (apiKey) await writeWaSecret('whatsapp_api_key', apiKey, actor.userId)
    const password = fstr(form, 'password')
    if (password) await writeWaSecret('whatsapp_password', password, actor.userId)
    const webhookSigning = fstr(form, 'webhookSecret')
    if (fbool(form, 'clearWebhookSecret')) await deleteWaSecret('whatsapp_webhook_secret')
    else if (webhookSigning) {
      await writeWaSecret('whatsapp_webhook_secret', webhookSigning.slice(0, 300), actor.userId)
    }

    await writeAudit({
      actor,
      action: 'whatsapp.settings',
      entityType: 'site_setting',
      entityId: null,
      before: {
        enabled: current.enabled,
        provider: current.provider,
        apiUrl: current.apiUrl,
        loginEmail: current.loginEmail,
        senderNumber: current.senderNumber,
        staffAlertNumber: current.staffAlertNumber,
      },
      after: {
        enabled: next.enabled,
        provider: next.provider,
        apiUrl: next.apiUrl,
        loginEmail: next.loginEmail,
        senderNumber: next.senderNumber,
        staffAlertNumber: next.staffAlertNumber,
        apiKeyChanged: Boolean(apiKey) || fbool(form, 'clearKey'),
        passwordChanged: Boolean(password),
        webhookSecretChanged: Boolean(webhookSigning) || fbool(form, 'clearWebhookSecret'),
      },
    })
    outcome = { ok: t('wa.ok_saved') }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(withOutcome(PAGE, outcome))
}

/** Per automation: on/off, text per language, approved template id per language. */
export async function saveWhatsappAutomations(form: FormData): Promise<void> {
  const actor = await requireCapability('config.write')
  const { t } = await getAdminI18n()
  let outcome: ActionOutcome
  try {
    const current = await readWhatsappSettings()
    const automations: Record<string, AutomationSetting> = {}
    for (const key of AUTOMATION_KEYS) {
      const texts = { en: '', ar: '', id: '' }
      const templates = { en: '', ar: '', id: '' }
      const rich = { en: false, ar: false, id: false }
      for (const locale of locales) {
        const text = (form.get(`${key}.text.${locale}`) ?? '').toString().replace(/\r\n/g, '\n')
        const trimmed = text.trim().slice(0, 2000)
        // Same as the default = keep following the default.
        texts[locale] = trimmed === AUTOMATIONS[key].defaults[locale].trim() ? '' : trimmed
        templates[locale] = (fstr(form, `${key}.template.${locale}`) ?? '').slice(0, 120)
        rich[locale] = fbool(form, `${key}.rich.${locale}`)
      }
      const image = (fstr(form, `${key}.image`) ?? '').slice(0, 300)
      automations[key] = {
        enabled: fbool(form, `${key}.enabled`),
        texts,
        templates,
        rich,
        image:
          /^\/[A-Za-z0-9._\-/]+\.(jpe?g|png)$/i.test(image) && !image.includes('..') ? image : '',
      }
    }
    await writeWhatsappSettings({ ...current, automations }, actor.userId)
    await writeAudit({
      actor,
      action: 'whatsapp.automations',
      entityType: 'site_setting',
      entityId: null,
      before: null,
      after: Object.fromEntries(
        AUTOMATION_KEYS.map((key) => [key, automations[key]?.enabled ?? false]),
      ),
    })
    outcome = { ok: t('wa.ok_saved') }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(withOutcome(PAGE, outcome))
}

export async function sendWhatsappTest(form: FormData): Promise<void> {
  await requireCapability('config.write')
  const { t } = await getAdminI18n()
  let outcome: ActionOutcome
  try {
    const to = toWhatsappNumber(fstr(form, 'to'))
    if (to === null) throw new Error(t('wa.err_number'))
    const template = fstr(form, 'template')
    const text = (fstr(form, 'text') ?? t('wa.test_default')).slice(0, 1000)
    const settings = await readWhatsappSettings()
    const { result } = await sendWithSettings(settings, {
      to,
      text,
      locale: 'en',
      template,
      params: [],
    })
    outcome = result.ok
      ? { ok: t('wa.ok_test') }
      : { err: t('wa.err_test', { error: result.error }) }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(withOutcome(PAGE, outcome))
}

/**
 * Try the automated messages: send each one (or one chosen) to a number, as
 * its saved template for the chosen language, filled with sample data
 * (`samples.ts`). Only messages that are on and have a template for that
 * language are sent; the invoice message carries a sample invoice PDF.
 */
export async function sendWhatsappAutomationTest(form: FormData): Promise<void> {
  await requireCapability('config.write')
  const { t } = await getAdminI18n()
  let outcome: ActionOutcome
  try {
    const to = toWhatsappNumber(fstr(form, 'to'))
    if (to === null) throw new Error(t('wa.err_number'))
    const locale = fenum(form, 'lang', locales, 'ar')
    const which = fstr(form, 'which') ?? 'all'
    const settings = await readWhatsappSettings()
    const keys: AutomationKey[] =
      which !== 'all' && isAutomationKey(which)
        ? [which]
        : AUTOMATION_KEYS.filter((key) => isAutomationOn(settings, key))

    const sent: string[] = []
    const failed: string[] = []
    for (const key of keys) {
      const template = automationTemplate(settings, key, locale)
      if (template === null) {
        failed.push(`${t(`wa.a_${key}`)}: ${t('wa.try_no_template')}`)
        continue
      }
      const vars = sampleVars(key, locale)
      const document = key === 'payment_invoice' ? await sampleInvoice(locale) : null
      if (key === 'payment_invoice' && document === null) {
        failed.push(`${t(`wa.a_${key}`)}: ${t('wa.try_no_pdf')}`)
        continue
      }
      const parts = await templateParts(settings, key, locale, vars)
      const { result } = await sendWithSettings(settings, {
        to,
        text: renderText(AUTOMATIONS[key].defaults[locale], vars),
        locale,
        template,
        params: parts.params,
        buttonParams:
          (parts.buttonParams ?? []).length > 0
            ? parts.buttonParams
            : templateButtonValues(key, vars),
        document,
        image: parts.image ?? null,
      })
      if (result.ok) sent.push(key)
      else failed.push(`${t(`wa.a_${key}`)}: ${result.error}`)
      // Stay well inside Mazbot's 60 requests a minute.
      await new Promise((resolve) => setTimeout(resolve, 400))
    }

    const summary = t('wa.try_result', { sent: String(sent.length), total: String(keys.length) })
    if (keys.length === 0) outcome = { err: t('wa.try_none') }
    else if (failed.length === 0) outcome = { ok: summary }
    else
      outcome = {
        err: `${summary} ${t('wa.try_failed', { list: failed.join(' · ') })}`.slice(0, 1500),
      }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(withOutcome(PAGE, outcome))
}

export async function retryWhatsapp(form: FormData): Promise<void> {
  await requireCapability('config.write')
  const { t } = await getAdminI18n()
  let outcome: ActionOutcome
  try {
    const id = fstr(form, 'id') ?? ''
    const ok = /^[0-9a-f-]{36}$/i.test(id) && (await retryWhatsappMessage(id))
    outcome = ok ? { ok: t('wa.ok_retry') } : { err: t('wa.err_retry') }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(withOutcome(PAGE, outcome))
}
