/**
 * The picture on each package card of the activity page (Dec 2026).
 *
 * A package shows its own picture, else its first own photo. A package with
 * neither borrows one of the activity's photos, each photo once, so the row
 * never repeats a picture. When there are not enough photos to go round, no
 * photo is borrowed at all: those cards simply have no picture.
 */

import { imageFileKey } from './image-dedupe'

export interface CardPicture {
  url: string
  srcSetAvif?: string | null
  srcSetWebp?: string | null
}

/**
 * Photos never borrowed for a package card, by media id. The Bali Safari
 * dinner photo shows glasses of wine, which the owner does not want on sale
 * material; it stays in the gallery until it is removed in the Studio.
 */
const NEVER_BORROWED = new Set(['media:04608478-f534-582d-be06-4d2fb48baee0'])

export function packagePictures(
  own: readonly (CardPicture | null)[],
  gallery: readonly CardPicture[],
): (CardPicture | null)[] {
  const taken = new Set(own.flatMap((image) => (image ? [imageFileKey(image.url)] : [])))
  const free = gallery.filter((image) => {
    const key = imageFileKey(image.url)
    if (taken.has(key) || NEVER_BORROWED.has(key)) return false
    taken.add(key)
    return true
  })
  const missing = own.filter((image) => image === null).length
  if (missing > free.length) return [...own]
  // The gallery's first photo is already the large one at the top: used last.
  const pool = [...free.slice(1), ...free.slice(0, 1)]
  return own.map((image) => image ?? pool.shift() ?? null)
}
