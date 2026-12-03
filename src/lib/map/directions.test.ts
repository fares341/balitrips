import { describe, expect, it } from 'vitest'

import { directionsUrl } from './directions'

describe('directionsUrl', () => {
  const at = { lat: -8.65, lon: 115.13 }

  it('opens the owner list entry (CID) first', () => {
    expect(
      directionsUrl({ ...at, googleCid: '824139615676825421', googlePlaceId: 'ChIJabc123456' }),
    ).toBe('https://maps.google.com/?cid=824139615676825421')
  })

  it('then routes to a usable Google place ID', () => {
    expect(directionsUrl({ ...at, googlePlaceId: 'ChIJN1t_tDeuEmsRUsoyG83frY4' })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=-8.65,115.13&destination_place_id=ChIJN1t_tDeuEmsRUsoyG83frY4',
    )
  })

  it('falls back to the coordinates and ignores junk', () => {
    const plain = 'https://www.google.com/maps/dir/?api=1&destination=-8.65,115.13'
    expect(directionsUrl(at)).toBe(plain)
    expect(directionsUrl({ ...at, googleCid: 'abc', googlePlaceId: 'x y' })).toBe(plain)
  })
})
