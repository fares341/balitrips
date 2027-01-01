/**
 * One-time data job (Ziad, 1 Jan 2027: «دي أسعارنا … في الموقع يبقى فيه 6
 * ساعات ويبقى فيه 10 ساعات … بناء على السيارات اللي موجودة في الموقع بس»):
 * every car already on the site is hired for 6 or 10 hours, nothing else,
 * the same price in every zone. No car is added or removed.
 *
 *  - Avanza (both cards) and the Hiace: «سعرنا» on the Bali Midori sheet
 *    (24 Dec 2026, their price + 10%), SAR, no further markup —
 *    Avanza 199 / 214, Hiace 281 / 321;
 *  - Alphard 2020–2022 and the new Alphard hybrid: the Bali Midori agreement
 *    (agent rates, IDR): 6 hours = half a day (5 h) + one extra hour, 10
 *    hours = the full day, +10% like the sheet, at the Studio rate —
 *    Alphard Transformer 2,570,000 / 2,700,000, Alphard 2024 (the closest
 *    the agreement names to the hybrid) 4,220,000 / 5,200,000;
 *  - Mercedes S400: the owner's post, 10 hours SAR 3,350, 6 hours = 5 hours
 *    (2,233) + one extra hour (335) = 2,568;
 *  - the Marvia classic: its 6 hours stay; 10 hours = its 8 hours + two
 *    extra hours (its overtime cost); the 8-hour option goes.
 *
 * Each extra hour is 10% of the 10-hour price (the agreement's rule). Cars
 * missing from the table are skipped. Runs once (marker row), advisory lock,
 * one transaction, audit rows, never fails the deploy.
 *
 *   tsx --conditions=react-server --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/data-jobs/cars-6-10-jan2027.ts [--dry-run] [--strict]
 */

import postgres from 'postgres'

import { writeAudit } from '@/app/(admin)/_lib/audit'
import type { AdminSession } from '@/app/(admin)/_lib/session'
import { TRANSPORT_ZONE_KEYS } from '@/lib/transport/price'

const MARKER = 'datajob.cars-6-10-2027-01'
const LOCK_KEY = 2027010102

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const strict = argv.includes('--strict')
const log = (...parts: unknown[]) => console.log('[cars-6-10]', ...parts)

const SYSTEM: AdminSession = {
  userId: null as unknown as string,
  email: 'system@data-job',
  name: 'data job: cars 6 and 10 hours',
  role: 'admin',
  sessionId: 'data-job',
  ipAddress: null,
}

type Costs = Record<string, Record<string, number>>

const everyZone = (six: number, ten: number): Costs =>
  Object.fromEntries(TRANSPORT_ZONE_KEYS.map((zone) => [zone, { '6': six, '10': ten }]))

type Plan = {
  costCurrency: 'SAR' | 'IDR'
  markupPct: number
  costs: Costs
  overtimeCostMinor: number
}

/** Minor units: SAR halalas, IDR ×100. */
export const FLAT: Record<string, Plan> = {
  standard: {
    costCurrency: 'SAR',
    markupPct: 0,
    costs: everyZone(199_00, 214_00),
    overtimeCostMinor: 22_00,
  },
  'midori-avanza': {
    costCurrency: 'SAR',
    markupPct: 0,
    costs: everyZone(199_00, 214_00),
    overtimeCostMinor: 22_00,
  },
  hiace: {
    costCurrency: 'SAR',
    markupPct: 0,
    costs: everyZone(281_00, 321_00),
    overtimeCostMinor: 33_00,
  },
  alphard: {
    costCurrency: 'IDR',
    markupPct: 10,
    costs: everyZone(2_570_000_00, 2_700_000_00),
    overtimeCostMinor: 270_000_00,
  },
  'alphard-hybrid': {
    costCurrency: 'IDR',
    markupPct: 10,
    costs: everyZone(4_220_000_00, 5_200_000_00),
    overtimeCostMinor: 520_000_00,
  },
  s400: {
    costCurrency: 'SAR',
    markupPct: 0,
    costs: everyZone(2_568_00, 3_350_00),
    overtimeCostMinor: 335_00,
  },
}

/** The classic: 6 hours kept, 10 hours = 8 hours + two extra hours. */
export function classic6and10(costs: Costs, overtime: number): Costs | null {
  const out: Costs = {}
  for (const [zone, byHours] of Object.entries(costs)) {
    const six = byHours['6']
    const eight = byHours['8']
    if (typeof six !== 'number' || typeof eight !== 'number') return null
    out[zone] = { '6': six, '10': eight + 2 * overtime }
  }
  return Object.keys(out).length > 0 ? out : null
}

type Row = {
  id: string
  key: string
  pricing: string
  cost_currency: string
  markup_pct: number
  costs: Costs
  overtime_cost_minor: number | null
}

async function main(): Promise<number> {
  const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1 })
  try {
    if ((await sql`select 1 from site_settings where key = ${MARKER}`).length > 0) {
      log('already done — nothing to do')
      return 0
    }
    const [lock] = await sql<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_KEY}) as ok`
    if (!lock?.ok) return 0
    try {
      const rows = await sql<Row[]>`
        select id, key, pricing, cost_currency, markup_pct, costs, overtime_cost_minor
        from transport_vehicles`
      const changes: { row: Row; plan: Plan }[] = []
      for (const row of rows) {
        const flat = FLAT[row.key]
        if (flat) {
          changes.push({ row, plan: flat })
          continue
        }
        if (row.key === 'classic' && row.overtime_cost_minor) {
          const costs = classic6and10(row.costs, row.overtime_cost_minor)
          if (costs)
            changes.push({
              row,
              plan: {
                costCurrency: row.cost_currency as 'SAR' | 'IDR',
                markupPct: row.markup_pct,
                costs,
                overtimeCostMinor: row.overtime_cost_minor,
              },
            })
          continue
        }
        log(`left alone: ${row.key}`)
      }
      log(`cars to change: ${changes.map((c) => c.row.key).join(', ') || 'none'}`)
      if (dryRun) {
        for (const { row, plan } of changes) log(row.key, JSON.stringify(plan.costs.kuta))
        return 0
      }

      await sql.begin(async (tx) => {
        for (const { row, plan } of changes) {
          await tx`
            update transport_vehicles set
              pricing = 'hours',
              cost_currency = ${plan.costCurrency},
              markup_pct = ${plan.markupPct},
              costs = ${tx.json(plan.costs as never)},
              overtime_cost_minor = ${plan.overtimeCostMinor},
              updated_at = now()
            where id = ${row.id}`
          await writeAudit({
            actor: SYSTEM,
            action: 'transport.update',
            entityType: 'transport_vehicle',
            entityId: row.id,
            before: {
              pricing: row.pricing,
              costCurrency: row.cost_currency,
              markupPct: row.markup_pct,
              costs: row.costs,
              overtimeCostMinor: row.overtime_cost_minor,
            },
            after: { pricing: 'hours', ...plan, source: 'data-job' },
          })
        }
        await tx`insert into site_settings (key, value)
                 values (${MARKER}, ${tx.json({ doneAt: new Date().toISOString(), cars: changes.length } as never)})`
      })
      return 0
    } finally {
      await sql`select pg_advisory_unlock(${LOCK_KEY})`
    }
  } finally {
    await sql.end()
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('[cars-6-10] FAILED:', error instanceof Error ? error.message : error)
    process.exit(strict ? 1 : 0)
  })
