/**
 * «أقسام الموقع» (owner, 23 Dec 2026): every public section of the site has
 * one of three states, chosen in Studio → أقسام الموقع:
 *
 *  - `open`   — شغّال: the section works as usual.
 *  - `soon`   — قريبًا: the menu, footer and sitemap leave it out, its home and
 *               services cards say «قريبًا» and are not links, and its pages
 *               show a «coming soon» page instead of their content.
 *  - `hidden` — مخفي: gone from the whole site. No link, no card, no sitemap
 *               entry, and its pages answer 404.
 *
 * Pure data — imported by the public site (server and client) and by Studio.
 * The stored setting is `sections` (`src/app/(admin)/_lib/settings.ts`).
 */

export const SECTION_STATES = ['open', 'soon', 'hidden'] as const
export type SectionState = (typeof SECTION_STATES)[number]

export const SITE_SECTION_IDS = [
  'map',
  'activities',
  'events',
  'itineraries',
  'plans',
  'packages',
  'driver',
  'photographer',
  'custom',
  'explore',
  'nusaPenida',
  'shopping',
  'reviews',
  'blog',
] as const
export type SiteSectionId = (typeof SITE_SECTION_IDS)[number]

export interface SiteSectionDef {
  id: SiteSectionId
  /** Locale-agnostic path of the section's main page. */
  href: string
  /** Public-site message key of the section's name (messages/*.json). */
  nameKey: string
}

export const SITE_SECTIONS: readonly SiteSectionDef[] = [
  { id: 'map', href: '/map', nameKey: 'navr_map' },
  { id: 'activities', href: '/activities', nameKey: 'navr_act' },
  { id: 'events', href: '/events', nameKey: 'navr_events' },
  { id: 'itineraries', href: '/itineraries', nameKey: 'navr_itin' },
  { id: 'plans', href: '/plans', nameKey: 'navr_plans' },
  { id: 'packages', href: '/packages', nameKey: 'navr_packages' },
  { id: 'driver', href: '/driver', nameKey: 'navr_driver' },
  { id: 'photographer', href: '/photographer', nameKey: 'phg_meta_t' },
  { id: 'custom', href: '/custom', nameKey: 'svc_cust_t' },
  { id: 'explore', href: '/explore', nameKey: 'navr_explore' },
  { id: 'nusaPenida', href: '/nusa-penida', nameKey: 'np_title' },
  { id: 'shopping', href: '/shopping', nameKey: 'hv4_svc_shop_t' },
  { id: 'reviews', href: '/reviews', nameKey: 'rv_title' },
  { id: 'blog', href: '/blog', nameKey: 'navr_blog' },
]

export type SectionStates = Record<SiteSectionId, SectionState>

/** What the setting stores: only the sections the owner has set. */
export interface StoredSections {
  /** Before 23 Dec 2026 the driver and packages had an open/closed switch. */
  driverOpen: boolean
  packagesOpen: boolean
  states: Partial<Record<SiteSectionId, SectionState>>
}

/**
 * State of a section the owner never set. Everything is open, except:
 * the driver and packages follow their old open/closed switch (closed =
 * «قريبًا»), and the shopping page stays hidden as it was (owner, Nov 2026).
 */
function defaultState(stored: StoredSections, id: SiteSectionId): SectionState {
  if (id === 'driver') return stored.driverOpen ? 'open' : 'soon'
  if (id === 'packages') return stored.packagesOpen ? 'open' : 'soon'
  if (id === 'shopping') return 'hidden'
  return 'open'
}

export function resolveSectionStates(stored: StoredSections): SectionStates {
  return Object.fromEntries(
    SITE_SECTION_IDS.map((id) => [id, stored.states[id] ?? defaultState(stored, id)]),
  ) as SectionStates
}

/** Every section open — used when the setting cannot be read for the menu. */
export const ALL_OPEN: SectionStates = Object.fromEntries(
  SITE_SECTION_IDS.map((id) => [id, 'open']),
) as SectionStates

export function sectionByHref(href: string): SiteSectionDef | undefined {
  return SITE_SECTIONS.find((section) => section.href === href)
}

/** Paths of the sections that are not open (menu, footer and sitemap leave them out). */
export function closedHrefs(states: SectionStates): string[] {
  return SITE_SECTIONS.filter((section) => states[section.id] !== 'open').map(
    (section) => section.href,
  )
}
