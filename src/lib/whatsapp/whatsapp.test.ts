import { describe, expect, it, vi } from 'vitest'

import { locales } from '@/i18n/config'

import {
  AUTOMATION_KEYS,
  AUTOMATIONS,
  messageLocale,
  renderText,
  templateButtonValues,
  templateValues,
} from './automations'
import { skipReasonFor, TRANSACTIONAL_AUTOMATIONS } from './automations'
import { createMazbotProvider, mazbotTemplatePayload, resetMazbotToken } from './providers'
import type { ResolvedCredentials } from './settings'

const creds: ResolvedCredentials = {
  provider: 'mazbot',
  apiUrl: 'https://mazbot.example/api',
  apiKey: 'test-key',
  loginEmail: 'staff@example.com',
  password: 'pw',
  senderNumber: null,
  fromEnv: { apiUrl: false, apiKey: false, loginEmail: false, password: false },
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('automation catalogue', () => {
  it('has a default text in every language that uses only its own variables', () => {
    for (const key of AUTOMATION_KEYS) {
      for (const locale of locales) {
        const text = AUTOMATIONS[key].defaults[locale]
        expect(text.length).toBeGreaterThan(10)
        const used = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])
        for (const name of used) expect(AUTOMATIONS[key].vars).toContain(name)
      }
    }
  })

  it('renders variables and keeps unknown ones visible', () => {
    expect(renderText('Hi {name} {x}', { name: 'Ahmed' })).toBe('Hi Ahmed {x}')
  })

  it('orders template values and never sends an empty one', () => {
    expect(templateValues('order_received', { name: 'A', order: '' })).toEqual(['A', '-', '-'])
  })

  it('falls back to English', () => {
    expect(messageLocale('ar')).toBe('ar')
    expect(messageLocale('fr')).toBe('en')
    expect(messageLocale(null)).toBe('en')
  })
})

describe('Mazbot provider', () => {
  it('builds 1-based template parameters', () => {
    expect(
      mazbotTemplatePayload({
        to: '62812',
        text: '',
        locale: 'en',
        template: '42',
        params: ['a', 'b'],
      }),
    ).toEqual({
      template_id: 42,
      mobile: '62812',
      body_matchs: { '1': 'input_value', '2': 'input_value' },
      body_values: { '1': 'a', '2': 'b' },
    })
  })

  it('sends the code of an authentication template to its copy-code button too', () => {
    const vars = { code: '482913' }
    expect(templateButtonValues('phone_otp', vars)).toEqual(['482913'])
    expect(templateButtonValues('order_received', { name: 'x' })).toEqual([])
    expect(
      mazbotTemplatePayload({
        to: '201006696027',
        text: '',
        locale: 'ar',
        template: '3727',
        params: templateValues('phone_otp', vars),
        buttonParams: templateButtonValues('phone_otp', vars),
      }),
    ).toEqual({
      template_id: 3727,
      mobile: '201006696027',
      body_matchs: { '1': 'input_value' },
      body_values: { '1': '482913' },
      button_matchs: { '1': 'input_value' },
      button_values: { '1': '482913' },
    })
  })

  it('logs in, sends with apikey + bearer, and treats success:false as a failure', async () => {
    resetMazbotToken()
    const calls: { url: string; headers: Record<string, string> }[] = []
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string> })
      if (String(url).endsWith('/login')) return json({ data: { token: 'jwt-1' } })
      if (calls.length === 2) return json({ success: true, message_id: 9821 })
      return json({ success: false, message: 'insufficient_conversation_limit' })
    }) as unknown as typeof fetch
    const provider = createMazbotProvider(creds, fetchImpl)
    const message = { to: '62812', text: 'hi', locale: 'en' as const, template: '7', params: [] }
    expect(await provider.send(message)).toEqual({ ok: true, messageId: '9821' })
    expect(calls[1]?.url).toBe('https://mazbot.example/api/whatsapp/send-template')
    expect(calls[1]?.headers.apikey).toBe('test-key')
    expect(calls[1]?.headers.Authorization).toBe('Bearer jwt-1')
    const failed = await provider.send({ ...message, template: null })
    expect(failed).toEqual({
      ok: false,
      retryable: false,
      error: 'insufficient_conversation_limit',
    })
    expect(calls[2]?.url).toBe('https://mazbot.example/api/send-message')
  })
})

