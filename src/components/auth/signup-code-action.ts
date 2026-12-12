'use server'

/**
 * Step one of sign-up with a phone (owner, Dec 2026): send the WhatsApp code.
 * Step two is the sign-up request itself, carrying the code (checked in the
 * auth hook, src/lib/auth/server.ts). See src/lib/auth/signup-code.ts.
 */

import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { getLocale } from 'next-intl/server'

import { db } from '@/db'
import { users } from '@/db/schema'
import { isPlaceholderEmail, isValidE164, normalizePhone } from '@/lib/auth/phone'
import { issueSignupCode } from '@/lib/auth/signup-code'
import { consumeRateLimit } from '@/lib/rate-limit'
import { clientIp } from '@/lib/security/ip'
import { messageLocale } from '@/lib/whatsapp/automations'

export type SignupCodeState =
  | { status: 'sent'; via: 'whatsapp' | 'email' }
  | { status: 'wait'; seconds: number }
  | { status: 'off' }
  | { status: 'error'; messageKey: string }

export async function sendSignupCodeAction(input: {
  phone: string
  email: string
}): Promise<SignupCodeState> {
  const phone = normalizePhone(typeof input?.phone === 'string' ? input.phone : '')
  if (phone === null || !isValidE164(phone)) {
    return { status: 'error', messageKey: 'auth_err_phone_intl' }
  }
  const rawEmail = typeof input?.email === 'string' ? input.email.trim().slice(0, 254) : ''
  const email =
    rawEmail !== '' && rawEmail.includes('@') && !isPlaceholderEmail(rawEmail) ? rawEmail : null

  const limit = await consumeRateLimit('otpSend', clientIp(await headers()) ?? 'unknown')
  if (!limit.allowed) return { status: 'error', messageKey: 'auth_code_too_many' }

  // The same rule as the sign-up hook: a number proven by its owner, or the
  // only way into a phone-only account, is taken. No code is sent for it.
  const [holder] = await db
    .select({ verifiedAt: users.phoneVerifiedAt, email: users.email })
    .from(users)
    .where(eq(users.phoneNormalized, phone))
    .limit(1)
  if (
    holder &&
    (holder.verifiedAt !== null || isPlaceholderEmail(holder.email) || email === null)
  ) {
    return { status: 'error', messageKey: 'auth_err_phone_taken' }
  }

  const result = await issueSignupCode(phone, email, messageLocale(await getLocale()))
  switch (result.status) {
    case 'sent':
      return { status: 'sent', via: result.via }
    case 'wait':
      return { status: 'wait', seconds: result.seconds }
    case 'off':
      return { status: 'off' }
    case 'limit':
      return { status: 'error', messageKey: 'auth_code_too_many' }
    default:
      return { status: 'error', messageKey: 'auth_code_not_sent' }
  }
}
