/**
 * The real (3D) map's MapLibre style. Pure data, no DOM.
 *
 * LICENCE-CLEAN BY DEFAULT (verified by the coordinator, 2026-10):
 *  - base map: OpenFreeMap vector tiles (OpenMapTiles schema) — commercial
 *    use allowed, no key; attribution "© OpenMapTiles © OpenStreetMap
 *    contributors" required. Styled here in the site palette after the
 *    client's artwork: deep ocean, a turquoise glow along the coast, green
 *    forest / grass / rice land, sand beaches, subtle roads.
 *  - terrain + hillshade: AWS Terrain Tiles (terrarium) — public data;
 *    credit "SRTM and GMTED2010 data courtesy of the U.S. Geological Survey;
 *    ETOPO1 NOAA".
 *  - satellite: OFF unless Studio → Map has a provider WITH a key AND the
 *    "licence confirmed" box ticked (`mapViewSettings`). Providers: ArcGIS
 *    Location Platform (Esri World Imagery, token) or Mapbox Raster Tiles
 *    (`mapbox.satellite`, token). The free public Esri endpoint and EOX
 *    Sentinel-2 cloudless (CC BY-NC-SA) are deliberately NOT here.
 *
 * Labels: in the viewer's language where OSM has it (`name:ar`, `name:en`,
 * `name:id`), else the Latin name. Arabic shaping needs MapLibre's RTL text
 * plugin, loaded lazily for the Arabic page (`ensureRtlTextPlugin`). Site
 * places and the client's landmarks are HTML markers in the site font.
 */

export const SATELLITE_PROVIDERS = ['none', 'esri', 'mapbox'] as const
export type SatelliteProvider = (typeof SATELLITE_PROVIDERS)[number]

/**
 * Studio → Map, as stored (site_settings key `map`). Admin-only: the keys are
 * public, domain-restricted browser tokens, but only the ACTIVE one is ever
 * sent to a page (`mapViewSettings`).
 */
export interface StoredMapSettings {
  satellite: SatelliteProvider
  /** ArcGIS Location Platform API key (basemap/imagery privilege). */
  esriKey: string
  /** Mapbox public access token (pk.…). */
  mapboxToken: string
  /** "I confirm the licence/plan for commercial use" — required for satellite. */
  licenceConfirmed: boolean
  /** Terrain relief on the real map; 1 = true scale. */
  exaggeration: number
  /** Camera tilt (degrees) of the 3D view. */
  tiltOnEnter: number
}

/** What a page receives: the effective provider and only its key. */
export interface MapSettings {
  satellite: SatelliteProvider
  satelliteKey: string
  exaggeration: number
  tiltOnEnter: number
}

export const STORED_MAP_DEFAULTS: StoredMapSettings = {
  satellite: 'none',
  esriKey: '',
  mapboxToken: '',
  licenceConfirmed: false,
  exaggeration: 1.5,
  tiltOnEnter: 50,
}

export const MAP_SETTING_DEFAULTS: MapSettings = {
  satellite: 'none',
  satelliteKey: '',
  exaggeration: 1.5,
  tiltOnEnter: 50,
}

export const EXAGGERATION_RANGE = { min: 1, max: 3 } as const
export const TILT_RANGE = { min: 0, max: 75 } as const

/**
 * Satellite is on only with a provider, its key and the licence confirmed;
 * anything less falls back to the vector map. The other provider's key is
 * never sent.
 */
export function mapViewSettings(stored: StoredMapSettings): MapSettings {
  const key =
    stored.satellite === 'esri'
      ? stored.esriKey.trim()
      : stored.satellite === 'mapbox'
        ? stored.mapboxToken.trim()
        : ''
  const on = stored.satellite !== 'none' && key !== '' && stored.licenceConfirmed
  return {
    satellite: on ? stored.satellite : 'none',
    satelliteKey: on ? key : '',
    exaggeration: stored.exaggeration,
    tiltOnEnter: stored.tiltOnEnter,
  }
}

type LngLat = [number, number]

interface Imagery {
  tiles: (key: string) => string
  size: number
  /** Deepest zoom the provider serves; MapLibre overzooms past it (no requests for missing tiles). */
  maxzoom: number
  attribution: string
}

