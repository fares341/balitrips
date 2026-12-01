import { describe, expect, it } from 'vitest'

import { diffKeys, mapsLinkFor, parsePlan } from './owner-lists'

const KEYS = new Set(['restaurants', 'breakfast', 'cafes', 'mosques'])
const HEAD =
  'action,slug,category,extra,sections,name_en,name_ar,name_id,lat,lon,list,cid,short_ar,short_en,short_id'

describe('parsePlan', () => {
  it('reads update and create rows', () => {
    const { rows, problems, headerProblem } = parsePlan(
      [
        HEAD,
        'update,penny-lane,restaurants,breakfast,burgers,,,,,,burgers,,,,',
        'create,new-cafe,cafes,breakfast;cafes,,New Cafe,مقهى جديد,,-8.65,115.13,coffee,123,وصف,Desc,Desk',
      ].join('\n'),
      KEYS,
    )
    expect(headerProblem).toBeNull()
    expect(problems).toEqual([])
    expect(rows[0]).toMatchObject({
      action: 'update',
      slug: 'penny-lane',
      category: 'restaurants',
      extra: ['breakfast'],
      sections: ['restaurants-burgers'],
      lat: null,
    })
    // The main category never repeats as an extra one.
    expect(rows[1]).toMatchObject({
      action: 'create',
      extra: ['breakfast'],
      lat: -8.65,
      cid: '123',
    })
    expect(rows[1]!.short).toEqual({ ar: 'وصف', en: 'Desc', id: 'Desk' })
  })

  it('reports bad rows instead of throwing', () => {
    const { rows, problems } = parsePlan(
      [
        HEAD,
        'update,a,unknown,,,,,,,,,,,,',
        'update,b,cafes,,italian,,,,,,,,,,',
        'create,c,cafes,,,,,,,,,,,,',
        'create,d,cafes,,,D,,,-6.2,106.8,,,,,',
        'update,e,restaurants,,pizza,,,,,,,,,,',
        'update,f,cafes,,,,,,,,,,,,',
        'update,f,cafes,,,,,,,,,,,,',
        'update,h,cafes,spa,,,,,,,,,,,',
        'delete,g,cafes,,,,,,,,,,,,',
      ].join('\n'),
      KEYS,
    )
    expect(rows.map((r) => r.slug)).toEqual(['f'])
    expect(problems.map((p) => p.reason)).toEqual([
      'unknown category "unknown"',
      'sections need the restaurants category',
      'name_en is empty',
      'lat/lon -6.2,106.8 outside Bali',
      'unknown section pizza',
      'slug twice in the plan',
      'unknown extra category spa',
      'unknown action "delete"',
    ])
  })

  it('needs the key columns', () => {
    expect(parsePlan('slug,category\na,cafes', KEYS).headerProblem).toBe(
      'missing column(s): action',
    )
  })
})

describe('helpers', () => {
  it('diffs key sets', () => {
    expect(diffKeys(['a', 'b'], ['b', 'c'])).toEqual({ add: ['c'], remove: ['a'] })
  })
  it('builds a maps link from a CID', () => {
    expect(mapsLinkFor('42')).toBe('https://maps.google.com/?cid=42')
    expect(mapsLinkFor('')).toBe('')
  })
})
