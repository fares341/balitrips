/**
 * The WhatsApp code a new customer enters to create an account (owner,
 * Dec 2026). The number is proven BEFORE the account exists:
 *
 *   1. `issueSignupCode` sends 6 digits to the number (WhatsApp; the email
 *      typed in the form when WhatsApp fails) and keeps only their hash.
 *   2. The sign-up request carries the code; `verifySignupCode` (auth hook)
 *      checks it and leaves a short-lived «proven» mark for the number.
 *   3. The user-create hook takes that mark and stores `phone_verified_at`.
 *
 * Limits: a code lasts 10 minutes, one send per minute, five sends a day per
 * number, five wrong tries per code (a resend keeps the count). Everything
 * for one number runs under one advisory lock, so parallel requests cannot
 * slip past a limit. While no WhatsApp channel is set up the whole step is
 * skipped and sign-up works as before.
 */

import { createHash, randomInt } from 'node:crypto'

import { desc, eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { verifications } from '@/db/schema'
import type { Locale } from '@/i18n/config'
import { renderNotificationEmail } from '@/lib/email/templates'

import { sendEmail } from './email'
import { securityChannelReady, sendSecurityMessage } from './otp-send'

export const SIGNUP_CODE_TTL_MS = 10 * 60_000
export const SIGNUP_RESEND_AFTER_MS = 60_000
const MAX_ATTEMPTS = 5
const DAILY_SENDS = 5
const DAY_MS = 24 * 3600_000
/** How long a proven number may wait for its sign-up request. */
const PROVEN_TTL_MS = 15 * 60_000

/**
 * What the code is for. `reset`: a phone account's new password (owner,
 * Dec 2026 — Meta refuses reset LINKS in templates, so the same code
 * template proves the number instead). Each purpose has its own code and
 * its own daily count.
 */
export type CodePurpose = 'signup' | 'reset'

const codeId = (phone: string, purpose: CodePurpose = 'signup') =>
  purpose === 'signup' ? `signup-otp:${phone}` : `${purpose}-otp:${phone}`
const countId = (phone: string, purpose: CodePurpose = 'signup') =>
  purpose === 'signup' ? `signup-otp-count:${phone}` : `${purpose}-otp-count:${phone}`
const provenId = (phone: string) => `signup-ok:${phone}`
const hashCode = (phone: string, code: string, purpose: CodePurpose = 'signup') =>
  createHash('sha256').update(`${purpose}:${phone}:${code}`).digest('hex')

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

interface Stored {
  hash: string
  attempts: number
  sentAt: number
}

function parseStored(value: string): Stored | null {
  try {
    const parsed = JSON.parse(value) as Stored
    return typeof parsed.hash === 'string' ? parsed : null
  } catch {
    return null
  }
}

async function readRow(tx: Tx, identifier: string) {
  const [row] = await tx
    .select({ value: verifications.value, expiresAt: verifications.expiresAt })
    .from(verifications)
    .where(eq(verifications.identifier, identifier))
    .orderBy(desc(verifications.expiresAt))
    .limit(1)
  if (!row || row.expiresAt.getTime() < Date.now()) return null
  return row
}

async function replaceRow(tx: Tx, identifier: string, value: string, expiresAt: Date) {
  await tx.delete(verifications).where(eq(verifications.identifier, identifier))
  await tx.insert(verifications).values({ identifier, value, expiresAt })
}

const lock = (tx: Tx, phone: string, purpose: CodePurpose = 'signup') =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${codeId(phone, purpose)}))`)

/** Whether sign-up asks for a code right now (a WhatsApp channel is set up). */
export function signupCodeRequired(): Promise<boolean> {
  return securityChannelReady('phone_otp')
}

export type IssueResult =
  | { status: 'sent'; via: 'whatsapp' | 'email' }
  | { status: 'wait'; seconds: number }
  | { status: 'limit' | 'failed' | 'off' }

/** Send a fresh code to `phone` (E.164). `email`: the fallback when WhatsApp fails. */
export function issueSignupCode(
  phone: string,
  email: string | null,
  locale: Locale,
): Promise<IssueResult> {
  return issuePhoneCode('signup', phone, email, locale)
}

/** Send a fresh `purpose` code to `phone`; `email`: the fallback when WhatsApp fails. */
export async function issuePhoneCode(
  purpose: CodePurpose,
  phone: string,
  email: string | null,
  locale: Locale,
): Promise<IssueResult> {
  if (!(await signupCodeRequired())) return { status: 'off' }
  return db.transaction(async (tx): Promise<IssueResult> => {
    await lock(tx, phone, purpose)
    const previousRow = await readRow(tx, codeId(phone, purpose))
    const previous = previousRow ? parseStored(previousRow.value) : null
    if (previous !== null) {
      const waited = Date.now() - previous.sentAt
      if (waited < SIGNUP_RESEND_AFTER_MS) {
        return { status: 'wait', seconds: Math.ceil((SIGNUP_RESEND_AFTER_MS - waited) / 1000) }
      }
      if (previous.attempts >= MAX_ATTEMPTS) return { status: 'limit' }
    }
    const countRow = await readRow(tx, countId(phone, purpose))
    const sentToday = countRow ? Number.parseInt(countRow.value, 10) || 0 : 0
    if (sentToday >= DAILY_SENDS) return { status: 'limit' }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    let via: 'whatsapp' | 'email' | null = null
    const whatsapp = await sendSecurityMessage('phone_otp', phone, { code }, locale)
    if (whatsapp.sent) via = 'whatsapp'
    else if (email !== null) {
      const rendered = renderNotificationEmail({
        locale,
        name: null,
        type: purpose === 'signup' ? 'signup_code' : 'reset_code',
        params: { code },
        url: null,
      })
      try {
        await sendEmail({ to: email, ...rendered })
        via = 'email'
      } catch (error) {
        console.error('[signup-code] email fallback failed', error)
      }
    }
    if (via === null) return { status: 'failed' }

    const now = Date.now()
    const stored: Stored = {
      hash: hashCode(phone, code, purpose),
      attempts: previous?.attempts ?? 0,
      sentAt: now,
    }
    await replaceRow(
      tx,
      codeId(phone, purpose),
      JSON.stringify(stored),
      new Date(now + SIGNUP_CODE_TTL_MS),
    )
    await replaceRow(
      tx,
      countId(phone, purpose),
      String(sentToday + 1),
      countRow?.expiresAt ?? new Date(now + DAY_MS),
    )
    return { status: 'sent', via }
  })
}

export type VerifyResult = 'ok' | 'wrong' | 'expired'

/** Check `code` for `phone`; on success the number is marked proven. */
export async function verifySignupCode(phone: string, code: string): Promise<VerifyResult> {
  const result = await checkPhoneCode('signup', phone, code)
  if (result === 'ok') {
    await db.transaction((tx) =>
      replaceRow(tx, provenId(phone), '1', new Date(Date.now() + PROVEN_TTL_MS)),
    )
  }
  return result
}

/** Check (and on success spend) a `purpose` code for `phone`. */
export async function checkPhoneCode(
  purpose: CodePurpose,
  phone: string,
  code: string,
): Promise<VerifyResult> {
  const clean = code.replace(/\D/g, '')
  return db.transaction(async (tx): Promise<VerifyResult> => {
    await lock(tx, phone, purpose)
    const row = await readRow(tx, codeId(phone, purpose))
    const stored = row ? parseStored(row.value) : null
    if (row === null || stored === null || stored.attempts >= MAX_ATTEMPTS) return 'expired'
    if (clean.length !== 6 || hashCode(phone, clean, purpose) !== stored.hash) {
      await replaceRow(
        tx,
        codeId(phone, purpose),
        JSON.stringify({ ...stored, attempts: stored.attempts + 1 }),
        row.expiresAt,
      )
      return stored.attempts + 1 >= MAX_ATTEMPTS ? 'expired' : 'wrong'
    }
    await tx.delete(verifications).where(eq(verifications.identifier, codeId(phone, purpose)))
    return 'ok'
  })
}

/** Take (and spend) the «proven» mark for `phone`. True when it was there. */
export async function takeProvenPhone(phone: string): Promise<boolean> {
  const removed = await db
    .delete(verifications)
    .where(eq(verifications.identifier, provenId(phone)))
    .returning({ expiresAt: verifications.expiresAt })
  return removed.some((one) => one.expiresAt.getTime() >= Date.now())
}
