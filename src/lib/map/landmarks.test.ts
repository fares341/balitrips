import { describe, expect, it } from 'vitest'

import { IMPORT_BOUNDS } from '@/lib/place-content/new-places'

import { LANDMARKS, landmarkImageId, landmarkPoints } from './landmarks'

describe('map landmarks', () => {
  it('has the airport, inside Bali, with a plane glyph in its 24×24 box', () => {
    const airport = LANDMARKS.find((one) => one.key === 'airport')
    expect(airport).toBeDefined()
    expect(airport!.lat).toBeGreaterThan(IMPORT_BOUNDS.minLat)
    expect(airport!.lat).toBeLessThan(IMPORT_BOUNDS.maxLat)
    expect(airport!.lon).toBeGreaterThan(IMPORT_BOUNDS.minLon)
    expect(airport!.lon).toBeLessThan(IMPORT_BOUNDS.maxLon)
    for (const one of LANDMARKS) {
      expect(one.path).toMatch(/^M/)
      for (const [, nums] of one.path.matchAll(/[ML]([^A-Za-z]*)/g)) {
        for (const v of (nums ?? '').match(/-?\d*\.?\d+/g) ?? []) {
          expect(Number(v)).toBeGreaterThanOrEqual(0)
          expect(Number(v)).toBeLessThanOrEqual(24)
        }
      }
    }
  })

  it('names the landmarks in the page language', () => {
    expect(landmarkPoints('ar')[0]!.name).toBe('مطار بالي الدولي')
    expect(landmarkPoints('id')[0]!.name).toBe('Bandara I Gusti Ngurah Rai')
    expect(landmarkPoints('fr')[0]!.name).toBe('Bali Airport (DPS)')
    expect(landmarkImageId('airport')).toBe('mx-mark-airport')
  })
})
