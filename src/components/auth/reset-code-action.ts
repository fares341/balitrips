'use server'

/**
 * «نسيت كلمة المرور» for a mobile number (owner, Dec 2026): a WhatsApp code
 * instead of a reset link. Meta rejects password-reset links in WhatsApp
 * templates, and the code template is the one already approved for sign-up.
 *
 *   1. `sendResetCodeAction` — a code to the number, when it belongs to an
 *      account. The answer is the same whether it does or not, so the form
 *      cannot be used to find out which numbers are registered.
 *   2. `resetWithCodeAction` — the code and the new password. On success the
 *      password is replaced, every session is ended (as the link reset does)
 *      and the number counts as verified: the code just proved it.
 *
 * While no WhatsApp channel is set up, step one answers `off` and the form
 * uses the reset link as before.
 */

import { and, eq, isNull } from 'drizzle-orm'
import { headers } from 'next/headers'
import { getLocale } from 'next-intl/server'

import { db } from '@/db'
import { sessions, users } from '@/db/schema'
import { isValidE164, normalizePhone } from '@/lib/auth/phone'
import { auth } from '@/lib/auth/server'
import { checkPhoneCode, issuePhoneCode, signupCodeRequired } from '@/lib/auth/signup-code'
import { consumeRateLimit } from '@/lib/rate-limit'
import { clientIp } from '@/lib/security/ip'
import { messageLocale } from '@/lib/whatsapp/automations'

import { MAX_PASSWORD_LENGTH } from './schemas'

const MIN_PASSWORD_LENGTH = 8

export type ResetCodeState =
  | { status: 'sent' }
  | { status: 'off' }
  | { status: 'done' }
  | { status: 'error'; messageKey: string }

async function ip(): Promise<string> {
  return clientIp(await headers()) ?? 'unknown'
}

async function accountFor(phone: string) {
  const [row] = await db
    .select({ id: users.id, locale: users.locale, verifiedAt: users.phoneVerifiedAt })
    .from(users)
    .where(and(eq(users.phoneNormalized, phone), isNull(users.deletedAt)))
    .limit(1)
  return row ?? null
}

export async function sendResetCodeAction(input: { phone: string }): Promise<ResetCodeState> {
  const phone = normalizePhone(typeof input?.phone === 'string' ? input.phone : '')
  if (phone === null || !isValidE164(phone)) {
    return { status: 'error', messageKey: 'auth_err_phone_intl' }
  }
  if (!(await signupCodeRequired())) return { status: 'off' }

  const limit = await consumeRateLimit('otpSend', await ip())
  if (!limit.allowed) return { status: 'error', messageKey: 'auth_code_too_many' }

  const account = await accountFor(phone)
  if (account !== null) {
    const result = await issuePhoneCode(
      'reset',
      phone,
      null,
      messageLocale(account.locale ?? (await getLocale())),
    )
    if (result.status !== 'sent' && result.status !== 'wait') {
      console.info('[reset-code] not sent', { status: result.status })
    }
  }
  // Same answer either way (see the header).
  return { status: 'sent' }
}

export async function resetWithCodeAction(input: {
  phone: string
  code: string
  password: string
}): Promise<ResetCodeState> {
  const phone = normalizePhone(typeof input?.phone === 'string' ? input.phone : '')
  const password = typeof input?.password === 'string' ? input.password : ''
  const code = typeof input?.code === 'string' ? input.code : ''
  if (phone === null || !isValidE164(phone)) {
    return { status: 'error', messageKey: 'auth_err_phone_intl' }
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { status: 'error', messageKey: 'auth_err_pw_short' }
  }
  if (password.length > MAX_PASSWORD_LENGTH) return { status: 'error', messageKey: 'co_err_long' }

  const limit = await consumeRateLimit('otpVerify', await ip())
  if (!limit.allowed) return { status: 'error', messageKey: 'auth_code_too_many' }

  const checked = await checkPhoneCode('reset', phone, code)
  if (checked !== 'ok') {
    return {
      status: 'error',
      messageKey: checked === 'wrong' ? 'auth_err_code_invalid' : 'auth_err_code_expired',
    }
  }
  const account = await accountFor(phone)
  // A code only ever goes to a number with an account; gone since: same as wrong.
  if (account === null) return { status: 'error', messageKey: 'auth_err_code_expired' }

  const ctx = await auth.$context
  const hash = await ctx.password.hash(password)
  const credential = (await ctx.internalAdapter.findAccounts(account.id)).find(
    (one) => one.providerId === 'credential',
  )
  if (credential) await ctx.internalAdapter.updatePassword(account.id, hash)
  else {
    // Signed up with Google / Apple: this adds a password to the account.
    await ctx.internalAdapter.linkAccount({
      userId: account.id,
      providerId: 'credential',
      accountId: account.id,
      password: hash,
    })
  }
  await db.delete(sessions).where(eq(sessions.userId, account.id))
  if (account.verifiedAt === null) {
    await db.update(users).set({ phoneVerifiedAt: new Date() }).where(eq(users.id, account.id))
  }
  return { status: 'done' }
}
