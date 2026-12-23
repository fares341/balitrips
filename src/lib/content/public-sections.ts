/**
 * Sections that leave the navigation.
 *
 * Owner, Oct 2026: with no published package the site shows no «Packages»
 * link (header, drawer, footer, home cards) and /packages explains what to
 * do instead. Same for the blog. As soon as one item is published the links
 * come back on their own.
 *
 * Owner, 23 Dec 2026: every section the owner sets to «قريبًا» or hidden in
 * Studio → أقسام الموقع leaves the navigation too (`states`).
 */

import { ALL_OPEN, closedHrefs, type SectionStates } from './site-sections'

export interface PublicSections {
  packages: boolean
  blog: boolean
  /** The private driver page, while the owner keeps it «قريبًا» (18 Dec 2026). */
  driver: boolean
  /** Studio → أقسام الموقع: open / soon / hidden per section. */
  states: SectionStates
}

export const ALL_SECTIONS: PublicSections = {
  packages: true,
  blog: true,
  driver: true,
  states: ALL_OPEN,
}

/** Paths the navigation leaves out (empty, «قريبًا» or hidden sections). */
export function hiddenHrefs(sections: PublicSections): string[] {
  const hidden = new Set(closedHrefs(sections.states))
  if (!sections.packages) hidden.add('/packages')
  if (!sections.blog) hidden.add('/blog')
  if (!sections.driver) hidden.add('/driver')
  return [...hidden]
}

export function withoutHidden<T extends { href: string }>(
  routes: readonly T[],
  hidden: readonly string[],
): T[] {
  return routes.filter((route) => !hidden.includes(route.href))
}
