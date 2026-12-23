/**
 * MapLibre GL, loaded at runtime from a pinned CDN build — not an npm
 * dependency (the Docker image installs from a frozen lockfile).
 *
 * Only the slice of the API the map uses is typed here (`MapLike`), which also
 * lets a test harness inject a stand-in engine (`EngineLoader`).
 */

export const MAPLIBRE_VERSION = '5.6.0'
export const MAPLIBRE_JS = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`
export const MAPLIBRE_CSS = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`
/** The same files on our own server, for when the CDN does not answer. */
export const MAPLIBRE_JS_BACKUP = `/vendor/maplibre-gl-${MAPLIBRE_VERSION}.js`
export const MAPLIBRE_CSS_BACKUP = `/vendor/maplibre-gl-${MAPLIBRE_VERSION}.css`

type LngLatLike = [number, number]

export interface LngLatBoundsLike {
  getWest(): number
  getEast(): number
  getNorth(): number
  getSouth(): number
}

export interface CameraOptions {
  center?: LngLatLike
  zoom?: number
  pitch?: number
  bearing?: number
  duration?: number
  easing?: (t: number) => number
  essential?: boolean
  offset?: [number, number]
  padding?: { top: number; bottom: number; left: number; right: number }
}

export interface MapLike {
  on(type: string, listener: (event?: unknown) => void): unknown
  on(type: string, layerId: string, listener: (event?: unknown) => void): unknown
  off(type: string, listener: (event?: unknown) => void): unknown
  once(type: string, listener: (event?: unknown) => void): unknown
  project(lngLat: LngLatLike): { x: number; y: number }
  unproject(point: [number, number]): { lng: number; lat: number }
  getCenter(): { lng: number; lat: number }
  stop(): unknown
  loaded?(): boolean
  isStyleLoaded?(): boolean
  getBounds(): LngLatBoundsLike
  getZoom(): number
  getPitch(): number
  getBearing(): number
  flyTo(options: CameraOptions): unknown
  easeTo(options: CameraOptions): unknown
  jumpTo(options: CameraOptions): unknown
  fitBounds(
    bounds: [LngLatLike, LngLatLike],
    options?: { padding?: CameraOptions['padding']; duration?: number; maxZoom?: number },
  ): unknown
  cameraForBounds(
    bounds: [LngLatLike, LngLatLike],
    options?: { padding?: CameraOptions['padding'] },
  ): { zoom?: number; center?: LngLatLike | { lng: number; lat: number } } | undefined
  setMinZoom?(zoom: number): unknown
  queryRenderedFeatures?(
    geometry: [number, number] | [[number, number], [number, number]],
    options?: { layers?: string[] },
  ): unknown[]
  getPadding?(): { top?: number; bottom?: number; left?: number; right?: number }
  setPadding?(padding: { top: number; bottom: number; left: number; right: number }): unknown
  setLayoutProperty?(layer: string, name: string, value: unknown): unknown
  setFilter?(layer: string, filter: unknown): unknown
  getContainer?(): HTMLElement
  zoomIn(options?: { duration?: number }): unknown
  zoomOut(options?: { duration?: number }): unknown
  panBy(offset: [number, number], options?: { duration?: number }): unknown
  addSource(id: string, source: Record<string, unknown>): unknown
  addLayer(layer: Record<string, unknown>): unknown
  getLayer(id: string): unknown
  getSource(id: string): unknown
  removeLayer(id: string): unknown
  removeSource(id: string): unknown
  resize(): unknown
  remove(): void
  getCanvas?(): HTMLCanvasElement
  hasImage?(id: string): boolean
  addImage?(
    id: string,
    image: { width: number; height: number; data: Uint8Array | Uint8ClampedArray },
    options?: {
      pixelRatio?: number
      /** Stretchable bands and the text box, for `icon-text-fit` images. */
      stretchX?: [number, number][]
      stretchY?: [number, number][]
      content?: [number, number, number, number]
    },
  ): unknown
}

