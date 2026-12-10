import 'server-only'

import { asc } from 'drizzle-orm'
import { cache } from 'react'

import { readSetting } from '@/app/(admin)/_lib/settings'
import { db } from '@/db'
import { transportVehicles } from '@/db/schema'

import { asPricing, asStatus, DEFAULT_IDR_PER_SAR, type TransportCar } from './price'

export interface TransportCatalog {
  enabled: boolean
  idrPerSar: number
  cars: Map<string, TransportCar>
}

const EMPTY: TransportCatalog = { enabled: false, idrPerSar: DEFAULT_IDR_PER_SAR, cars: new Map() }

/**
 * The cars and the IDR rate, once per request. Never throws: a database
 * failure (a build without a DB, a table not migrated yet) reads as «no car
 * offered», never as a broken activity page.
 */
export const loadTransport = cache(async (): Promise<TransportCatalog> => {
  try {
    const [setting, rows] = await Promise.all([
      readSetting('transport'),
      db.select().from(transportVehicles).orderBy(asc(transportVehicles.sortOrder)),
    ])
    const cars = new Map<string, TransportCar>()
    for (const row of rows) {
      cars.set(row.id, {
        id: row.id,
        key: row.key,
        name: row.name,
        imageUrl: row.imageUrl,
        capacity: row.capacity,
        pricing: asPricing(row.pricing),
        status: asStatus(row.status),
        costCurrency: row.costCurrency,
        markupPct: row.markupPct,
        costs: row.costs ?? {},
        overtimeCostMinor: row.overtimeCostMinor,
        sortOrder: row.sortOrder,
        luxury: row.luxury,
      })
    }
    return { enabled: setting.enabled, idrPerSar: setting.idrPerSar, cars }
  } catch {
    return EMPTY
  }
})
