import { describe, expect, it } from 'vitest'

import { dropFromList, replaceInL, replaceInList, same } from './l-text'

describe('replaceInL', () => {
  it('replaces per language, in order, deep inside arrays and objects', () => {
    const value = {
      name: { ar: 'رحلة باليخت', en: 'Yacht Day', id: 'Yacht Mewah' },
      list: [{ ar: 'يخت جديد', en: 'New yacht', id: 'Yacht baru' }],
      meta: { count: 2, slug: 'yacht' },
    }
    const out = replaceInL(value, {
      ar: [
        ['يخت جديد', 'قارب درجة أولى جديد'],
        ['باليخت', 'بالقارب'],
      ],
      en: [[/yacht/i, 'Boat']],
      id: [['Yacht', 'Kapal']],
    })
    expect(out.name).toEqual({ ar: 'رحلة بالقارب', en: 'Boat Day', id: 'Kapal Mewah' })
    expect(out.list[0]).toEqual({ ar: 'قارب درجة أولى جديد', en: 'New Boat', id: 'Kapal baru' })
    expect(out.meta).toEqual({ count: 2, slug: 'yacht' })
  })

  it('leaves plain strings and nulls alone', () => {
    expect(replaceInL('yacht', { en: [['yacht', 'boat']] })).toBe('yacht')
    expect(replaceInL(null, { en: [['a', 'b']] })).toBe(null)
  })
})

describe('dropFromList / replaceInList', () => {
  const features = [
    { ar: 'إطلالات', en: 'Views' },
    { ar: 'Public/source value was approximate', en: 'Public/source value was approximate' },
  ]

  it('drops an item matching in any language', () => {
    expect(dropFromList(features, /source value/i)).toEqual([features[0]])
    expect(dropFromList(['a', 'internal note'], /internal/)).toEqual(['a'])
    expect(dropFromList(null, /x/)).toBe(null)
  })

  it('replaces an item matching in any language', () => {
    const out = replaceInList(features, /approximate/, { ar: 'س', en: 'S', id: 'S' })
    expect(out[1]).toEqual({ ar: 'س', en: 'S', id: 'S' })
    expect(same(out[0], features[0])).toBe(true)
  })
})