export interface MapOptions {
  container: HTMLElement
  style: Record<string, unknown>
  bounds?: [LngLatLike, LngLatLike]
  maxBounds?: [LngLatLike, LngLatLike]
  minZoom?: number
  maxZoom?: number
  maxPitch?: number
  attributionControl?: false
  pixelRatio?: number
  center?: LngLatLike
  zoom?: number
  pitch?: number
  keyboard?: boolean
  /** false: a static preview (no pan / zoom / rotate handlers). */
  interactive?: boolean
  bearing?: number
  dragRotate?: boolean
  pitchWithRotate?: boolean
  touchPitch?: boolean
  renderWorldCopies?: boolean
  fadeDuration?: number
  fitBoundsOptions?: { padding?: CameraOptions['padding'] | number }
  /** MapLibre 5: keep the canvas for `toDataURL` (off — the map is protected). */
  canvasContextAttributes?: { antialias?: boolean; preserveDrawingBuffer?: boolean }
}

export interface MapEngine {
  Map: new (options: MapOptions) => MapLike
  setRTLTextPlugin?(url: string, lazy: boolean): Promise<void> | void
  getRTLTextPluginStatus?(): string
}

/**
 * Arabic shaping for map labels: MapLibre's RTL text plugin, pinned and
 * lazy (only fetched once a label actually needs it). Safe to call often.
 */
export function ensureRtlTextPlugin(engine: MapEngine, url: string): void {
  try {
    if (engine.getRTLTextPluginStatus?.() !== 'unavailable') return
    const done = engine.setRTLTextPlugin?.(url, true)
    if (done instanceof Promise) done.catch(() => undefined)
  } catch {
    // Labels fall back to unshaped text; the page's own markers are unaffected.
  }
}

export type EngineLoader = () => Promise<MapEngine>

declare global {
  interface Window {
    maplibregl?: MapEngine
  }
}

/** How long each source may take before the next one, or the error, shows. */
const LOAD_TIMEOUT_MS = 15_000

let pending: Promise<MapEngine> | null = null
let backup = false

/** The CDN did not answer and the engine came from our own server. */
export const engineFromBackup = () => backup

function addStyles(href: string, onFail?: () => void) {
  if (document.querySelector(`link[href="${href}"][rel="stylesheet"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.crossOrigin = 'anonymous'
  if (onFail) link.onerror = onFail
  document.head.appendChild(link)
}

function loadEngine(src: string): Promise<MapEngine> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.crossOrigin = 'anonymous'
    const fail = (why: string) => {
      window.clearTimeout(timer)
      script.remove()
      reject(new Error(why))
    }
    const timer = window.setTimeout(() => fail('maplibre-gl timed out'), LOAD_TIMEOUT_MS)
    script.onload = () => {
      if (!window.maplibregl) {
        fail('maplibre-gl did not register')
        return
      }
      window.clearTimeout(timer)
      resolve(window.maplibregl)
    }
    script.onerror = () => fail('maplibre-gl failed to load')
    document.head.appendChild(script)
  })
}

/**
 * Inject the pinned stylesheet + script once and resolve with
 * `window.maplibregl`: from the CDN (close to every visitor; our server is in
 * Singapore), else the same build from our own server.
 */
export const loadMapLibre: EngineLoader = () => {
  if (window.maplibregl) return Promise.resolve(window.maplibregl)
  if (pending) return pending
  addStyles(MAPLIBRE_CSS, () => addStyles(MAPLIBRE_CSS_BACKUP))
  pending = loadEngine(MAPLIBRE_JS)
    .catch(() => {
      addStyles(MAPLIBRE_CSS_BACKUP)
      return loadEngine(MAPLIBRE_JS_BACKUP).then((engine) => {
        backup = true
        return engine
      })
    })
    .catch((reason: unknown) => {
      // Cleared, so «Try again» really asks again.
      pending = null
      throw reason
    })
  return pending
}
