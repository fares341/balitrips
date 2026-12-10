'use server'

import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { db } from '@/db'
import { siteSettings, transportVehicles } from '@/db/schema'
import { assertPriceChangeAllowed } from '@/lib/auth/price-guard'
import { DAY, HOURLY_OPTIONS, TRANSPORT_ZONES } from '@/lib/transport/price'
import { transportSchema } from '@/lib/transport/setting'

import { adminHref } from '../../_lib/admin-path'
import { writeAudit } from '../../_lib/audit'
import { fbool, fint, flocalizedRequired, fstr } from '../../_lib/form'
import { getAdminI18n } from '../../_lib/i18n'
import { errorMessage, isRedirectError, withOutcome } from '../../_lib/result'
import { requireCapability } from '../../_lib/session'

const LIST = adminHref('/vehicles')

type Outcome = { ok: string } | { err: string }

/** "2,250,000" / "137.5" / Arabic digits → a number; blank → null. */
function amount(form: FormData, name: string): number | null {
  const raw = (form.get(name) ?? '')
    .toString()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,\s٬]/g, '')
    .replace('٫', '.')
    .trim()
  if (raw === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) throw new Error(`«${raw}»`)
  return value
}

/** The activity pages are prerendered: a new price must reach them now. */
function refreshActivityPages() {
  revalidatePath('/[locale]/activities/[slug]', 'page')
}

/**
 * One car of «سيارات صفحة الفعالية»: its name, picture, seats, how it is
 * priced, the markup and what it costs Bali Trips in each zone.
 */
export async function saveTransportCar(id: string, form: FormData): Promise<void> {
  const session = await requireCapability('content.write')
  const { t } = await getAdminI18n()
  let outcome: Outcome
  try {
    const pricing = fstr(form, 'pricing') === 'hours' ? 'hours' : 'day'
    const statusRaw = fstr(form, 'status')
    const status = statusRaw === 'soon' || statusRaw === 'hidden' ? statusRaw : 'active'
    const costCurrency = fstr(form, 'costCurrency') === 'IDR' ? 'IDR' : 'SAR'
    const capacity = fint(form, 'capacity', 4, t('trn.capacity'))
    if (capacity < 1 || capacity > 60) throw new Error(t('trn.err_capacity'))
    const markupPct = amount(form, 'markupPct') ?? 0
    if (markupPct > 300) throw new Error(t('trn.err_markup'))
    const hours = pricing === 'hours' ? HOURLY_OPTIONS.map(String) : [String(DAY)]
    const costs: Record<string, Record<string, number>> = {}
    for (const zone of TRANSPORT_ZONES) {
      for (const h of hours) {
        const value = amount(form, `cost_${zone.key}_${h}`)
        if (value === null || value === 0) continue
        costs[zone.key] = { ...(costs[zone.key] ?? {}), [h]: Math.round(value * 100) }
      }
    }
    const overtime = amount(form, 'overtime')
    const imageUrl = fstr(form, 'imageUrl')
    if (imageUrl !== null && !/^(\/|https:\/\/)\S+$/.test(imageUrl))
      throw new Error(t('trn.err_image'))
    const values = {
      key:
        (fstr(form, 'key') ?? '')
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, '-')
          .slice(0, 48) || `car-${Date.now()}`,
      name: flocalizedRequired(form, 'name', t('trn.name')),
      imageUrl,
      capacity,
      pricing,
      status,
      costCurrency,
      markupPct,
      costs,
      overtimeCostMinor: overtime === null || overtime === 0 ? null : Math.round(overtime * 100),
      sortOrder: fint(form, 'sortOrder', 0, t('common.order')),
      luxury: form.get('luxury') === 'on',
    }
    await db.transaction(async (tx) => {
      const before =
        id === 'new'
          ? null
          : ((
              await tx.select().from(transportVehicles).where(eq(transportVehicles.id, id)).limit(1)
            )[0] ?? null)
      if (id !== 'new' && !before) throw new Error(t('trn.err_gone'))
      // A cost and a markup are prices: read-only without `prices.write`.
      assertPriceChangeAllowed(
        session.role,
        before,
        values,
        before
          ? ['costs', 'markupPct', 'costCurrency', 'overtimeCostMinor']
          : ['costs', 'markupPct'],
        t('team.err_prices'),
      )
      const [row] =
        id === 'new'
          ? await tx.insert(transportVehicles).values(values).returning()
          : await tx
              .update(transportVehicles)
              .set(values)
              .where(eq(transportVehicles.id, id))
              .returning()
      await writeAudit(
        {
          actor: session,
          action: id === 'new' ? 'transport.create' : 'transport.update',
          entityType: 'transport_vehicle',
          entityId: row?.id ?? null,
          before,
          after: row ?? null,
        },
        tx,
      )
    })
    refreshActivityPages()
    outcome = { ok: t('trn.ok_saved') }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(`${withOutcome(LIST, outcome)}#transport`)
}

/** Studio → Transport: on/off, and the IDR rate an IDR cost is converted at. */
export async function saveTransportSettings(form: FormData): Promise<void> {
  const session = await requireCapability('prices.write')
  const { t } = await getAdminI18n()
  let outcome: Outcome
  try {
    const value = transportSchema.parse({
      enabled: fbool(form, 'enabled'),
      idrPerSar: amount(form, 'idrPerSar') ?? undefined,
    })
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(siteSettings).where(eq(siteSettings.key, 'transport'))
      await tx
        .insert(siteSettings)
        .values({ key: 'transport', value, updatedByActorId: session.userId })
        .onConflictDoUpdate({
          target: siteSettings.key,
          set: { value, updatedByActorId: session.userId, updatedAt: new Date() },
        })
      await writeAudit(
        {
          actor: session,
          action: 'settings.transport',
          entityType: 'site_setting',
          entityId: null,
          before: (before?.value as Record<string, unknown> | undefined) ?? null,
          after: value,
        },
        tx,
      )
    })
    refreshActivityPages()
    outcome = { ok: t('trn.ok_settings') }
  } catch (error) {
    if (isRedirectError(error)) throw error
    outcome = { err: errorMessage(error) }
  }
  redirect(`${withOutcome(LIST, outcome)}#transport`)
}