const IMAGERY: Record<Exclude<SatelliteProvider, 'none'>, Imagery> = {
  esri: {
    tiles: (key) =>
      `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(key)}`,
    size: 256,
    maxzoom: 19,
    attribution: 'Powered by Esri | Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  },
  mapbox: {
    tiles: (key) =>
      `https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${encodeURIComponent(key)}`,
    // @2x tiles are 512 px: source zoom = map zoom − 1, so 18 here is map zoom 19.
    size: 512,
    maxzoom: 18,
    attribution: '© Mapbox © OpenStreetMap',
  },
}

const OMT_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles © OpenStreetMap contributors'
const TERRAIN_ATTRIBUTION =
  'Terrain: SRTM and GMTED2010 data courtesy of the U.S. Geological Survey; ETOPO1 NOAA'

/** The attribution line for exactly the layers in use. */
export function attributionsFor(settings: MapSettings): string[] {
  const out: string[] = []
  if (settings.satellite !== 'none') out.push(IMAGERY[settings.satellite].attribution)
  out.push(OMT_ATTRIBUTION, TERRAIN_ATTRIBUTION)
  return out
}

/** The opening camera box (the main island). */
export const REAL_BOUNDS: [LngLat, LngLat] = [
  [114.4, -8.88],
  [115.72, -8.05],
]
/**
 * The public map opens on Bali complete (owner, 23 Dec 2026, with a
 * screenshot): the north coast above Lovina to Uluwatu, Medewi in the west to
 * Amed, and all of Nusa Penida. Results farther out widen it. The far west
 * stays one pan away.
 */
export const OPENING_VIEW: [LngLat, LngLat] = [
  [114.86, -8.86],
  [115.68, -8.1],
]
/** Panning stops here. */
export const REAL_MAX_BOUNDS: [LngLat, LngLat] = [
  [113.6, -9.6],
  [116.6, -7.3],
]
export const REAL_MIN_ZOOM = 6
export const REAL_MAX_ZOOM = 19
export const REAL_MAX_PITCH = 80

/** MapLibre's RTL text plugin (Arabic shaping), pinned; loaded lazily. */
/** Water ripple texture, drawn at runtime by real-map.ts (no sprite file). */
export const WAVES_IMAGE = 'bt-waves'
/** Beach sand grain texture, drawn at runtime by real-map.ts. */
export const SAND_IMAGE = 'bt-sand'
/** The light map's town dot (Apple / Tiqets: a small dark dot beside the name). */
export const TOWN_DOT_IMAGE = 'bt-town-dot'
/** The light map's road number shield (Indonesian route marker: white, red top). */
export const SHIELD_IMAGE = 'bt-shield'

export const RTL_TEXT_PLUGIN_URL =
  'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js'
/** The same file on our own server (see `maplibre-loader.ts`). */
export const RTL_TEXT_PLUGIN_BACKUP = '/vendor/mapbox-gl-rtl-text-0.3.0.js'

/** The artwork's palette. */
const C = {
  land: '#6c9a4a',
  forest: '#2f6a37',
  grass: '#7ea955',
  farm: '#9cc365',
  wetland: '#5c9a73',
  sand: '#f3dca2',
  sandEdge: '#d9b878',
  town: '#cdb894',
  park: '#4e8b46',
  ocean: '#0d4a73',
  shallow: '#2fb3bd',
  surf: '#86e0d4',
  river: '#2f8fb0',
  inland: '#3aa9d8',
  shore: '#155f86',
  road: 'rgba(255,248,235,',
  building: '#e9dccb',
}

const FONT = ['Noto Sans Regular']
const FONT_ITALIC = ['Noto Sans Italic']
const HALO = 'rgba(8,20,26,0.85)'

/** Name in the viewer's language where OSM has it, else the Latin name. */
export function nameExpression(locale: string): unknown[] {
  const own = locale === 'ar' ? 'name:ar' : locale === 'id' ? 'name:id' : 'name:en'
  return ['coalesce', ['get', own], ['get', 'name:latin'], ['get', 'name:en'], ['get', 'name']]
}

type Layer = Record<string, unknown>

function roadLayer(
  id: string,
  classes: string[],
  minzoom: number,
  alpha: number,
  w0: number,
  w1: number,
): Layer {
  return {
    id,
    type: 'line',
    source: 'omt',
    'source-layer': 'transportation',
    minzoom,
    filter: [
      'all',
      ['in', ['get', 'class'], ['literal', classes]],
      ['!=', ['get', 'brunnel'], 'tunnel'],
    ],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': `${C.road}${alpha})`,
      'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], minzoom, w0, 18, w1],
      'line-opacity': ['interpolate', ['linear'], ['zoom'], minzoom, 0, minzoom + 0.6, 1],
    },
  }
}

function fill(id: string, layer: string, classes: string[], color: string, opacity: number): Layer {
  return {
    id,
    type: 'fill',
    source: 'omt',
    'source-layer': layer,
    filter: ['in', ['get', 'class'], ['literal', classes]],
    paint: { 'fill-color': color, 'fill-opacity': opacity, 'fill-antialias': true },
  }
}

/**
 * A glow along the INSIDE of the water polygons (positive offset = right of
 * the ring = water side in vector tiles), so the sea turns turquoise near
 * every shore, like the artwork's shallows.
 */
function coastGlow(id: string, color: string, widths: number[], opacity: number): Layer {
  const [w6 = 4, w10 = 12, w14 = 36, w18 = 90] = widths
  const width = ['interpolate', ['exponential', 1.6], ['zoom'], 6, w6, 10, w10, 14, w14, 18, w18]
  const half = [
    'interpolate',
    ['exponential', 1.6],
    ['zoom'],
    6,
    w6 / 2,
    10,
    w10 / 2,
    14,
    w14 / 2,
    18,
    w18 / 2,
  ]
  return {
    id,
    type: 'line',
    source: 'omt',
    'source-layer': 'water',
    // the sea only: no glow around ponds, pools and rivers inland
    filter: ['==', ['get', 'class'], 'ocean'],
    paint: {
      'line-color': color,
      'line-width': width,
      'line-offset': half,
      'line-blur': half,
      'line-opacity': opacity,
    },
  }
}

