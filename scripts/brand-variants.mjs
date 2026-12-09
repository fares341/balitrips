/**
 * Responsive variants of the fixed home-page photography.
 *
 * Runtime image optimisation is off (next.config.ts: sharp must not compete
 * with Postgres on the droplet), so the sizes a phone needs are generated
 * once, here, and committed under public/brand/r/. <BrandImg> (src/components/
 * ui/brand-img.tsx) builds the AVIF/WebP srcset from the same width list.
 *
 * Re-run after replacing a source photo:  node scripts/brand-variants.mjs
 */

import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

import { BRAND_SOURCES, BRAND_WIDTHS } from '../src/components/ui/brand-img-widths.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, 'public/brand/r')
mkdirSync(outDir, { recursive: true })

const manifest = {}
const written = new Set()
for (const src of BRAND_SOURCES) {
  const file = resolve(root, 'public', src.replace(/^\//, ''))
  const name = basename(file, extname(file))
  const { width = 0 } = await sharp(file).metadata()
  const widths = BRAND_WIDTHS.filter((w) => w <= width)
  // A source wider than its last listed width (by more than a few pixels)
  // also gets a variant at its own width, so nothing is left on the table.
  if (width - (widths.at(-1) ?? 0) > 120) widths.push(width)
  for (const w of widths) {
    const img = sharp(file).resize({ width: w, withoutEnlargement: true })
    // Big files are seen big: a little more quality there.
    const big = w >= 1200
    await img.clone().avif({ quality: big ? 58 : 50, effort: 6 }).toFile(`${outDir}/${name}-${w}.avif`)
    await img.clone().webp({ quality: big ? 80 : 72, effort: 6 }).toFile(`${outDir}/${name}-${w}.webp`)
    written.add(`${name}-${w}.avif`).add(`${name}-${w}.webp`)
  }
  manifest[src] = widths
  console.log('variants:', name, widths.join(' '))
}

// Variants nobody references any more (a width a smaller source never had).
for (const file of readdirSync(outDir)) if (!written.has(file)) unlinkSync(`${outDir}/${file}`)

writeFileSync(
  resolve(root, 'src/components/ui/brand-img-manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n',
)
