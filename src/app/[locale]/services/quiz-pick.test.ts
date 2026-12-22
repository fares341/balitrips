import { describe, expect, it } from 'vitest'

import { pickItineraries, type QuizOption } from './quiz-pick'

const it6 = (id: string, days: number, audiences: string[]): QuizOption => ({
  id,
  kind: 'itinerary',
  href: `/itineraries/${id}`,
  name: id,
  days,
  maxGuests: null,
  audiences,
  price: '',
  priceMinor: days * 1000,
  currency: 'SAR',
  image: null,
})
const live = [
  it6('honey6', 6, ['couples']),
  it6('family6', 6, ['family']),
  it6('youth6', 6, ['youth']),
  it6('family8', 8, ['family']),
  it6('honey8', 8, ['couples']),
  it6('youth8', 8, ['youth']),
  it6('all10', 10, []),
]
const days = (min: number, max: number) => ({ key: 'x', days: min, min, max, label: 'x' }) as never
const who = (audiences: string[]) => ({ key: 'x', guests: 2, audiences, label: 'x' }) as never

describe('the services quiz (QA BT-01)', () => {
  it('never suggests a trip longer than the stay', () => {
    expect(pickItineraries(live, days(1, 3), who(['family']))).toEqual([])
    expect(pickItineraries(live, days(4, 5), who(['couples']))).toEqual([])
  })

  it('gives a family with 6–8 days both family itineraries', () => {
    expect(pickItineraries(live, days(6, 8), who(['family'])).map((o) => o.id)).toEqual([
      'family6',
      'family8',
    ])
  })

  it('gives friends the youth ones, couples the honeymoon ones', () => {
    expect(pickItineraries(live, days(6, 8), who(['youth'])).map((o) => o.id)).toEqual([
      'youth6',
      'youth8',
    ])
    expect(pickItineraries(live, days(6, 8), who(['couples']))[0]!.id).toBe('honey6')
  })

  it('offers the 10-day itinerary for more than 8 days, to anyone', () => {
    expect(pickItineraries(live, days(9, Infinity), who(['youth'])).map((o) => o.id)).toEqual([
      'all10',
    ])
  })
})