export interface StyleOptions {
  /** Page language, for OSM labels. */
  locale?: string
  /**
   * The free area's outline (closed lon/lat ring). When given, everything
   * outside it is dimmed and the outline is drawn — for viewers without
   * full-map access.
   */
  freeZone?: LngLat[] | null
}

/** A rectangle well beyond the max bounds, with the free zone cut out of it. */
export function outsideMask(ring: readonly LngLat[]): LngLat[][] {
  const outer: LngLat[] = [
    [110, -12],
    [120, -12],
    [120, -5],
    [110, -5],
    [110, -12],
  ]
  return [outer, [...ring].reverse()]
}

export function buildStyle(settings: MapSettings, options: StyleOptions = {}): Layer {
  const NAME = nameExpression(options.locale ?? 'en')
  const dem = {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    encoding: 'terrarium',
    tileSize: 256,
    maxzoom: 15,
    attribution: TERRAIN_ATTRIBUTION,
  }
  const satellite =
    (settings.satellite === 'esri' || settings.satellite === 'mapbox') &&
    settings.satelliteKey !== ''
  const layers: Layer[] = [
    { id: 'land', type: 'background', paint: { 'background-color': C.land } },
    fill('landcover-farm', 'landcover', ['farmland'], C.farm, 0.85),
    fill('landcover-grass', 'landcover', ['grass'], C.grass, 0.8),
    fill('landcover-wood', 'landcover', ['wood'], C.forest, 0.85),
    fill('landcover-wetland', 'landcover', ['wetland'], C.wetland, 0.7),
    // Beaches: warm sand with a grain texture up close and a soft edge.
    fill('landcover-sand', 'landcover', ['sand'], C.sand, 1),
    {
      id: 'beach-grain',
      type: 'fill',
      source: 'omt',
      'source-layer': 'landcover',
      minzoom: 13,
      filter: ['==', ['get', 'class'], 'sand'],
      paint: {
        'fill-pattern': SAND_IMAGE,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 15, 0.7],
      },
    },
    {
      id: 'beach-edge',
      type: 'line',
      source: 'omt',
      'source-layer': 'landcover',
      minzoom: 13,
      filter: ['==', ['get', 'class'], 'sand'],
      paint: {
        'line-color': C.sandEdge,
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 18, 2],
        'line-opacity': 0.6,
      },
    },
    fill(
      'landuse-town',
      'landuse',
      ['residential', 'suburb', 'neighbourhood', 'commercial', 'retail'],
      C.town,
      0.38,
    ),
    {
      id: 'park',
      type: 'fill',
      source: 'omt',
      'source-layer': 'park',
      paint: { 'fill-color': C.park, 'fill-opacity': 0.45 },
    },
    // The sea: deep blue from afar, turning clearer blue as you come closer,
    // so it still reads as water at street level.
    {
      id: 'water',
      type: 'fill',
      source: 'omt',
      'source-layer': 'water',
      filter: ['==', ['get', 'class'], 'ocean'],
      paint: {
        'fill-color': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6,
          C.ocean,
          11,
          '#16658f',
          14,
          '#2386b5',
          17,
          '#2f9bc9',
        ],
        'fill-antialias': true,
      },
    },
    // Lakes, rivers, ponds, pools: a brighter water blue with a clear shoreline.
    {
      id: 'water-inland',
      type: 'fill',
      source: 'omt',
      'source-layer': 'water',
      filter: ['!=', ['get', 'class'], 'ocean'],
      paint: { 'fill-color': C.inland, 'fill-antialias': true },
    },
    // Kept narrow on purpose: wide blurred lines leak past the vector-tile
    // buffer and show as streaks across the sea along tile seams.
    coastGlow('coast-shallows', C.shallow, [3, 6, 10, 14], 0.6),
    coastGlow('coast-surf', C.surf, [1, 2, 3.5, 5], 0.9),
    // Ripples on all water when close, so the surface looks like water.
    {
      id: 'water-texture',
      type: 'fill',
      source: 'omt',
      'source-layer': 'water',
      minzoom: 11,
      paint: {
        'fill-pattern': WAVES_IMAGE,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 13, 0.35, 16, 0.6],
      },
    },
    {
      id: 'water-shore',
      type: 'line',
      source: 'omt',
      'source-layer': 'water',
      minzoom: 10,
      paint: {
        'line-color': C.shore,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.4, 14, 1.2, 18, 2.4],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0, 12, 0.8],
      },
    },
    {
      id: 'waterway-casing',
      type: 'line',
      source: 'omt',
      'source-layer': 'waterway',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['river', 'stream', 'canal']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': C.shore,
        'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 12, 1.6, 18, 9],
        'line-opacity': 0.7,
      },
    },
    {
      id: 'waterway',
      type: 'line',
      source: 'omt',
      'source-layer': 'waterway',
      minzoom: 10,
      filter: ['in', ['get', 'class'], ['literal', ['river', 'stream', 'canal']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': C.inland,
        'line-width': [
          'interpolate',
          ['exponential', 1.4],
          ['zoom'],
          10,
          ['match', ['get', 'class'], 'river', 1.2, 0.5],
          18,
          ['match', ['get', 'class'], 'river', 7, 3.5],
        ],
      },
    },
  ]
  if (satellite) {
    layers.push({
      id: 'satellite',
      type: 'raster',
      source: 'satellite',
      paint: { 'raster-fade-duration': 250, 'raster-saturation': 0.15, 'raster-contrast': 0.08 },
    })
  }
  layers.push(
    {
      id: 'hillshade',
      type: 'hillshade',
      source: 'hillshade',
      paint: {
        'hillshade-illumination-direction': 315,
        'hillshade-illumination-anchor': 'map',
        'hillshade-exaggeration': satellite
          ? ['interpolate', ['linear'], ['zoom'], 8, 0.3, 12, 0.18, 15, 0.08]
          : ['interpolate', ['linear'], ['zoom'], 8, 0.6, 12, 0.45, 15, 0.25],
        'hillshade-shadow-color': 'rgba(18,44,30,0.7)',
        'hillshade-highlight-color': 'rgba(255,240,205,0.35)',
        'hillshade-accent-color': 'rgba(20,40,30,0.3)',
      },
    },
    roadLayer('road-path', ['path'], 15, 0.45, 0.6, 1.6),
    roadLayer('road-minor', ['minor', 'service', 'track'], 13.5, 0.55, 0.4, 5),
    roadLayer('road-tertiary', ['tertiary'], 11.5, 0.65, 0.5, 7),
    roadLayer('road-secondary', ['secondary'], 10, 0.7, 0.5, 9),
    roadLayer('road-primary', ['primary', 'trunk', 'motorway'], 8.5, 0.8, 0.6, 12),
    {
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: 'omt',
      'source-layer': 'building',
      minzoom: 15,
      paint: {
        'fill-extrusion-color': C.building,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 4],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.6, 0.85],
      },
    },
    {
      id: 'osm-road-names',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'transportation_name',
      minzoom: 14,
      layout: {
        'symbol-placement': 'line',
        'text-field': NAME,
        'text-font': FONT,
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10, 18, 13],
      },
      paint: { 'text-color': '#fff7e8', 'text-halo-color': HALO, 'text-halo-width': 1.4 },
    },
    {
      id: 'osm-water-names',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'water_name',
      minzoom: 9,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'text-field': NAME, 'text-font': FONT_ITALIC, 'text-size': 12 },
      paint: { 'text-color': '#bff1f8', 'text-halo-color': HALO, 'text-halo-width': 1.2 },
    },
    {
      id: 'osm-waterway-names',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'waterway',
      minzoom: 13,
      filter: ['==', ['get', 'class'], 'river'],
      layout: {
        'symbol-placement': 'line',
        'text-field': NAME,
        'text-font': FONT_ITALIC,
        'text-size': 11.5,
      },
      paint: { 'text-color': '#d9f6ff', 'text-halo-color': C.shore, 'text-halo-width': 1.4 },
    },
    {
      id: 'osm-poi',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'poi',
      // Half the place labels it used to show (client: calmer map, street
      // names stay): later zoom, only the better-known points, more spacing.
      minzoom: 16,
      filter: ['<=', ['coalesce', ['get', 'rank'], 99], 12],
      layout: {
        'text-field': NAME,
        'text-font': FONT,
        'text-size': 11,
        'text-padding': 10,
        'text-max-width': 9,
        'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
        'text-radial-offset': 0.4,
      },
      paint: { 'text-color': '#ffe9c7', 'text-halo-color': HALO, 'text-halo-width': 1.3 },
    },
    {
      id: 'osm-peaks',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'mountain_peak',
      minzoom: 10.5,
      layout: {
        'text-field': [
          'case',
          ['has', 'ele'],
          [
            'format',
            NAME,
            {},
            '\n',
            {},
            ['concat', ['to-string', ['get', 'ele']], ' m'],
            { 'font-scale': 0.82 },
          ],
          NAME,
        ],
        'text-font': FONT,
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.5],
      },
      paint: { 'text-color': '#ffd6c2', 'text-halo-color': HALO, 'text-halo-width': 1.3 },
    },
    {
      id: 'osm-places',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'place',
      minzoom: 10.5,
      filter: [
        'in',
        ['get', 'class'],
        ['literal', ['city', 'town', 'village', 'suburb', 'island', 'islet']],
      ],
      layout: {
        'text-field': NAME,
        'text-font': FONT,
        'text-max-width': 8,
        'text-padding': 12,
        'text-size': [
          'match',
          ['get', 'class'],
          ['city', 'town'],
          13,
          ['village', 'island'],
          12,
          11,
        ],
      },
      paint: { 'text-color': '#ffffff', 'text-halo-color': HALO, 'text-halo-width': 1.4 },
    },
  )

  const sources: Record<string, unknown> = {
    omt: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution: OMT_ATTRIBUTION,
    },
    terrain: dem,
    // Relief shading: each 256px terrarium tile drawn over 512px, so the map
    // asks for tiles one zoom level up — about a quarter of the files (owner,
    // 9 Dec 2026: «الموقع ثقيل»; 16 tiles / 1.7 MB per visit before).
    hillshade: { ...dem, tileSize: 512 },
  }
  if (satellite && settings.satellite !== 'none') {
    const img = IMAGERY[settings.satellite]
    sources.satellite = {
      type: 'raster',
      tiles: [img.tiles(settings.satelliteKey)],
      tileSize: img.size,
      maxzoom: img.maxzoom,
      attribution: img.attribution,
    }
  }

  const zone = options.freeZone
  if (zone && zone.length > 3) {
    sources['free-zone'] = {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [zone] } },
    }
    sources['outside-free'] = {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: outsideMask(zone) },
      },
    }
    layers.push(
      {
        id: 'outside-free',
        type: 'fill',
        source: 'outside-free',
        paint: { 'fill-color': '#06202c', 'fill-opacity': 0.4 },
      },
      {
        id: 'free-zone-line',
        type: 'line',
        source: 'free-zone',
        paint: { 'line-color': '#71FF85', 'line-width': 2.5, 'line-dasharray': [3, 2.8] },
      },
    )
  }

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources,
    terrain: { source: 'terrain', exaggeration: settings.exaggeration },
    sky: {
      'sky-color': '#2f74c2',
      'horizon-color': '#f3d9b1',
      'fog-color': '#cfe0ea',
      'sky-horizon-blend': 0.55,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.82,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 7, 1, 12, 0.4, 14, 0],
    },
    layers,
  }
}

