/**
 * One-time data job (owner, 4 Dec 2026): Bali Trips' new WhatsApp number,
 * +966 55 247 2655, everywhere the site prints or links one (footer, the
 * floating button, /contact, «ask an expert»).
 *
 * The number lives in Studio → Configuration → Contact (`site_settings`
 * key `contact`); the code's fallback already carries the new one. This job
 * moves a saved setting that still holds the old number (+966 54 881 6380),
 * or saves one when none exists (a saved row also outranks an old
 * NEXT_PUBLIC_WHATSAPP_NUMBER on the server). A different number saved in the
 * Studio is the owner's choice and is left alone.
 *
 * SAFETY (same pattern as recategorize-services.ts): runs once (marker row),
 * advisory lock, one transaction, audit row, never fails the deploy, runs
 * before `next build` so the prerendered pages carry the new number.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/whatsapp-number-dec2026.ts [--dry-run] [--strict]
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import {
  DEFAULT_CONTACT_EMAIL,
  DEFAULT_WHATSAPP_DISPLAY,
  DEFAULT_WHATSAPP_NUMBER,
  PREVIOUS_WHATSAPP_NUMBER,
} from '@/components/layout/contact-config'
import { db } from '@/db'
import { siteSettings } from '@/db/schema'

export const MARKER = 'datajob.whatsapp-number-2026-12'
const LOCK_KEY = 2026120402

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[whatsapp-number]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: WhatsApp number',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

async function markerExists(): Promise<boolean> {
  const rows = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(eq(siteSettings.key, MARKER))
  return rows.length > 0
}

async function run(): Promise<string> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, 'contact'))
    .limit(1)
  const before = (row?.value ?? null) as Record<string, unknown> | null
  const saved = typeof before?.whatsappNumber === 'string' ? before.whatsappNumber : null
  if (saved !== null && saved !== PREVIOUS_WHATSAPP_NUMBER) {
    return `the Studio holds another number (${saved}) — left as it is`
  }
  const after = {
    supportEmail: DEFAULT_CONTACT_EMAIL,
    ...(before ?? {}),
    whatsappNumber: DEFAULT_WHATSAPP_NUMBER,
    whatsappDisplay: DEFAULT_WHATSAPP_DISPLAY,
  }
  if (dryRun) return `would set ${DEFAULT_WHATSAPP_DISPLAY} (${row ? 'update' : 'new row'})`
  await db.transaction(async (tx) => {
    await tx
      .insert(siteSettings)
      .values({ key: 'contact', value: after })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value: after, updatedAt: new Date() },
      })
    await writeAudit(
      {
        actor: SYSTEM,
        action: 'settings.contact',
        entityType: 'site_setting',
        entityId: null,
        before,
        after,
      },
      tx,
    )
  })
  return `set ${DEFAULT_WHATSAPP_DISPLAY} (${row ? 'updated' : 'new row'})`
}

async function main(): Promise<number> {
  if (await markerExists()) {
    log(`already done (${MARKER}) — nothing to do`)
    return 0
  }
  const lockConn = postgres(process.env.DATABASE_URL ?? '', { max: 1 })
  const [lock] = await lockConn<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_KEY}) as ok`
  if (!lock?.ok) {
    log('another run holds the lock — skipping')
    await lockConn.end()
    return 0
  }
  try {
    if (await markerExists()) return 0
    const result = await run()
    log(result)
    if (dryRun) return 0
    await db
      .insert(siteSettings)
      .values({ key: MARKER, value: { doneAt: new Date().toISOString(), result } })
    return 0
  } finally {
    await lockConn`select pg_advisory_unlock(${LOCK_KEY})`
    await lockConn.end()
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('[whatsapp-number] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
