import { describe, expect, it } from 'vitest'

import { isOnBali } from './distance'
import { fallbackCategories, resolveKey, settleSelection, type CountRow } from './explore'

const counts: CountRow[] = [
  ['south', null, 'activities', 3],
  ['kuta', 'south', 'malls', 2],
  ['kuta', 'south', 'restaurants', 4, 4],
]
const usable = ['activities', 'malls', 'beaches']
const opening = ['activities']

describe('settleSelection', () => {
  it('no type means the opening one, never every type', () => {
    expect(settleSelection({ area: null, categories: [] }, counts, usable, opening)).toEqual({
      area: 'all',
      categories: ['activities'],
    })
  })
  it('an area without activities opens on a type it has', () => {
    expect(settleSelection({ area: 'kuta', categories: [] }, counts, usable, opening)).toEqual({
      area: 'kuta',
      categories: ['malls'],
    })
  })
  it('drops locked types and types the area does not have', () => {
    const wanted = { area: 'south', categories: ['restaurants', 'beaches', 'malls'] }
    expect(settleSelection(wanted, counts, usable, opening).categories).toEqual(['malls'])
  })
  it('keeps the opening types when the area has nothing open', () => {
    expect(fallbackCategories(counts, 'ubud', usable, opening)).toEqual(['activities'])
  })
})

it('an Object property name is not a category', () => {
  expect(resolveKey('constructor', new Set(usable))).toBeNull()
})

it('knows Bali from the rest of the world', () => {
  expect(isOnBali({ lat: -8.5069, lon: 115.2625 })).toBe(true)
  expect(isOnBali({ lat: -8.7333, lon: 115.5333 })).toBe(true)
  expect(isOnBali({ lat: 24.71, lon: 46.67 })).toBe(false)
  expect(isOnBali({ lat: -6.2, lon: 106.8 })).toBe(false)
})