/**
 * The public map's base (map v3 sheet, owner Nov 2026): the same tile source
 * and layers as `buildStyle`, recoloured to natural greens — green land,
 * lighter green landuse and parks, a clear blue sea, soft white roads — with
 * relief, buildings, satellite, every OSM POI and every OSM place / waterway
 * label dropped. Area names come from a curated label layer instead
 * (`@/lib/map/area-labels`, added by the explorer).
 */
const LIGHT_DROP = new Set([
  'buildings-3d',
  'water-texture',
  'beach-grain',
  'beach-edge',
  'satellite',
  'outside-free',
  'free-zone-line',
  'osm-poi',
  'osm-places',
  'osm-waterway-names',
])

/** The light base's colours (exported for tests and the page background). */
export const LIGHT = {
  // Apple-Maps palette (owner reference: the Tiqets app map, Nov 2026),
  // sampled from it: a saturated blue sea, fresh green land, paler lowland.
  land: '#c4e896',
  green: '#b6e08c',
  landuse: '#cdeba6',
  sea: '#33aef3',
  areaText: '#173a20',
} as const

/**
 * Soft relief on the light map (Apple-style): the volcanoes read as shape,
 * never as dark patches on the green.
 */
const LIGHT_HILLSHADE = {
  'hillshade-illumination-direction': 315,
  'hillshade-illumination-anchor': 'map',
  'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 8, 0.32, 12, 0.24, 15, 0.14],
  'hillshade-shadow-color': 'rgba(52,92,48,0.55)',
  'hillshade-highlight-color': 'rgba(255,255,255,0.45)',
  'hillshade-accent-color': 'rgba(40,80,40,0.25)',
}

