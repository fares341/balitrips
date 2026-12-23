'use client'

/**
 * Escape closes the top layer only. The map stacks layers (place sheet →
 * filter sheet → paywall) and each used to listen on its own, so one press
 * closed them all at once.
 */

import { useEffect, useLayoutEffect, useRef } from 'react'

type Close = { current: () => void }

const layers: Close[] = []

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  layers[layers.length - 1]?.current()
}

/** While `open`, this layer is on top of the ones opened before it. */
export function useEscLayer(open: boolean, onClose: () => void) {
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!open) return
    if (layers.length === 0) window.addEventListener('keydown', onKey)
    layers.push(close)
    return () => {
      const at = layers.lastIndexOf(close)
      if (at >= 0) layers.splice(at, 1)
      if (layers.length === 0) window.removeEventListener('keydown', onKey)
    }
  }, [open])
}
