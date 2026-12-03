/**
 * Fixed landmarks drawn on the map whatever categories are chosen (owner,
 * 1 Dec 2026: «نسينا شي مهم في الخريطة — المطار، حطوه وحط عليه علامة طياره»).
 *
 * They are not map places: no card, no lock, no category chip. Each one is a
 * round badge with its own icon and its name under it in the page language.
 */

/** Lucide «plane» (lucide.dev, ISC licence), one 24×24 stroke path. */
export const PLANE_PATH =
  'M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z'

export interface Landmark {
  key: string
  name: { en: string; ar: string; id: string }
  lat: number
  lon: number
  color: string
  path: string
}

export const LANDMARKS: readonly Landmark[] = [
  {
    key: 'airport',
    // I Gusti Ngurah Rai International Airport (DPS), at the terminals.
    name: {
      en: 'Bali Airport (DPS)',
      ar: 'مطار بالي الدولي',
      id: 'Bandara I Gusti Ngurah Rai',
    },
    lat: -8.7467,
    lon: 115.168,
    color: '#1e2a47',
    path: PLANE_PATH,
  },
]

export interface LandmarkPoint {
  key: string
  name: string
  lat: number
  lon: number
}

/** The landmarks with their names in the page language. */
export function landmarkPoints(locale: string): LandmarkPoint[] {
  const lang = locale === 'ar' || locale === 'id' ? locale : 'en'
  return LANDMARKS.map((one) => ({
    key: one.key,
    name: one.name[lang],
    lat: one.lat,
    lon: one.lon,
  }))
}

/** MapLibre image id of a landmark's badge. */
export const landmarkImageId = (key: string) => `mx-mark-${key}`