const LIGHT_SWAP: Record<string, string> = {
  [C.land]: LIGHT.land,
  [C.forest]: '#acdb86',
  [C.grass]: LIGHT.green,
  [C.farm]: LIGHT.landuse,
  [C.wetland]: '#b0dca0',
  [C.sand]: '#eee7bf',
  [C.town]: '#d6ebb8',
  [C.park]: LIGHT.green,
  [C.ocean]: LIGHT.sea,
  '#16658f': LIGHT.sea,
  '#2386b5': LIGHT.sea,
  '#2f9bc9': LIGHT.sea,
  [C.shallow]: '#5cbdee',
  [C.surf]: '#7ccbf0',
  [C.river]: LIGHT.sea,
  [C.inland]: LIGHT.sea,
  [C.shore]: '#4fb6ea',
  // Labels that stay (roads up close, seas, peaks): dark ink, white halo.
  '#fff7e8': '#2b332e',
  '#bff1f8': '#1d6b8f',
  '#ffd6c2': '#3f5236',
  [HALO]: 'rgba(255,255,255,0.95)',
  'rgba(255,248,235,': 'rgba(255,255,255,',
}

/**
 * Minor, secondary and tertiary roads only from zoom 13; peaks later than on
 * the 3D map.
 */
const LIGHT_MINZOOM: Record<string, number> = {
  'osm-peaks': 11,
  'road-minor': 13,
  'road-tertiary': 11,
  // Secondary roads join the main ones from the island view (Tiqets / Apple).
  'road-secondary': 8,
}

