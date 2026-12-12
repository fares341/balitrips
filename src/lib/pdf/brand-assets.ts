/**
 * Brand assets embedded into a branded PDF (the invoice): the light logo for
 * the dark header band and the site's own faces (Plus Jakarta Sans + Almarai).
 *
 * Gotenberg renders a self-contained HTML file, so everything goes in as a
 * data URI. The files are read from the project folder — the worker image
 * carries the whole repository (see Dockerfile, worker stage) and runs from
 * its root. Missing files are not an error: the invoice falls back to the
 * text wordmark and the system Noto faces.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BrandAssets {
  /** data: URI of the light logo (cream «Bali» + orange «Trips»), or null. */
  logoLight: string | null
  /** @font-face rules for 'BT Jakarta' and 'BT Almarai' (may be empty). */
  fontCss: string
}

const FONT_FACES: readonly { family: string; file: string; weight: string }[] = [
  { family: 'BT Jakarta', file: 'src/styles/fonts/plus-jakarta-sans.woff2', weight: '200 800' },
  { family: 'BT Almarai', file: 'src/styles/fonts/almarai-400.woff2', weight: '400' },
  { family: 'BT Almarai', file: 'src/styles/fonts/almarai-700.woff2', weight: '700' },
  { family: 'BT Almarai', file: 'src/styles/fonts/almarai-800.woff2', weight: '800' },
]

function readBase64(relative: string, root: string): string | null {
  try {
    return readFileSync(join(root, relative)).toString('base64')
  } catch {
    return null
  }
}

let cached: BrandAssets | null = null

export function brandAssets(root: string = process.cwd()): BrandAssets {
  if (cached !== null && root === process.cwd()) return cached

  const logo = readBase64('public/brand/logo-light.png', root)
  const fontCss = FONT_FACES.map(({ family, file, weight }) => {
    const data = readBase64(file, root)
    return data === null
      ? ''
      : `@font-face { font-family: '${family}'; src: url(data:font/woff2;base64,${data}) format('woff2'); font-weight: ${weight}; font-style: normal; }`
  })
    .filter((rule) => rule !== '')
    .join('\n')

  const assets: BrandAssets = {
    logoLight: logo === null ? null : `data:image/png;base64,${logo}`,
    fontCss,
  }
  if (root === process.cwd()) cached = assets
  return assets
}
