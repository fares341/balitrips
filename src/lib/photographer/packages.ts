/**
 * The private photographer (partner proposal, 4 Dec 2026; owner, 8 Dec 2026).
 *
 * Sold as one hidden activity (`bali-photographer`) whose four packages are
 * activity tiers — Studio edits prices and texts there. This file holds what
 * the catalogue cannot: each package's booking notice and where it can go.
 *
 *  - Sessions (1 h) and the half day: South Bali and Ubud only.
 *  - North and East Bali: the full day only.
 *  - Notice: sessions 3 days (the partner asks 2–3), tours 7 days.
 */

import type { Localized } from '@/db/schema/_shared'

export const PHOTOGRAPHER_SLUG = 'bali-photographer'

export type PhotoArea = 'south' | 'north'

export interface PhotoPackage {
  key: string
  name: Localized
  duration: Localized
  /** What the traveller receives. */
  gets: Localized
  /** Seed price, SAR halalas (Studio is the live source). */
  priceMinor: number
  /** Days of notice before the shoot date. */
  noticeDays: number
  areas: readonly PhotoArea[]
  /** A video comes with it. */
  video: boolean
}

const L = (ar: string, en: string, id: string): Localized => ({ ar, en, id })

export const PHOTO_PACKAGES: readonly PhotoPackage[] = [
  {
    key: 'session',
    name: L('جلسة تصوير', 'Photo session', 'Sesi foto'),
    duration: L('ساعة واحدة', '1 hour', '1 jam'),
    gets: L('20 صورة معدّلة', '20 edited photos', '20 foto hasil edit'),
    priceMinor: 50_000,
    noticeDays: 3,
    areas: ['south'],
    video: false,
  },
  {
    key: 'photo-video',
    // Owner, 9 Dec 2026: the video is a montage made from the session's
    // photos (1–2 min), not a separate video shoot.
    name: L('صور مع فيديو مونتاج', 'Photos + montage video', 'Foto + video montase'),
    duration: L('ساعة واحدة', '1 hour', '1 jam'),
    gets: L(
      '20 صورة معدّلة وفيديو مونتاج من صورك مدته دقيقة إلى دقيقتين',
      '20 edited photos + a 1–2 minute montage video made from them',
      '20 foto hasil edit + video montase 1–2 menit dari foto Anda',
    ),
    priceMinor: 80_000,
    noticeDays: 3,
    areas: ['south'],
    video: true,
  },
  {
    key: 'half-day',
    name: L('جولة نصف يوم', 'Half-day tour', 'Tur setengah hari'),
    duration: L('4 ساعات', '4 hours', '4 jam'),
    gets: L('60 صورة معدّلة', '60 edited photos', '60 foto hasil edit'),
    priceMinor: 112_500,
    noticeDays: 7,
    areas: ['south'],
    video: false,
  },
  {
    key: 'full-day',
    name: L('جولة يوم كامل', 'Full-day tour', 'Tur sehari penuh'),
    duration: L('10 ساعات', '10 hours', '10 jam'),
    gets: L('120 صورة معدّلة', '120 edited photos', '120 foto hasil edit'),
    priceMinor: 175_000,
    noticeDays: 7,
    areas: ['south', 'north'],
    video: false,
  },
]

export function photoPackage(key: string): PhotoPackage | undefined {
  return PHOTO_PACKAGES.find((p) => p.key === key)
}

/** YYYY-MM-DD of today + `days` in Bali (UTC+8). */
export function earliestDate(noticeDays: number, now: Date = new Date()): string {
  const bali = new Date(now.getTime() + 8 * 3_600_000)
  bali.setUTCDate(bali.getUTCDate() + noticeDays)
  return bali.toISOString().slice(0, 10)
}

/** Whether a package can be booked for that area and first date. */
export function packageAllows(
  pkg: PhotoPackage,
  area: PhotoArea,
  firstDate: string,
  now: Date = new Date(),
): 'ok' | 'area' | 'notice' {
  if (!pkg.areas.includes(area)) return 'area'
  if (firstDate < earliestDate(pkg.noticeDays, now)) return 'notice'
  return 'ok'
}