/**
 * Town names on the light map (Tiqets / Apple reference): small dark ink with
 * a white halo, under the curated area names (which are placed first and win
 * any overlap). Towns from the island view, villages once closer.
 */
function lightTownLayers(places: Layer | undefined): Layer[] {
  const layout = (places?.layout as Layer | undefined) ?? {}
  const base = {
    type: 'symbol',
    source: 'omt',
    'source-layer': 'place',
    paint: {
      'text-color': '#2b2f38',
      'text-halo-color': 'rgba(255,255,255,0.95)',
      'text-halo-width': 1.6,
    },
  }
  const text = (size: number) => ({
    'text-field': layout['text-field'],
    'text-font': layout['text-font'],
    'text-size': size,
    'text-max-width': 8,
    'text-padding': 6,
    'symbol-sort-key': ['get', 'rank'],
    // Apple / Tiqets: a small dark dot with the name beside it (either side,
    // whichever fits); dot and name show or hide together.
    'icon-image': TOWN_DOT_IMAGE,
    'text-variable-anchor': ['left', 'right'],
    'text-radial-offset': 0.55,
    'text-justify': 'auto',
  })
  return [
    {
      ...base,
      id: 'light-towns',
      minzoom: 8,
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
      layout: text(12),
    },
    {
      ...base,
      id: 'light-villages',
      minzoom: 11,
      filter: ['==', ['get', 'class'], 'village'],
      layout: text(11),
    },
  ]
}

/**
 * Apple / Tiqets roads, sampled from the owner's Tiqets video: on the island
 * view the main roads are a thin blue-grey line (#8d9cb3) and the smaller
 * ones a faint grey-green; closer in (from zoom 13) they turn into white
 * roads on a grey edge, like the Apple map. Widths: [zoom, px] stops.
 */
const ROAD_LOOK: Record<string, { far: string; fill: number[]; edge: number[] }> = {
  'road-primary': {
    far: '#8d9cb3',
    fill: [8, 1.6, 11, 2.2, 13, 3.6, 18, 12],
    edge: [11, 2.6, 13, 5.6, 18, 15],
  },
  'road-secondary': {
    far: '#a9b8ad',
    fill: [8, 0.7, 11, 1.4, 13, 2.6, 18, 9],
    edge: [11, 1.8, 13, 4.2, 18, 11.5],
  },
}
const ROAD_EDGE = 'rgba(128,138,130,0.85)'

function zoomStops(stops: number[]): unknown[] {
  return ['interpolate', ['exponential', 1.5], ['zoom'], ...stops]
}

/** The road line restyled (grey far out, white close in) and its edge beneath. */
function appleRoad(
  road: Layer,
  look: { far: string; fill: number[]; edge: number[] },
): [Layer, Layer] {
  const minzoom = look.fill[0]
  const fill = {
    ...road,
    minzoom,
    paint: {
      'line-color': ['interpolate', ['linear'], ['zoom'], 11.5, look.far, 13, '#ffffff'],
      'line-width': zoomStops(look.fill),
    },
  }
  const edge = {
    ...road,
    id: `${String(road.id)}-casing`,
    minzoom: 11,
    paint: {
      'line-color': ROAD_EDGE,
      'line-width': zoomStops(look.edge),
      // No edge on the island view (Tiqets draws one grey line there).
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 13, 1],
    },
  }
  return [edge, fill]
}

/**
 * Bali's built-up areas, drawn by hand from the map (OSM has almost no town
 * outlines here): the southern metro (Canggu → Seminyak → Kuta → Denpasar →
 * Sanur), Jimbaran, Nusa Dua and central Ubud. The sea is drawn on top, so
 * the outlines only need to be right on land.
 */
const BUILT_UP: [number, number][][] = [
  [
    [115.118, -8.632],
    [115.145, -8.618],
    [115.175, -8.612],
    [115.205, -8.596],
    [115.235, -8.594],
    [115.262, -8.622],
    [115.272, -8.66],
    [115.268, -8.705],
    [115.235, -8.722],
    [115.2, -8.738],
    [115.172, -8.74],
    [115.16, -8.722],
    [115.15, -8.69],
    [115.128, -8.662],
  ],
  // Jimbaran, Nusa Dua and central Ubud: loose, hand-drawn outlines (no
  // straight sides), rounded further by `smoothRing`.
  [
    [115.15, -8.76],
    [115.163, -8.755],
    [115.178, -8.757],
    [115.19, -8.762],
    [115.194, -8.772],
    [115.189, -8.783],
    [115.192, -8.792],
    [115.183, -8.801],
    [115.17, -8.798],
    [115.16, -8.802],
    [115.152, -8.79],
    [115.155, -8.776],
  ],
  [
    [115.203, -8.778],
    [115.215, -8.772],
    [115.228, -8.774],
    [115.24, -8.77],
    [115.245, -8.782],
    [115.243, -8.797],
    [115.238, -8.812],
    [115.228, -8.82],
    [115.215, -8.816],
    [115.207, -8.806],
    [115.21, -8.793],
    [115.202, -8.787],
  ],
  [
    [115.246, -8.5],
    [115.258, -8.494],
    [115.27, -8.497],
    [115.279, -8.505],
    [115.277, -8.516],
    [115.268, -8.524],
    [115.255, -8.523],
    [115.247, -8.514],
  ],
]

