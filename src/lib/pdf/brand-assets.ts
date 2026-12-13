/**
 * Brand assets embedded into a branded PDF (the invoice): the logo (green «Bali» +
 * orange «Trips», for the ivory page) and the site's own faces (Plus Jakarta Sans + Almarai) and the riyal sign.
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
  /** data: URI of the logo (green «Bali» + orange «Trips»), or null. */
  logo: string | null
  /** @font-face rules for 'BT Jakarta' and 'BT Almarai' (may be empty). */
  fontCss: string
}

const FONT_FACES: readonly { family: string; file: string; weight: string; range?: string }[] = [
  // The Saudi riyal sign (U+20C1) only; the faces below cover everything else.
  {
    family: 'BT Riyal',
    file: 'src/styles/fonts/riyal-regular.woff2',
    weight: '100 600',
    range: 'U+20C1',
  },
  {
    family: 'BT Riyal',
    file: 'src/styles/fonts/riyal-bold.woff2',
    weight: '700 900',
    range: 'U+20C1',
  },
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

  const logo = readBase64('public/brand/logo.png', root)
  const fontCss = FONT_FACES.map(({ family, file, weight, range }) => {
    const data = readBase64(file, root)
    return data === null
      ? ''
      : `@font-face { font-family: '${family}'; src: url(data:font/woff2;base64,${data}) format('woff2'); font-weight: ${weight}; font-style: normal;${range ? ` unicode-range: ${range};` : ''} }`
  })
    .filter((rule) => rule !== '')
    .join('\n')

  const assets: BrandAssets = {
    logo: logo === null ? null : `data:image/png;base64,${logo}`,
    fontCss,
  }
  if (root === process.cwd()) cached = assets
  return assets
}