describe('consent gate: transactional vs marketing', () => {
  const to = '+966500000000'

  it('itinerary delivery goes without marketing consent', () => {
    expect(TRANSACTIONAL_AUTOMATIONS.has('itinerary_purchased')).toBe(true)
    expect(skipReasonFor('itinerary_purchased', { consent: false }, to)).toBeNull()
    expect(skipReasonFor('itinerary_purchased', { consent: false }, null)).toBe('no_number')
  })

  it('an opt-out (STOP) still blocks the delivery', () => {
    expect(skipReasonFor('itinerary_purchased', { consent: true, optedOut: true }, to)).toBe(
      'opted_out',
    )
  })

  it('marketing automations still need consent', () => {
    for (const key of ['lead_offer_code', 'cart_reminder', 'payment_offer'] as const) {
      expect(TRANSACTIONAL_AUTOMATIONS.has(key)).toBe(false)
      expect(skipReasonFor(key, { consent: false }, to)).toBe('no_consent')
      expect(skipReasonFor(key, { consent: true }, to)).toBeNull()
    }
  })
})

describe('rich templates (Dec 2026)', () => {
  it('only uses each automation’s own variables, in a body Meta accepts', async () => {
    const { RICH } = await import('./automations')
    for (const [key, spec] of Object.entries(RICH)) {
      for (const name of spec!.vars) {
        expect(AUTOMATIONS[key as keyof typeof AUTOMATIONS].vars).toContain(name)
      }
      for (const locale of ['ar', 'en', 'id'] as const) {
        const body = spec!.body[locale]
        const placeholders = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]))
        expect(Math.max(...placeholders)).toBe(spec!.vars.length)
        // Meta: a body may not start or end with a placeholder.
        expect(body.trimStart().startsWith('{{')).toBe(false)
        expect(/\}\}[\s*_~.]*$/.test(body)).toBe(false)
        // Meta: a button's words are 25 characters at most.
        if (spec!.buttonText) expect(spec!.buttonText[locale].length).toBeLessThanOrEqual(25)
        expect(Boolean(spec!.buttonText)).toBe(spec!.button)
      }
    }
  })
  it('turns the link into the URL button suffix', async () => {
    const { richButtonSuffix, richValues } = await import('./automations')
    expect(richButtonSuffix('https://balitrips.co/ar/checkout/confirmation/BT-1018')).toBe(
      'ar/checkout/confirmation/BT-1018',
    )
    expect(richButtonSuffix(undefined)).toBeNull()
    expect(
      richValues('booking_confirmed', { name: 'أحمد', activity: 'نوسا', date: '24', people: '2' }),
    ).toEqual(['أحمد', 'نوسا', '24', '2'])
  })
  it('sends a header picture to Mazbot as the `image` file', async () => {
    const { mazbotTemplateForm } = await import('./providers')
    const form = mazbotTemplateForm({
      to: '966500000000',
      text: '',
      locale: 'ar',
      template: '4001',
      params: ['أحمد'],
      buttonParams: ['ar/account'],
      image: {
        bytes: new Uint8Array([1, 2]),
        filename: 'thanks.jpg',
        type: 'image/jpeg',
        url: null,
      },
    })
    expect(form.get('image')).toBeInstanceOf(Blob)
    expect(form.get('button_values[1]')).toBe('ar/account')
    expect(form.get('document')).toBeNull()
  })
  it('reads the shipped header pictures', async () => {
    const { loadHeaderImage } = await import('./header-image')
    const { RICH } = await import('./automations')
    for (const spec of Object.values(RICH)) {
      if (spec!.image === null) continue
      const image = await loadHeaderImage(spec!.image)
      expect(image?.type).toBe('image/jpeg')
      expect(image!.bytes.byteLength).toBeLessThan(2 * 1024 * 1024)
    }
    expect(await loadHeaderImage('/../etc/passwd')).toBeNull()
  })
})