/**
 * Rounds a closed ring (Chaikin corner cutting): every corner becomes a soft
 * curve, so the drawn-in areas look hand-drawn rather than ruled.
 */
export function smoothRing(ring: readonly [number, number][], rounds = 3): [number, number][] {
  let out = [...ring]
  for (let r = 0; r < rounds; r++) {
    const next: [number, number][] = []
    out.forEach(([x0, y0], i) => {
      const [x1, y1] = out[(i + 1) % out.length] as [number, number]
      next.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25])
      next.push([x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75])
    })
    out = next
  }
  return out
}

/** Pale built-up land (see `lightStyle`), like the Apple / Tiqets map. */
function builtUp(): [string, Layer, Layer] {
  const source = {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: BUILT_UP.map((drawn) => {
        const ring = smoothRing(drawn)
        return {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] },
        }
      }),
    },
  }
  const layer = {
    id: 'light-built-up',
    type: 'fill',
    source: 'bt-built-up',
    minzoom: 8.5,
    paint: {
      'fill-color': '#eeefe9',
      // Opaque up close so the soft edge (see `softEdge`) doesn't show a
      // brighter rim where it overlaps the area.
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 0, 9.5, 0.6, 11, 0.85, 12.5, 1],
      'fill-antialias': true,
    },
  }
  return ['bt-built-up', source, layer]
}

/** How wide the fade from a pale area into the green is, in pixels. */
const SOFT_EDGE_STOPS: [number, number][] = [
  [8, 2],
  [10, 6],
  [12, 24],
  [14, 64],
  [16, 140],
]
const byZoom = (scale: number) => [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  ...SOFT_EDGE_STOPS.flatMap(([zoom, px]) => [zoom, px * scale]),
]

/**
 * A wide, fully blurred line along a fill's outline in the fill's own colour
 * and opacity: half of it lies outside the area and fades into the land
 * around it, so the edge reads as a smooth blend, not a cut.
 */
export function softEdge(area: Layer): Layer {
  const paint = (area.paint ?? {}) as Record<string, unknown>
  return {
    id: `${String(area.id)}-soft`,
    type: 'line',
    source: area.source,
    ...(area['source-layer'] ? { 'source-layer': area['source-layer'] } : {}),
    ...(area.filter ? { filter: area.filter } : {}),
    ...(area.minzoom !== undefined ? { minzoom: area.minzoom } : {}),
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': paint['fill-color'],
      'line-opacity': paint['fill-opacity'] ?? 1,
      'line-width': byZoom(1),
      // Blur over the whole half-width: full colour on the edge, nothing at
      // the line's outer rim.
      'line-blur': byZoom(0.5),
    },
  }
}

/** Route numbers on the main roads (2, 3, 4…), like the Apple / Tiqets map. */
function roadShields(): Layer {
  return {
    id: 'light-road-shields',
    type: 'symbol',
    source: 'omt',
    'source-layer': 'transportation_name',
    minzoom: 8,
    filter: [
      'all',
      ['has', 'ref'],
      ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      ['<=', ['length', ['get', 'ref']], 4],
    ],
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 200,
      'text-field': ['get', 'ref'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 10,
      'text-rotation-alignment': 'viewport',
      'icon-rotation-alignment': 'viewport',
      'icon-image': SHIELD_IMAGE,
      'text-offset': [0, 0.12],
      'text-padding': 12,
    },
    paint: { 'text-color': '#30363f' },
  }
}

/** How much larger every label is on the light map (px). */
export const LIGHT_LABEL_BUMP = 2

/**
 * Adds `by` px to a `text-size`: a number, or the outputs of a zoom
 * `interpolate` / a `match` (a zoom expression cannot be wrapped in `+`).
 */
export function bumpSize(size: unknown, by: number): unknown {
  if (typeof size === 'number') return size + by
  if (!Array.isArray(size)) return size
  const [op] = size as unknown[]
  if (op === 'interpolate') {
    // ['interpolate', kind, input, z0, v0, z1, v1, …]
    return size.map((part, i) => (i >= 4 && i % 2 === 0 ? bumpSize(part, by) : part))
  }
  if (op === 'match') {
    // ['match', input, label, out, label, out, …, fallback]
    return size.map((part, i) =>
      i >= 2 && (i % 2 === 1 || i === size.length - 1) ? bumpSize(part, by) : part,
    )
  }
  return size
}

