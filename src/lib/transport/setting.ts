import { z } from 'zod'

import { DEFAULT_IDR_PER_SAR } from './price'

/**
 * Studio → Transport: the rate an IDR car cost (the Marvia classic) is
 * converted at, and whether the activity page offers a car at all. Kept
 * apart from the display currencies table on purpose: that one rounds for
 * the visitor's headline; this one decides what Bali Trips charges.
 */
export const transportSchema = z.object({
  enabled: z.boolean().default(true),
  idrPerSar: z.number().positive().finite().max(1_000_000).default(DEFAULT_IDR_PER_SAR),
})

export type TransportSetting = z.infer<typeof transportSchema>

export const TRANSPORT_DEFAULT: TransportSetting = { enabled: true, idrPerSar: DEFAULT_IDR_PER_SAR }
