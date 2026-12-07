'use client'

/**
 * "What are you planning today?" as a 3D cover flow (owner, Dec 2026: pick
 * no. 12 of the section mock-ups).
 *
 *  - Tall photo cards in a horizontal scroll-snap row; the card in the middle
 *    is big and in front, its neighbours turn away in 3D as the row scrolls.
 *  - Under the row: the middle card's description and its button, then dots
 *    (and arrows on wide screens, where there is no swipe).
 *  - A side card's tap (or focus) brings it to the middle; the middle card's
 *    tap opens its page.
 *  - The transforms follow the scroll position only (no timers), so reduced
 *    motion just drops the smooth scrolling; without JS the row is a plain
 *    swipe row of linked photo cards.
 *
 * Positions are measured once without transforms and then moved by the
 * scroll offset, so RTL scroll offsets (negative in some browsers) and the
 * cards' own 3D boxes never skew the result.
 */

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'

import { Icon } from '@/components/ui'
import { BrandImg } from '@/components/ui/brand-img'
import { Link } from '@/i18n/routing'

export type FlowItem = {
  key: string
  href: string
  image: string
  title: string
  desc: string
  go: string
}

/** How far (in card widths) a card may be from the middle before it stops turning. */
const REACH = 1.6

export function SvcFlow({
  items,
  labelledBy,
  prevLabel,
  nextLabel,
}: {
  items: readonly FlowItem[]
  labelledBy: string
  prevLabel: string
  nextLabel: string
}) {
  const railRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef(0)
  const [active, setActive] = useState(0)

  /*
   * Card centres measured once with no transform on them (a transformed
   * card's box is not where it sits in the row), as content positions:
   * whatever the direction, scrolling by s moves every card by -s.
   */
  const centres = useRef<number[]>([])
  const measure = useCallback(() => {
    const rail = railRef.current
    if (!rail) return
    const cards = Array.from(rail.children) as HTMLElement[]
    cards.forEach((card) => (card.style.transform = 'none'))
    const left = rail.getBoundingClientRect().left
    centres.current = cards.map((card) => {
      const r = card.getBoundingClientRect()
      return r.left + r.width / 2 - left + rail.scrollLeft
    })
  }, [])

  /** Signed distance of a card from the middle of the row, in card widths. */
  const offset = useCallback((index: number): number => {
    const rail = railRef.current
    const card = rail?.children[index] as HTMLElement | undefined
    const centre = centres.current[index]
    if (!rail || !card || centre === undefined) return 0
    return (centre - rail.scrollLeft - rail.clientWidth / 2) / card.offsetWidth
  }, [])

  const paint = useCallback(() => {
    const rail = railRef.current
    if (!rail) return
    let best = 0
    let bestDist = Infinity
    Array.from(rail.children).forEach((node, index) => {
      const card = node as HTMLElement
      const d = offset(index)
      const a = Math.min(Math.abs(d), REACH)
      if (Math.abs(d) < bestDist) {
        bestDist = Math.abs(d)
        best = index
      }
      const turn = Math.max(-REACH, Math.min(REACH, d)) * -38
      card.style.transform = `rotateY(${turn}deg) scale(${1 - a * 0.14}) translateZ(${-a * 40}px)`
      card.style.zIndex = String(100 - Math.round(a * 10))
      card.style.opacity = String(1 - Math.min(Math.abs(d), 2) * 0.22)
    })
    if (best !== activeRef.current) {
      activeRef.current = best
      setActive(best)
    }
  }, [offset])

  const goTo = useCallback(
    (index: number) => {
      const rail = railRef.current
      const card = rail?.children[index] as HTMLElement | undefined
      if (!rail || !card) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      rail.scrollBy({
        left: offset(index) * card.offsetWidth,
        behavior: reduced ? 'auto' : 'smooth',
      })
    },
    [offset],
  )

  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(paint)
    }
    const onResize = () => {
      measure()
      onScroll()
    }
    rail.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    rail.setAttribute('data-live', '')
    measure()
    paint()
    return () => {
      cancelAnimationFrame(frame)
      rail.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
    }
  }, [measure, paint])

  const onCard = (index: number) => (event: MouseEvent) => {
    if (index === activeRef.current) return
    event.preventDefault()
    goTo(index)
  }

  const current = items[active] ?? items[0]
  if (!current) return null

  return (
    <nav className="svf" aria-labelledby={labelledBy}>
      <div className="svf-rail" ref={railRef}>
        {items.map((item, index) => (
          <Link
            key={item.key}
            href={item.href}
            className="svf-card"
            aria-current={index === active ? 'true' : undefined}
            onClick={onCard(index)}
            onFocus={() => {
              if (index !== activeRef.current) goTo(index)
            }}
          >
            <BrandImg src={item.image} alt="" sizes="(min-width: 768px) 260px, 230px" />
            <span className="svf-t">{item.title}</span>
          </Link>
        ))}
      </div>
      <div className="svf-info" aria-live="polite">
        <p>{current.desc}</p>
        <Link href={current.href} className="btn btn-primary svf-go" tabIndex={-1}>
          {current.go} <Icon name="arrow" size={15} stroke={2.2} className="flip" />
        </Link>
      </div>
      <div className="svf-ctl">
        <button
          type="button"
          className="svf-arr"
          aria-label={prevLabel}
          onClick={() => goTo(Math.max(0, active - 1))}
          disabled={active === 0}
        >
          <Icon name="chevronr" size={18} stroke={2.2} className="flip-ltr" />
        </button>
        <span className="svf-dots" aria-hidden="true">
          {items.map((item, index) => (
            <i key={item.key} data-on={index === active ? '' : undefined} />
          ))}
        </span>
        <button
          type="button"
          className="svf-arr"
          aria-label={nextLabel}
          onClick={() => goTo(Math.min(items.length - 1, active + 1))}
          disabled={active === items.length - 1}
        >
          <Icon name="chevronr" size={18} stroke={2.2} className="flip" />
        </button>
      </div>
    </nav>
  )
}
