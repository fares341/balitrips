import { describe, expect, it } from 'vitest'

import { packagePictures } from './package-pictures'

const photo = (n: number) => ({ url: `/media/${n}.jpg` })

describe('packagePictures', () => {
  it('keeps a package own picture and borrows for the others, hero photo last', () => {
    const own = [photo(9), null, null]
    expect(packagePictures(own, [photo(1), photo(2)])).toEqual([photo(9), photo(2), photo(1)])
  })

  it('never shows the same picture twice', () => {
    const own = [photo(1), null]
    expect(packagePictures(own, [photo(1), photo(1), photo(2)])).toEqual([photo(1), photo(2)])
  })

  it('borrows nothing when there are fewer photos than packages', () => {
    expect(packagePictures([null, null, null], [photo(1), photo(2)])).toEqual([null, null, null])
  })

  it('never borrows the excluded photo, whatever its size', () => {
    const wine = { url: 'https://x.y/media/04608478-f534-582d-be06-4d2fb48baee0/640.webp' }
    expect(packagePictures([null], [wine])).toEqual([null])
    expect(packagePictures([null], [wine, photo(1)])).toEqual([photo(1)])
  })
})
