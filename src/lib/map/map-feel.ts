/**
 * Map «feel» settings for the public map (pins, clusters, motion), in one
 * place so the unit tests pin them down.
 */

/**
 * Tiqets (owner: «exactly Tiqets», 29 Nov 2026). Measured on the owner's
 * Tiqets video (390pt-wide iPhone): resting pins 20–21 × 26–27px at the
 * island view, the selected one 31 × 39px. Ours: 28 / 39px images, drawn at
 * 0.75× on the island (21 × 27 / 29 × 38) and 1× from zoom 12.
 */
export const PIN_W = 28
/**
 * Owner, 30 Nov 2026 (map notes, 8): the chosen place stands out clearly —
 * a larger navy teardrop, one colour no category uses, drawn at full size at
 * every zoom (about 2× a resting pin on the island view).
 */
export const PIN_W_ON = 40
export const PIN_ON_COLOR = '#13233f'
export const PIN_SIZE_BY_ZOOM: unknown[] = ['interpolate', ['linear'], ['zoom'], 9, 0.75, 12, 1]
/**
 * Owner, Nov 2026 (iPhone video): at island zoom dozens of pins sat on top of
 * each other in the south. Pins closer than about a pin's width (20px) merge into
 * a numbered bubble (3+ of them); from zoom 12 every pin stands alone. Tap a
 * bubble to open it up.
 */
export const CLUSTER_RADIUS = 20
export const CLUSTER_MAX_ZOOM = 12
export const CLUSTER_MIN_POINTS = 3
/** Filter change → ease to the new pins (only when none is on screen). */
export const FIT_MS = 500
/** Labels/pins fade quickly (MapLibre's default 300ms smears during pinch). */
export const SYMBOL_FADE_MS = 120