/**
 * The light (public) map's label face: Tajawal (owner's choice, 30 Nov 2026),
 * served as glyph ranges from /public/fonts/glyphs (see the README there).
 */
export const MAP_FONT = ['Tajawal Medium']
export const MAP_FONT_BOLD = ['Tajawal Bold']
export const MAP_GLYPHS_PATH = '/fonts/glyphs/{fontstack}/{range}.pbf'

/**
 * Labels on the light map: Tajawal, and a light halo (owner: «lighten the
 * white shadow behind the map names»).
 */
const LIGHT_HALO = { color: 'rgba(255,255,255,0.7)', width: 0.9 }

export function lightStyle(style: Layer, options: { glyphs?: string } = {}): Layer {
  const source = (style.layers as Layer[] | undefined) ?? []
  const places = source.find((layer) => layer.id === 'osm-places')
  const layers = source
    .filter((layer) => !LIGHT_DROP.has(String(layer.id)))
    .map((layer) => {
      const minzoom = LIGHT_MINZOOM[String(layer.id)]
      if (layer.type === 'hillshade') return { ...layer, paint: { ...LIGHT_HILLSHADE } }
      if (layer.type !== 'symbol') return minzoom !== undefined ? { ...layer, minzoom } : layer
      const layout = { ...(layer.layout as Layer | undefined) }
      if (layout['text-size'] !== undefined) {
        layout['text-size'] = bumpSize(layout['text-size'], LIGHT_LABEL_BUMP)
      }
      const paint = { ...(layer.paint as Layer | undefined) }
      if (paint['text-halo-width'] !== undefined) {
        paint['text-halo-width'] = LIGHT_HALO.width
        paint['text-halo-color'] = LIGHT_HALO.color
      }
      return { ...layer, layout, paint, ...(minzoom !== undefined ? { minzoom } : {}) }
    })
  // Relief on land only: drawn under the sea so the sea floor stays a clean blue.
  const shade = layers.findIndex((layer) => layer.type === 'hillshade')
  const sea = layers.findIndex((layer) => layer.id === 'water')
  if (shade > sea && sea >= 0) layers.splice(sea, 0, ...layers.splice(shade, 1))
  let json = JSON.stringify(layers)
  for (const [from, to] of Object.entries(LIGHT_SWAP)) json = json.split(from).join(to)
  const out = JSON.parse(json) as Layer[]
  // Added after the colour swap: their colours are final.
  // Towns and city areas (Denpasar, Kuta, Sanur…) read as built-up land, a
  // pale grey-white like the Apple / Tiqets map, not as more green
  // (owner, 29 Nov 2026: «where there is no nature, a residential area»).
  const town = out.find((layer) => layer.id === 'landuse-town')
  if (town) {
    town.paint = {
      'fill-color': '#eeefe9',
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 11, 0.85, 12.5, 1],
    }
  }
  // OSM has few town outlines in Bali, so the main built-up areas are drawn
  // in too: Denpasar, Kuta, Sanur read as city, not field.
  const [builtUpId, builtUpSource, builtUpLayer] = builtUp()
  const below = out.findIndex((layer) => layer.type === 'hillshade')
  if (below >= 0) out.splice(below, 0, builtUpLayer)
  // Soft, flowing edges where the pale town meets the green (owner, 12 Dec
  // 2026: «no hard edges»): each pale area gets a wide blurred outline in its
  // own colour, so it fades into the green instead of stopping in a line.
  for (const id of ['landuse-town', 'light-built-up']) {
    const at = out.findIndex((layer) => layer.id === id)
    const area = out[at]
    if (area) out.splice(at + 1, 0, softEdge(area))
  }
  for (const [id, look] of Object.entries(ROAD_LOOK)) {
    const at = out.findIndex((layer) => layer.id === id)
    const road = out[at]
    if (road) out.splice(at, 1, ...appleRoad(road, look))
  }
  out.push(roadShields(), ...lightTownLayers(places))
  const sources = { ...(style.sources as Record<string, unknown>) }
  delete sources.terrain
  delete sources.satellite
  const { terrain: _terrain, sky: _sky, ...rest } = style
  void _terrain
  void _sky
  // Every label in Tajawal: bold stacks stay bold, the rest medium.
  for (const layer of out) {
    const layout = layer.layout as Layer | undefined
    const font = layout?.['text-font']
    if (layout && Array.isArray(font)) {
      layout['text-font'] = font.some((f) => /Bold/.test(String(f))) ? MAP_FONT_BOLD : MAP_FONT
    }
    const paint = layer.paint as Layer | undefined
    if (layer.type === 'symbol' && paint && paint['text-halo-width'] !== undefined) {
      paint['text-halo-width'] = LIGHT_HALO.width
      paint['text-halo-color'] = LIGHT_HALO.color
    }
  }
  return {
    ...rest,
    glyphs: options.glyphs ?? MAP_GLYPHS_PATH,
    sources: { ...sources, [builtUpId]: builtUpSource },
    layers: out,
  }
}
