/**
 * One-time data job (Ziad, 1–2 Jan 2027: «في الموقع يبقى فيه 6 ساعات ويبقى
 * فيه 10 ساعات … بناء على السيارات اللي موجودة في الموقع بس», then the
 * company's price sheet «أسعار الشركة لتأجير السيارات (Agent Rate)» and its
 * «أسعار Balitrips (+10%)» — the earlier Midori sheet «سعر عالي وثابت» is
 * dropped): every car already on the site is hired for 6 or 10 hours,
 * nothing else, the same price in every zone. No car is added or removed.
 *
 * The company's agent rates (IDR) with the site's +10% markup, converted at
 * the Studio rate like every IDR car (the sheet's «+10%» column):
 *
 *   Avanza (both cards)          750,000 /   900,000, extra hour  90,000
 *   Hiace                      1,050,000 / 1,350,000, extra hour 135,000
 *   Alphard 2020–2022 (Transformer) 2,300,000 / 2,700,000, extra 270,000
 *   Alphard hybrid (Facelift 2024)  3,700,000 / 5,200,000, extra 520,000
 *   Red Marvia classic         4,800,000 / 6,000,000 (its extra hour kept)
 *
 * The Mercedes S400 is not on the sheet: the owner's post, 10 hours SAR
 * 3,350, 6 hours = 5 hours (2,233) + one extra hour (335) = 2,568.
 *
 * Cars missing from the table are skipped. Runs once (marker row), advisory
 * lock, one transaction, audit rows, never fails the deploy.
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
  overtimeCostMinor: number | null
}

const idr = (six: number, ten: number, extra: number | null): Plan => ({
  costCurrency: 'IDR',
  markupPct: 10,
  costs: everyZone(six * 100, ten * 100),
  overtimeCostMinor: extra === null ? null : extra * 100,
})

/** Minor units: SAR halalas, IDR ×100. `null` overtime = keep the car's. */
export const PLANS: Record<string, Plan> = {
  standard: idr(750_000, 900_000, 90_000),
  'midori-avanza': idr(750_000, 900_000, 90_000),
  hiace: idr(1_050_000, 1_350_000, 135_000),
  alphard: idr(2_300_000, 2_700_000, 270_000),
  'alphard-hybrid': idr(3_700_000, 5_200_000, 520_000),
  classic: idr(4_800_000, 6_000_000, null),
  s400: {
    costCurrency: 'SAR',
    markupPct: 0,
    costs: everyZone(2_568_00, 3_350_00),
    overtimeCostMinor: 335_00,
  },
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
        const plan = PLANS[row.key]
        if (!plan) {
          log(`left alone: ${row.key}`)
          continue
        }
        changes.push({
          row,
          plan: { ...plan, overtimeCostMinor: plan.overtimeCostMinor ?? row.overtime_cost_minor },
        })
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
