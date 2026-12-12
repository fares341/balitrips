'use client'

/**
 * Home hero — v3.4 full-screen video slider (design-reference home.html `.hv`).
 *
 *  - Phones/tablets (< 1000px): ONE full-screen clip at a time, the next one
 *    fading in when the clip's own time is up (`ms`, else 7 s); the progress
 *    tabs at the bottom show where we are. Phones and desktop can have their
 *    own clip lists (`clips` / `wideClips`): the owner's portrait montage on
 *    phones, 16:9 cuts on desktop.
 *  - Desktop (≥ 1000px): the same, full width, from a 16:9 1080p cut of
 *    each place (`mp4Wide`/`posterWide`, picked by `<source media>`), so the
 *    picture is sharp on a laptop (owner, 9 Dec 2026). Only the clip on
 *    screen plays; the next one is buffered a few seconds ahead.
 *  - The place pill above the title changes with each clip.
 *
 * Media paths live in `hero-media.ts` only (licence note there).
 *
 * Plays only while the hero is on screen (IntersectionObserver), with the
 * poster first (`preload="none"`: no video bytes until it plays). On phones
 * the clip starts right after the page has loaded and the browser is idle
 * (~1 s; owner, 1 Dec 2026: «the background stays still until I tap»), never
 * on Save-Data / 2G / 3G, and only the current and next posters are fetched.
 * A browser that refuses autoplay (iOS Low Power Mode) gets another try on
 * the visitor's first tap, and on coming back to the tab. With
 * `prefers-reduced-motion` nothing plays or rotates: the first poster stays.
 * A pause button stops the videos and the rotation (WCAG 2.2.2); the tabs
 * jump to a clip.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { preload } from 'react-dom'

import { HERO_STEP_MS } from './hero-media'

export type HeroVideoClip = {
  id: string
  /** Null when the Studio replacement is MP4 only. */
  webm: string | null
  mp4: string | null
  poster: string
  /** Desktop 16:9 clip; null when Studio replaced the clip. */
  mp4Wide: string | null
  /** Desktop poster; null when Studio replaced the clip or its poster. */
  posterWide: string | null
  /** Resolved: "Nusa Penida · Kelingking". */
  label: string
  /** Resolved: "Nusa Penida". */
  short: string
  /** How long this clip stays on (ms); it then plays once, no loop. Default 7 s, looping. */
  ms?: number
}

export type HeroVideoProps = {
  /** Phones (and desktop when `wideClips` is empty). */
  clips: readonly HeroVideoClip[]
  /** Desktop (≥ 1000px) list, when it differs from the phones'. */
  wideClips?: readonly HeroVideoClip[]
  /** Title, lede, search and link — rendered on the server. */
  children: ReactNode
  labelledBy: string
  pauseLabel: string
  playLabel: string
  /** Accessible name of the tab row. */
  tabsLabel: string
}

const REDUCED = '(prefers-reduced-motion: reduce)'
const WIDE = '(min-width: 1000px)'
const NARROW = '(max-width: 999.98px)'
/** Phones: start the clip this long after `load` (then on browser idle). */
const PHONE_START_MS = 900
/** Phones: start buffering the next clip this long before it comes on. */
const WARM_AHEAD_MS = 4000

/** Gestures that let a refused autoplay start (user activation). */
const GESTURES = ['touchend', 'click', 'keydown'] as const

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const readReduced = () => window.matchMedia(REDUCED).matches
/** The server renders motion on; the client corrects it before playing. */
const readReducedOnServer = () => false

function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const readWide = () => window.matchMedia(WIDE).matches
/** The server renders the phone list; a desktop switches right after hydration. */
const readWideOnServer = () => false

/**
 * Picks the clip list for the screen. A change of list (hydration on a
 * desktop, or a resize across 1000px) starts the stage afresh (`key`).
 */
export function HeroVideo({ clips, wideClips, ...rest }: HeroVideoProps) {
  const wide = useSyncExternalStore(subscribeWide, readWide, readWideOnServer)
  const split = wideClips !== undefined && wideClips.length > 0
  const list = split && wide ? wideClips : clips
  return (
    <HeroStage
      key={split && wide ? 'wide' : 'phone'}
      {...rest}
      clips={list}
      // Before any script runs a desktop shows the phone list's first slide:
      // give it the desktop poster so the first paint is already the wide picture.
      firstWidePoster={split ? (wideClips[0]?.posterWide ?? null) : null}
    />
  )
}

