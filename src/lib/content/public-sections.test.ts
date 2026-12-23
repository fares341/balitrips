import { describe, expect, it } from 'vitest'

import { ALL_SECTIONS, hiddenHrefs, withoutHidden } from './public-sections'
import { ALL_OPEN, resolveSectionStates } from './site-sections'

const routes = [{ href: '/' }, { href: '/packages' }, { href: '/blog' }, { href: '/map' }]

describe('empty public sections', () => {
  it('hides nothing while both have content', () => {
    expect(hiddenHrefs(ALL_SECTIONS)).toEqual([])
    expect(withoutHidden(routes, [])).toEqual(routes)
  })

  it('hides the packages and blog links while they are empty', () => {
    const hidden = hiddenHrefs({ packages: false, blog: false, driver: true, states: ALL_OPEN })
    expect(hidden).toEqual(['/packages', '/blog'])
    expect(withoutHidden(routes, hidden).map((r) => r.href)).toEqual(['/', '/map'])
  })

  it('hides the driver page while the owner keeps it «قريبًا»', () => {
    expect(hiddenHrefs({ packages: true, blog: true, driver: false, states: ALL_OPEN })).toEqual([
      '/driver',
    ])
  })

  it('brings a section back as soon as it has content', () => {
    expect(hiddenHrefs({ packages: true, blog: false, driver: true, states: ALL_OPEN })).toEqual([
      '/blog',
    ])
  })

  it('hides every section the owner sets to «قريبًا» or hidden', () => {
    const states = { ...ALL_OPEN, map: 'soon' as const, shopping: 'hidden' as const }
    expect(hiddenHrefs({ ...ALL_SECTIONS, states })).toEqual(['/map', '/shopping'])
  })
})

describe('section states', () => {
  it('defaults: all open, the driver and packages follow their old switch, shopping hidden', () => {
    const all = resolveSectionStates({ driverOpen: true, packagesOpen: false, states: {} })
    expect(all.map).toBe('open')
    expect(all.driver).toBe('open')
    expect(all.packages).toBe('soon')
    expect(all.shopping).toBe('hidden')
  })

  it('the owner choice wins over the defaults', () => {
    const all = resolveSectionStates({
      driverOpen: true,
      packagesOpen: false,
      states: { driver: 'hidden', packages: 'open', shopping: 'open', blog: 'soon' },
    })
    expect(all).toMatchObject({
      driver: 'hidden',
      packages: 'open',
      shopping: 'open',
      blog: 'soon',
    })
  })
})
