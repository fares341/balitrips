/**
 * One way to build the real (3D) map, shared by the public map
 * (`map-explorer.tsx`) and Studio (coordinate picker, places overview), so the
 * dashboard shows exactly the map visitors get.
 */

import {
  SAND_IMAGE,
  SHIELD_IMAGE,
  MAP_GLYPHS_PATH,
  TOWN_DOT_IMAGE,
  WAVES_IMAGE,
  REAL_BOUNDS,
  REAL_MAX_BOUNDS,
  REAL_MAX_PITCH,
  REAL_MAX_ZOOM,
  REAL_MIN_ZOOM,
  RTL_TEXT_PLUGIN_BACKUP,
  RTL_TEXT_PLUGIN_URL,
  buildStyle,
  lightStyle,
  type MapSettings,
} from './map-style'
import {
  engineFromBackup,
  ensureRtlTextPlugin,
  type MapEngine,
  type MapLike,
} from './maplibre-loader'

export interface RealMapOptions {
  /** Page / Studio language, for OSM labels (Arabic loads the RTL text plugin). */
  locale?: string
  /** Free-area outline: dims everything outside it (public map, no full access). */
  freeZone?: [number, number][] | null
  /** Open on this point instead of the whole island. */
  center?: [number, number]
  zoom?: number
  /** Opening tilt / turn (with `center`). */
  pitch?: number
  bearing?: number
  /** Straight down only (the public map is 2D, client Oct 2026): no tilt, no turn. */
  flat?: boolean
  /** false: a static preview that ignores pointer input (place page). */
  interactive?: boolean
  /** The clean, light 2D base of the public map (v2). */
  light?: boolean
  /** Symbol fade in ms (MapLibre default 300). */
  fadeDuration?: number
}

/** Throws when the engine refuses (e.g. no WebGL) — callers fall back. */
export function createRealMap(
  engine: MapEngine,
  container: HTMLElement,
  settings: MapSettings,
  options: RealMapOptions = {},
): MapLike {
  if (options.locale === 'ar') {
    // The plugin runs in the map's worker, where a path has no page to start from.
    ensureRtlTextPlugin(
      engine,
      engineFromBackup()
        ? new URL(RTL_TEXT_PLUGIN_BACKUP, window.location.href).href
        : RTL_TEXT_PLUGIN_URL,
    )
  }
  const map = new engine.Map({
    container,
    style: options.light
      ? lightStyle(buildStyle(settings, { locale: options.locale }), {
          // MapLibre needs an absolute glyph URL; ours lives next to the page.
          glyphs: `${window.location.origin}${MAP_GLYPHS_PATH}`,
        })
      : buildStyle(settings, { freeZone: options.freeZone ?? null, locale: options.locale }),
    ...(options.center
      ? {
          center: options.center,
          zoom: options.zoom ?? 14,
          pitch: options.pitch ?? 0,
          bearing: options.bearing ?? 0,
        }
      : { bounds: REAL_BOUNDS, fitBoundsOptions: { padding: 20 } }),
    maxBounds: REAL_MAX_BOUNDS,
    minZoom: REAL_MIN_ZOOM,
    maxZoom: REAL_MAX_ZOOM,
    maxPitch: options.flat === true ? 0 : REAL_MAX_PITCH,
    ...(options.flat === true ? { dragRotate: false, pitchWithRotate: false } : {}),
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    // The pages draw their own attribution line (always visible, in the site font).
    attributionControl: false,
    ...(options.fadeDuration !== undefined ? { fadeDuration: options.fadeDuration } : {}),
    // One Bali, never repeated sideways (less to draw while panning).
    renderWorldCopies: false,
    // The page's own wrapper owns the keyboard.
    keyboard: false,
    ...(options.interactive === false ? { interactive: false } : {}),
  })
  const canvas = map.getCanvas?.()
  if (canvas) canvas.tabIndex = -1
  // The water texture is drawn here (no sprite file): added on first request.
  map.on('styleimagemissing', (event) => {
    const id = (event as { id?: string } | undefined)?.id
    if (id === WAVES_IMAGE && map.hasImage?.(WAVES_IMAGE) === false) {
      const img = wavesImage()
      if (img) map.addImage?.(WAVES_IMAGE, img, { pixelRatio: 2 })
    }
    if (id === SAND_IMAGE && map.hasImage?.(SAND_IMAGE) === false) {
      const img = sandImage()
      if (img) map.addImage?.(SAND_IMAGE, img, { pixelRatio: 2 })
    }
    if (id === TOWN_DOT_IMAGE && map.hasImage?.(TOWN_DOT_IMAGE) === false) {
      const img = townDotImage()
      if (img) map.addImage?.(TOWN_DOT_IMAGE, img, { pixelRatio: 2 })
    }
    if (id === SHIELD_IMAGE && map.hasImage?.(SHIELD_IMAGE) === false) {
      const img = shieldImage()
      if (img) map.addImage?.(SHIELD_IMAGE, img, { pixelRatio: 2 })
    }
  })
  return map
}