function HeroStage({
  clips,
  firstWidePoster,
  children,
  labelledBy,
  pauseLabel,
  playLabel,
  tabsLabel,
}: Omit<HeroVideoProps, 'wideClips'> & { firstWidePoster: string | null }) {
  const [current, setCurrent] = useState(0)
  const [paused, setPaused] = useState(false)
  /** Bumped on every change so the progress bar animation restarts. */
  const [cycle, setCycle] = useState(0)
  const reduce = useSyncExternalStore(subscribeReduced, readReduced, readReducedOnServer)
  // The first poster is the page's LCP; a <video poster> is discovered late.
  // Each screen fetches only its own file (phone portrait / desktop 16:9).
  const first = clips[0]
  const firstWide = first?.posterWide ?? firstWidePoster
  if (first && firstWide) {
    preload(first.poster, { as: 'image', fetchPriority: 'high', media: NARROW })
    preload(firstWide, { as: 'image', fetchPriority: 'high', media: WIDE })
  } else if (first) {
    preload(first.poster, { as: 'image', fetchPriority: 'high' })
  }

  const rootRef = useRef<HTMLElement>(null)
  const videosRef = useRef<(HTMLVideoElement | null)[]>([])
  const visibleRef = useRef(false)
  /**
   * Phones: no video bytes on the first load. The poster is the hero until
   * the page has loaded and the browser is idle, and not at all on Save-Data
   * or a 2G/3G connection (the poster simply stays).
   */
  const phoneReadyRef = useRef(false)
  /** Save-Data / 2G / 3G: posters only, nothing buffered ahead. */
  const frugalRef = useRef(false)
  /**
   * Slides whose poster picture is in place: the first always, then each one
   * as it comes up (current, and the next once the page has loaded). Kept once
   * set, so a slide never goes back to a blank green frame (owner, 9 Dec 2026:
   * on a slow phone the hero stayed plain green while a clip loaded — iOS
   * hides a <video poster> as soon as play() starts buffering).
   */
  const [posted, setPosted] = useState<ReadonlySet<number>>(() => new Set([0]))
  const addPosters = useCallback((...indexes: number[]) => {
    setPosted((before) => {
      if (indexes.every((index) => before.has(index))) return before
      const after = new Set(before)
      indexes.forEach((index) => after.add(index))
      return after
    })
  }, [])
  const currentRef = useRef(0)
  const pausedRef = useRef(false)
  /** The browser refused play() (Low Power Mode…): retry on the next gesture. */
  const retryArmedRef = useRef(false)

  /** Play/pause each video for the current state (no React re-render). */
  /**
   * Leaving the page (owner, 9 Dec 2026: «التنقل بين الصفحات ثقيل»): a clip
   * being buffered kept downloading (~2–3 MB) after a tap on a link, and the
   * next page waited behind it on a phone. An empty `src` attribute wins over
   * the <source> children and stops the fetch; `restore` undoes it if the
   * visitor stays (a link that opened a new tab, say).
   */
  const haltedRef = useRef(false)
  const haltDownloads = useCallback(() => {
    if (haltedRef.current) return
    haltedRef.current = true
    videosRef.current.forEach((video) => {
      if (video === null) return
      video.pause()
      if (video.readyState === 4 && video.networkState !== 2) return
      video.setAttribute('src', '')
      video.load()
    })
  }, [])
  const restoreDownloads = useCallback(() => {
    if (!haltedRef.current) return
    haltedRef.current = false
    videosRef.current.forEach((video) => {
      if (video === null || video.getAttribute('src') !== '') return
      video.removeAttribute('src')
      video.preload = 'none'
      video.load()
    })
  }, [])

  const apply = useCallback(() => {
    const reduced = window.matchMedia(REDUCED).matches
    const wide = window.matchMedia(WIDE).matches
    const run =
      visibleRef.current && !pausedRef.current && !reduced && (wide || phoneReadyRef.current)
    if (run) restoreDownloads()
    videosRef.current.forEach((video, index) => {
      if (video === null) return
      const active = index === currentRef.current
      if (run && active) {
        const playing = video.play()
        // Autoplay can be refused (iOS Low Power Mode, data saver): the poster
        // stays, and the visitor's next tap starts it (a user gesture may).
        if (playing !== undefined)
          playing.catch(() => {
            if (retryArmedRef.current) return
            retryArmedRef.current = true
            // Inside the gesture: play the clip that is current by then.
            const retry = () => {
              retryArmedRef.current = false
              GESTURES.forEach((name) => window.removeEventListener(name, retry))
              const current = videosRef.current[currentRef.current]
              if (current && visibleRef.current && !pausedRef.current)
                current.play()?.catch(() => undefined)
            }
            GESTURES.forEach((name) =>
              window.addEventListener(name, retry, { once: true, passive: true }),
            )
          })
      } else {
        video.pause()
      }
    })
  }, [restoreDownloads])

  const go = useCallback(
    (index: number) => {
      const next = ((index % clips.length) + clips.length) % clips.length
      const video = videosRef.current[next]
      // The incoming clip starts from its first frame.
      if (video) {
        try {
          video.currentTime = 0
        } catch {
          /* not seekable yet */
        }
      }
      currentRef.current = next
      // This clip and the one after it get their poster pictures.
      addPosters(next, (next + 1) % clips.length)
      setCurrent(next)
      setCycle((value) => value + 1)
      apply()
    },
    [apply, addPosters, clips.length],
  )

  // Phones: arm the video only once the page is loaded and idle.
  useEffect(() => {
    /** Page loaded: the next clip's poster may come now (it never competes with the LCP). */
    const markLoaded = () => addPosters(1 % clips.length)
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection
    const frugal =
      connection?.saveData === true || /(^|-)(2g|3g)$/.test(connection?.effectiveType ?? '')
    frugalRef.current = frugal
    let idleId: number | undefined
    let timer: number | undefined
    const INTERACTIONS = ['pointerdown', 'scroll', 'keydown'] as const
    const ready = () => {
      if (phoneReadyRef.current) return
      phoneReadyRef.current = true
      INTERACTIONS.forEach((name) => window.removeEventListener(name, onInteract))
      apply()
    }
    // Whichever comes first: the visitor interacts, or the page has been
    // loaded and idle for a few seconds. The first load is the poster only.
    function onInteract() {
      ready()
    }
    const arm = () => {
      markLoaded()
      INTERACTIONS.forEach((name) =>
        window.addEventListener(name, onInteract, { once: true, passive: true }),
      )
      timer = window.setTimeout(() => {
        if ('requestIdleCallback' in window) idleId = window.requestIdleCallback(ready)
        else ready()
      }, PHONE_START_MS)
    }
    const onLoad = () => markLoaded()
    if (!frugal) {
      if (document.readyState === 'complete') arm()
      else window.addEventListener('load', arm, { once: true })
    } else if (document.readyState === 'complete') onLoad()
    else window.addEventListener('load', onLoad, { once: true })
    return () => {
      window.removeEventListener('load', arm)
      window.removeEventListener('load', onLoad)
      INTERACTIONS.forEach((name) => window.removeEventListener(name, onInteract))
      if (timer !== undefined) window.clearTimeout(timer)
      if (idleId !== undefined && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId)
    }
  }, [apply, addPosters, clips.length])

  // Reduced motion switched on or off: stop or resume the videos.
  useEffect(() => {
    apply()
  }, [reduce, apply])

  // A tap on a link to another page: stop every clip download at once, so the
  // next page gets the connection. On unmount (the page changed), stop too.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element | null)?.closest?.('a[href]')
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank') return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      haltDownloads()
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('pagehide', haltDownloads)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('pagehide', haltDownloads)
      haltDownloads()
    }
  }, [haltDownloads])

  // Visibility: play only while the hero is on screen.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        visibleRef.current = entry?.isIntersecting ?? false
        apply()
      },
      { threshold: 0.2 },
    )
    observer.observe(root)
    const wide = window.matchMedia(WIDE)
    wide.addEventListener('change', apply)
    // iOS pauses inline video in a background tab; resume on the way back.
    const onShow = () => {
      if (document.visibilityState === 'visible') apply()
    }
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener('pageshow', onShow)
    return () => {
      observer.disconnect()
      wide.removeEventListener('change', apply)
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('pageshow', onShow)
    }
  }, [apply])

  // Rotation: the next clip when this one is done (its `ms`, else 7 s), while
  // visible, playing and in motion.
  useEffect(() => {
    if (paused || reduce || clips.length < 2) return
    const clip = clips[currentRef.current]
    const step = clip?.ms ?? HERO_STEP_MS
    const timed = clip?.ms !== undefined
    const video = videosRef.current[currentRef.current]
    const advance = () => {
      if (visibleRef.current) go(currentRef.current + 1)
      else setCycle((value) => value + 1) // try again later
    }
    // A timed scene moves on when its video reaches its end (it may have
    // started late on a phone); the timer is the fallback when nothing plays.
    const timer = window.setTimeout(advance, timed ? step + 4000 : step)
    const onTime = () => {
      if (video && video.duration > 0 && video.currentTime >= video.duration - 0.45) {
        video.removeEventListener('timeupdate', onTime)
        advance()
      }
    }
    if (timed && video) video.addEventListener('timeupdate', onTime)
    // Phones (owner video, Dec 2026: «الفيديوهات بتعلّق»): the next clip was
    // `preload="none"` until its turn, so every switch waited on a download
    // and stalled on the poster. A few seconds before the switch, start
    // buffering it — once, and never on Save-Data / 2G / 3G.
    const warm = window.setTimeout(
      () => {
        const wide = window.matchMedia(WIDE).matches
        if ((!wide && !phoneReadyRef.current) || frugalRef.current || !visibleRef.current) return
        const next = videosRef.current[(currentRef.current + 1) % clips.length]
        if (next && next.preload !== 'auto' && next.readyState === 0) {
          next.preload = 'auto'
          next.load()
        }
      },
      Math.max(500, step - WARM_AHEAD_MS),
    )
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(warm)
      video?.removeEventListener('timeupdate', onTime)
    }
  }, [cycle, paused, reduce, clips, go])

  const togglePause = () => {
    pausedRef.current = !pausedRef.current
    setPaused(pausedRef.current)
    apply()
  }

  const active = clips[current]

  return (
    <section
      ref={rootRef}
      className={`hv${paused ? ' is-paused' : ''}${clips.length === 1 ? ' is-single' : ''}`}
      aria-labelledby={labelledBy}
    >
      <div className="wrap hv-grid">
        <div className="hv-copy">
          {active !== undefined && active.label !== '' && (
            <span className="hv-place">
              <i aria-hidden="true" />
              <span className="hv-pl-in">
                <b key={active.id}>{active.label}</b>
              </span>
            </span>
          )}
          {children}
        </div>

        <div className="hv-frame" aria-hidden="true">
          <div className="hv-slides">
            {clips.map((clip, index) => (
              <div
                key={clip.id}
                data-clip={clip.id}
                className={index === current ? 'hv-sl on' : 'hv-sl'}
              >
                {posted.has(index) ? (
                  <picture className="hv-po">
                    {(clip.posterWide ?? (index === 0 ? firstWidePoster : null)) ? (
                      <source
                        media={WIDE}
                        srcSet={(clip.posterWide ?? firstWidePoster) as string}
                      />
                    ) : null}
                    <img
                      src={clip.poster}
                      alt=""
                      decoding="async"
                      {...(index === 0 ? { fetchPriority: 'high' as const } : {})}
                    />
                  </picture>
                ) : null}
                <video
                  ref={(node) => {
                    videosRef.current[index] = node
                  }}
                  muted
                  playsInline
                  // A timed scene plays once and holds its last frame through the fade.
                  loop={clip.ms === undefined}
                  preload="none"
                  tabIndex={-1}
                >
                  {/* H.264 first: hardware-decoded everywhere, so three clips side
                      by side on a desktop and one on an older phone play smoothly
                      (VP9 is often decoded in software). WebM stays as a fallback. */}
                  {clip.mp4Wide ? (
                    <source src={clip.mp4Wide} type="video/mp4" media={WIDE} />
                  ) : null}
                  {clip.mp4 ? <source src={clip.mp4} type="video/mp4" /> : null}
                  {clip.webm ? <source src={clip.webm} type="video/webm" /> : null}
                </video>
                <span className="hv-cap">{clip.short}</span>
              </div>
            ))}
          </div>
        </div>

        <div
          className="hv-tabs"
          role="group"
          aria-label={tabsLabel}
          style={{ '--hv-n': clips.length } as CSSProperties}
        >
          {/* One video (the phone montage): no tabs, only the pause button. */}
          {(clips.length > 1 ? clips : []).map((clip, index) => (
            <button
              key={clip.id}
              type="button"
              className={
                index === current ? 'hv-tab on' : index < current ? 'hv-tab done' : 'hv-tab'
              }
              aria-pressed={index === current}
              onClick={() => go(index)}
              style={{ '--hv-ms': `${clip.ms ?? HERO_STEP_MS}ms` } as CSSProperties}
            >
              <span className="bar" aria-hidden="true">
                <i key={index === current ? `on-${cycle}` : 'off'} />
              </span>
              <span>{clip.short}</span>
            </button>
          ))}
          <button
            type="button"
            className="hv-pause"
            aria-pressed={paused}
            aria-label={paused ? playLabel : pauseLabel}
            title={paused ? playLabel : pauseLabel}
            onClick={togglePause}
          >
            {paused ? (
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 4.5v15l12-7.5-12-7.5Z" fill="currentColor" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 4h3.5v16H7zM13.5 4H17v16h-3.5z" fill="currentColor" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </section>
  )
}
