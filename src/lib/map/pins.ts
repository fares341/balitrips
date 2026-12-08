/**
 * Map pins, style «C» (owner's choice, 30 Nov 2026 — Apple Maps look): every
 * map category gets its own colour and a white line icon inside a round
 * badge with a white ring and a small pointer. The icons are Lucide
 * (lucide.dev, ISC licence) converted to single 24×24 stroke paths (no
 * emoji, no sprite file): the same path is drawn into the MapLibre pin
 * (canvas `Path2D`) and as inline SVG on chips and cards.
 *
 * Keys are the real `categories.key` values the map uses. Plural / singular
 * variants (`hospitals`, `cafe`) resolve through `pinKindFor`.
 */

export const PIN_KINDS = [
  'sights',
  'activities',
  'beaches',
  'markets',
  'restaurants',
  'cafes',
  'breakfast',
  'desserts',
  'waterfalls',
  'mosques',
  'malls',
  'hospital',
  'pharmacies',
  'spa',
  'kids-care',
  'beauty',
  'barbers',
  'generic',
] as const

export type PinKind = (typeof PIN_KINDS)[number]

export interface PinLook {
  /** Teardrop fill; white glyphs on it keep at least 3:1 contrast. */
  color: string
  /** 24×24 line-icon path, drawn with a round 2px white stroke. */
  path: string
}

export const PIN_LOOK: Record<PinKind, PinLook> = {
  // Lucide «mountain»
  sights: { color: '#8a5a2b', path: 'M8 3l4 8 5-5 5 15H2L8 3z' },
  // Lucide «ticket» — activities & events (owner, 8 Dec 2026: a new icon;
  // the compass of 1 Dec read as «directions», not as things to do).
  activities: {
    color: '#e07400',
    path: 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2',
  },
  // Lucide «tree-palm»
  beaches: {
    color: '#1a8fd6',
    path: 'M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14',
  },
  // Lucide «store»
  markets: {
    color: '#7b1fa2',
    path: 'M2 7l4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4M2 7h20M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7',
  },
  // Lucide «utensils»
  restaurants: {
    color: '#d9412b',
    path: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7',
  },
  // Lucide «coffee»
  cafes: {
    color: '#6d4226',
    path: 'M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1M6 2v2',
  },
  // Lucide «croissant» (owner's lists, 1 Dec 2026: breakfast)
  breakfast: {
    color: '#b07d12',
    path: 'M4.6 13.11l5.79-3.21c1.89-1.05 4.79 1.78 3.71 3.71l-3.22 5.81C8.8 23.16.79 15.23 4.6 13.11ZM10.5 9.5l-1-2.29C9.2 6.48 8.8 6 8 6H4.5C2.79 6 2 6.5 2 8.5a7.71 7.71 0 0 0 2 4.83M8 6c0-1.55.24-4-2-4-2 0-2.5 2.17-2.5 4M14.5 13.5l2.29 1c.73.3 1.21.7 1.21 1.5v3.5c0 1.71-.5 2.5-2.5 2.5a7.71 7.71 0 0 1-4.83-2M18 16c1.55 0 4-.24 4 2 0 2-2.17 2.5-4 2.5',
  },
  // Lucide «ice-cream-cone» (owner's map notes, 30 Nov 2026: desserts & ice cream)
  desserts: {
    color: '#4f5fbf',
    path: 'M7 11l4.08 10.35a1 1 0 0 0 1.84 0L17 11M17 7A5 5 0 0 0 7 7M17 7a2 2 0 0 1 0 4H7a2 2 0 0 1 0-4',
  },
  // Lucide «waves»
  waterfalls: {
    color: '#0a9396',
    path: 'M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1',
  },
  // Lucide «moon-star»
  mosques: { color: '#0f7a5c', path: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9M20 3v4M22 5h-4' },
  // Lucide «shopping-bag»
  malls: {
    color: '#c2185b',
    path: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0',
  },
  // Lucide «hospital»
  hospital: {
    color: '#d32f2f',
    path: 'M12 6v4M14 14h-4M14 18h-4M14 8h-4M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18',
  },
  // Lucide «pill»
  pharmacies: {
    color: '#3f7d20',
    path: 'M10.5 20.5l10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7ZM8.5 8.5l7 7',
  },
  // Lucide «flower-2»
  spa: {
    color: '#b05aa8',
    path: 'M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1M14 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM12 10v12M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5ZM12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5Z',
  },
  // Lucide «ferris-wheel»
  'kids-care': {
    color: '#c28500',
    path: 'M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM12 2v4M6.8 15l-3.5 2M20.7 7l-3.5 2M6.8 9 3.3 7M20.7 17l-3.5-2M9 22l3-8 3 8M8 22h8M18 18.7a9 9 0 1 0-12 0',
  },
  // Lucide «sparkles»
  beauty: {
    color: '#ad1457',
    path: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0zM20 3v4M22 5h-4M4 17v2M5 18H3',
  },
  // Lucide «scissors»
  barbers: {
    color: '#37474f',
    path: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM8.12 8.12 12 12M20 4 8.12 15.88M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM14.8 14.8 20 20',
  },
  // Lucide «map-pin»
  generic: {
    color: '#2e5e4e',
    path: 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  },
}

/** Loose key aliases (Studio keys drift between singular and plural). */
const ALIASES: Record<string, PinKind> = {
  sight: 'sights',
  temple: 'sights',
  temples: 'sights',
  landmarks: 'sights',
  activity: 'activities',
  beach: 'beaches',
  market: 'markets',
  restaurant: 'restaurants',
  food: 'restaurants',
  cafe: 'cafes',
  brunch: 'breakfast',
  dessert: 'desserts',
  sweets: 'desserts',
  'ice-cream': 'desserts',
  waterfall: 'waterfalls',
  mosque: 'mosques',
  mall: 'malls',
  shopping: 'malls',
  hospitals: 'hospital',
  clinic: 'hospital',
  clinics: 'hospital',
  pharmacy: 'pharmacies',
  kids: 'kids-care',
  barber: 'barbers',
}

const KNOWN = new Set<string>(PIN_KINDS)

/** The pin kind of a category key; unknown keys get the generic pin. */
export function pinKindFor(categoryKey: string | null | undefined): PinKind {
  const key = (categoryKey ?? '').trim().toLowerCase()
  if (KNOWN.has(key)) return key as PinKind
  return ALIASES[key] ?? 'generic'
}

export function pinLookFor(categoryKey: string | null | undefined): PinLook {
  return PIN_LOOK[pinKindFor(categoryKey)]
}

/** MapLibre image ids: the normal pin and the larger selected one. */
export const pinImageId = (kind: PinKind, selected = false) =>
  `${selected ? 'mx-on' : 'mx-pin'}-${kind}`
