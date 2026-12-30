'use client'

/**
 * True once the element is in or near the viewport (IntersectionObserver),
 * then stays true. Used to defer billable Google photo loads on map cards: a
 * carousel windowed to ~21 eager cards would otherwise fire ~21 Places Photo
 * requests per map open. Native `loading="lazy"` is unreliable inside a
 * horizontal scroll-snap strip, hence the observer.
 *
 * `enabled = false` (our own photos) is always "visible": nothing changes.
 * Without IntersectionObserver (very old browsers, SSR) it loads at once.
 */

import { useCallback, useState } from 'react'

export const NEAR_MARGIN = '200px'
/**
 * Inside a horizontal strip marked `data-near-root` (the map cards), the
 * strip itself is the root and the next cards count as near: with the page
 * as root, the strip's own clipping kept a card's photo from loading until
 * the card was on screen, so a swipe showed grey cards that filled in late
 * (owner video, 28 Dec 2026). About three cards each side: a first Google
 * photo takes ~1 s to resolve.
 */
export const NEAR_STRIP_MARGIN = '0px 250%'

export function useNearViewport(enabled: boolean): {
  visible: boolean
  observe: (el: Element | null) => void
} {
  const [seen, setSeen] = useState(false)
  const observe = useCallback(
    (el: Element | null) => {
      if (!enabled || seen || el === null) return
      if (typeof IntersectionObserver === 'undefined') {
        setSeen(true)
        return
      }
      const strip = el.closest('[data-near-root]')
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setSeen(true)
            io.disconnect()
          }
        },
        strip ? { root: strip, rootMargin: NEAR_STRIP_MARGIN } : { rootMargin: NEAR_MARGIN },
      )
      io.observe(el)
    },
    [enabled, seen],
  )
  return { visible: !enabled || seen, observe }
}
