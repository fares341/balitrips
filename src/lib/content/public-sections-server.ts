/** Server half of `./public-sections` (the header imports the pure half). */

import 'server-only'

import { readOpenSections } from './open-sections'
import { listArticles, listPackages } from './queries'
import { ALL_SECTIONS, type PublicSections } from './public-sections'

/** Reads the catalogue; on any error everything stays visible (never hide by accident). */
export async function loadPublicSections(): Promise<PublicSections> {
  try {
    const [packages, articles, open] = await Promise.all([
      listPackages(),
      listArticles({ limit: 1 }),
      readOpenSections(),
    ])
    // A section the owner keeps «قريبًا» or hidden leaves the menu like an empty one.
    return {
      packages: open.packagesOpen && packages.length > 0,
      blog: open.all.blog === 'open' && articles.length > 0,
      driver: open.driverOpen,
      states: open.all,
    }
  } catch (error) {
    console.error('[content] could not read public sections', error)
    return ALL_SECTIONS
  }
}
