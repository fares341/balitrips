'use client'

/**
 * "What are you planning today?" as a 3D cover flow (owner, Dec 2026: pick
 * no. 12 of the section mock-ups).
 *
 *  - Tall photo cards in a horizontal scroll-snap row; the card in the middle
 *    is big and in front, its neighbours turn away in 3D as the row scrolls.
 *  - Under the row: the middle card's description and its button (fading in
 *    on each change), then dots. Wide screens add side arrows, mouse drag and
 *    the ←/→ keys, since there is no swipe there.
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

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'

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
  start = 0,
  labelledBy,
  prevLabel,
  nextLabel,
}: {
  items: readonly FlowItem[]
  /** The card in the middle at load (cards then show on both sides of it). */
  start?: number
  labelledBy: string
  prevLabel: string
  nextLabel: string
}) {
  const railRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef(start)
  const [active, setActive] = useState(start)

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

    // Mouse drag (wide screens have no swipe). Snapping is off while the
    // row follows the pointer, then the nearest card glides to the middle;
    // the click that ends a real drag is swallowed so it opens nothing.
    let dragX: number | null = null
    let dragFrom = 0
    let dragged = false
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      dragX = event.clientX
      dragFrom = rail.scrollLeft
      dragged = false
    }
    const onMove = (event: PointerEvent) => {
      if (dragX === null) return
      const dx = event.clientX - dragX
      if (!dragged && Math.abs(dx) < 6) return
      if (!dragged) {
        dragged = true
        rail.setAttribute('data-drag', '')
      }
      rail.scrollLeft = dragFrom - dx
    }
    let release = 0
    const onUp = () => {
      if (dragX === null) return
      dragX = null
      if (!dragged) return
      // Glide to the nearest card first, and only then turn snapping back
      // on: switched on at once, it snaps back to the card the drag left.
      goTo(activeRef.current)
      window.clearTimeout(release)
      release = window.setTimeout(() => rail.removeAttribute('data-drag'), 650)
    }
    const onClickCapture = (event: Event) => {
      if (!dragged) return
      event.preventDefault()
      event.stopPropagation()
      dragged = false
    }

    rail.addEventListener('scroll', onScroll, { passive: true })
    rail.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    rail.addEventListener('click', onClickCapture, true)
    window.addEventListener('resize', onResize)
    rail.setAttribute('data-live', '')
    measure()
    // open on the start card, at once (no glide on load)
    const first = rail.children[activeRef.current] as HTMLElement | undefined
    if (first) rail.scrollLeft += offset(activeRef.current) * first.offsetWidth
    paint()
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(release)
      rail.removeEventListener('scroll', onScroll)
      rail.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      rail.removeEventListener('click', onClickCapture, true)
      window.removeEventListener('resize', onResize)
    }
  }, [measure, paint, goTo, offset])

  const onCard = (index: number) => (event: MouseEvent) => {
    if (index === activeRef.current) return
    event.preventDefault()
    goTo(index)
  }

  /** ← / → move one card, in the reading direction of the page. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const forward = (event.key === 'ArrowLeft') === rtl
    const next = activeRef.current + (forward ? 1 : -1)
    if (next < 0 || next >= items.length) return
    event.preventDefault()
    goTo(next)
    ;(railRef.current?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true })
  }

  const current = items[active] ?? items[0]
  if (!current) return null

  return (
    <nav className="svf" aria-labelledby={labelledBy}>
      <div className="svf-stage">
        <div className="svf-rail" ref={railRef} onKeyDown={onKey}>
          {items.map((item, index) => (
            <Link
              key={item.key}
              href={item.href}
              className="svf-card"
              draggable={false}
              aria-current={index === active ? 'true' : undefined}
              onClick={onCard(index)}
              onFocus={() => {
                if (index !== activeRef.current) goTo(index)
              }}
            >
              <BrandImg
                src={item.image}
                alt=""
                sizes="(min-width: 1024px) 300px, (min-width: 768px) 260px, 230px"
              />
              <span className="svf-t">{item.title}</span>
            </Link>
          ))}
        </div>
        <button
          type="button"
          className="svf-arr svf-prev"
          aria-label={prevLabel}
          onClick={() => goTo(Math.max(0, active - 1))}
          disabled={active === 0}
        >
          <Icon name="chevronr" size={20} stroke={2.2} className="svf-back" />
        </button>
        <button
          type="button"
          className="svf-arr svf-next"
          aria-label={nextLabel}
          onClick={() => goTo(Math.min(items.length - 1, active + 1))}
          disabled={active === items.length - 1}
        >
          <Icon name="chevronr" size={20} stroke={2.2} className="flip" />
        </button>
      </div>
      <div className="svf-info" aria-live="polite">
        {/* keyed so the text and button fade in each time the middle card changes */}
        <div className="svf-swap" key={current.key}>
          <p>{current.desc}</p>
          <Link href={current.href} className="btn btn-primary svf-go" tabIndex={-1}>
            {current.go} <Icon name="arrow" size={15} stroke={2.2} className="flip" />
          </Link>
        </div>
      </div>
      <span className="svf-dots" aria-hidden="true">
        {items.map((item, index) => (
          <i key={item.key} data-on={index === active ? '' : undefined} />
        ))}
      </span>
    </nav>
  )
}