/** A soft wave texture (two staggered ripples), so water reads as water up close. */
function wavesImage(): { width: number; height: number; data: Uint8ClampedArray } | null {
  const W = 64
  const H = 32
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return null
  g.strokeStyle = 'rgba(255,255,255,0.55)'
  g.lineWidth = 1.6
  g.lineCap = 'round'
  const ripple = (x0: number, y0: number) => {
    g.beginPath()
    for (let x = 0; x <= 22; x += 1) {
      const y = y0 + Math.sin((x / 22) * Math.PI * 2) * 2.2
      if (x === 0) g.moveTo(x0 + x, y)
      else g.lineTo(x0 + x, y)
    }
    g.stroke()
  }
  ripple(4, 9)
  ripple(36, 25)
  const data = g.getImageData(0, 0, W, H).data
  return { width: W, height: H, data }
}

/** Fine sand grain: scattered warm specks on transparent (fixed seed). */
function sandImage(): { width: number; height: number; data: Uint8ClampedArray } | null {
  const W = 48
  const H = 48
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return null
  let seed = 7
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 70; i += 1) {
    const light = rnd() > 0.5
    g.fillStyle = light ? 'rgba(255,250,235,0.85)' : 'rgba(176,138,74,0.45)'
    g.beginPath()
    g.arc(rnd() * W, rnd() * H, 0.6 + rnd() * 0.9, 0, Math.PI * 2)
    g.fill()
  }
  const data = g.getImageData(0, 0, W, H).data
  return { width: W, height: H, data }
}

/** Apple / Tiqets town marker: a small dark dot on a thin white ring. */
function townDotImage(): { width: number; height: number; data: Uint8ClampedArray } | null {
  const W = 14
  const c = document.createElement('canvas')
  c.width = W
  c.height = W
  const g = c.getContext('2d')
  if (!g) return null
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(W / 2, W / 2, 5.5, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#2b2f38'
  g.beginPath()
  g.arc(W / 2, W / 2, 3.8, 0, Math.PI * 2)
  g.fill()
  return { width: W, height: W, data: g.getImageData(0, 0, W, W).data }
}

/**
 * Indonesian route marker as on the Apple / Tiqets map: a white hexagon
 * (pointed sides) with a grey edge and a red band on top. 22×20px at 2×.
 */
function shieldImage(): { width: number; height: number; data: Uint8ClampedArray } | null {
  const W = 44
  const H = 40
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return null
  const hex = () => {
    g.beginPath()
    g.moveTo(11, 2)
    g.lineTo(W - 11, 2)
    g.lineTo(W - 2, H / 2)
    g.lineTo(W - 11, H - 2)
    g.lineTo(11, H - 2)
    g.lineTo(2, H / 2)
    g.closePath()
  }
  hex()
  g.fillStyle = '#ffffff'
  g.fill()
  g.save()
  hex()
  g.clip()
  g.fillStyle = '#c8102e'
  g.fillRect(0, 0, W, 7)
  g.restore()
  hex()
  g.lineWidth = 2.5
  g.strokeStyle = '#59606b'
  g.stroke()
  return { width: W, height: H, data: g.getImageData(0, 0, W, H).data }
}
