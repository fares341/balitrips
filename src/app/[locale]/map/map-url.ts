'use client'

/**
 * Writes the map's address on the current history entry, and tells the router.
 *
 * The router skips a write whose state carries its own `__NA` mark. Passing
 * `history.state` back therefore left it with the old address, which it put
 * back on its next update (a tap on a heart was enough): the filters were
 * gone after a reload. Without the mark it takes the new address and adds its
 * own fields itself.
 */
export function writeUrl(url: string, state: unknown = window.history.state) {
  if (!routerListens()) {
    window.history.replaceState(state, '', url)
    return
  }
  const {
    __NA: _na,
    __PRIVATE_NEXTJS_INTERNALS_TREE: _tree,
    ...own
  } = (state ?? {}) as Record<string, unknown>
  window.history.replaceState(own, '', url)
}

/** The router replaces `history.replaceState` once it has started. */
export const routerListens = () => Object.hasOwn(window.history, 'replaceState')

/** Runs `write` as soon as the router listens (at most a second later). */
export function whenRouterListens(write: () => void): () => void {
  let tries = 0
  let timer = 0
  const step = () => {
    if (routerListens() || (tries += 1) > 50) write()
    else timer = window.setTimeout(step, 20)
  }
  timer = window.setTimeout(step, 0)
  return () => window.clearTimeout(timer)
}
