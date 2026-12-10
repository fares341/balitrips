/**
 * Home hero media — the ONLY place the hero videos and their posters are named.
 *
 * Footage: the owner's own drone filming (Nusa Penida, 16 Nov 2026; waterfall,
 * classic car and Bedugul from his Drive, 9 Dec 2026) — no third-party licence
 * needed. To swap a clip, drop the new files into
 * public/brand/hero/ and change the paths below — nothing else references
 * them (Studio → «محتوى الموقع» → videos can also replace one at runtime).
 *
 * Each clip: ~8 s, 720×1280 (portrait), 30 fps, silent, ~1 MB (Dec 2026:
 * the 1080×1920 / 3.6 MB clips stalled on phones and, three at a time, on
 * desktops), loops on itself (short crossfade at the seam); MP4 (H.264,
 * faststart, ≤1 Mbit/s) first, WebM (VP9) as a fallback; the 720×1280 WebP is
 * the first frame, used as the poster (shown first, and the only thing shown
 * with reduced motion).
 * `label`/`short` are message keys (the place changes with each clip).
 *
 * Desktop (≥ 1000px, owner 9 Dec 2026: «الجودة مضروبة» on the laptop): one
 * full-width clip at a time, cut as 1920×1080 H.264 (CRF 21, ≤ 5 Mbit/s, ~5 MB)
 * straight from the owner's 4K drone originals (Drive «نوسا بينيدا»), with a
 * 1600×900 WebP first frame as its poster. Phones keep the portrait files.
 */

export type HeroClip = {
  /** Stable key. */
  id: string
  webm: string
  mp4: string
  poster: string
  /** Message key: the long label in the place pill, e.g. "Kelingking · Nusa Penida". */
  label: string
  /** Message key: the short name on the progress tab and the desktop caption. */
  short: string
  /** Desktop: 16:9 1080p cut of the same place. */
  mp4Wide: string
  /** Desktop poster: first frame of `mp4Wide`. */
  posterWide: string
}

export const HERO_CLIPS: readonly HeroClip[] = [
  {
    id: 'kelingking',
    webm: '/brand/hero/hero-kelingking.webm',
    mp4: '/brand/hero/hero-kelingking.mp4',
    poster: '/brand/hero/hero-kelingking.webp',
    mp4Wide: '/brand/hero/hero-kelingking-wide.mp4',
    posterWide: '/brand/hero/hero-kelingking-wide.webp',
    label: 'hv4_pl_kelingking',
    short: 'hv4_pl_kelingking_s',
  },
  {
    // The owner asked (8 Dec 2026) for Bali beyond Nusa Penida; his own 4K
    // drone files arrived 9 Dec (waterfall, classic car, Bedugul).
    id: 'falls',
    webm: '/brand/hero/hero-falls.webm',
    mp4: '/brand/hero/hero-falls.mp4',
    poster: '/brand/hero/hero-falls.webp',
    mp4Wide: '/brand/hero/hero-falls-wide.mp4',
    posterWide: '/brand/hero/hero-falls-wide.webp',
    label: 'hv4_pl_falls',
    short: 'hv4_pl_falls_s',
  },
  {
    id: 'boat',
    webm: '/brand/hero/hero-boat.webm',
    mp4: '/brand/hero/hero-boat.mp4',
    poster: '/brand/hero/hero-boat.webp',
    mp4Wide: '/brand/hero/hero-boat-wide.mp4',
    posterWide: '/brand/hero/hero-boat-wide.webp',
    label: 'hv4_pl_boat',
    short: 'hv4_pl_boat_s',
  },
  {
    // The owner's own footage (Drive, 9 Dec 2026): from above, after the
    // first seconds, so no passenger is recognisable.
    id: 'classic',
    webm: '/brand/hero/hero-classic.webm',
    mp4: '/brand/hero/hero-classic.mp4',
    poster: '/brand/hero/hero-classic.webp',
    mp4Wide: '/brand/hero/hero-classic-wide.mp4',
    posterWide: '/brand/hero/hero-classic-wide.webp',
    label: 'hv4_pl_classic',
    short: 'hv4_pl_classic_s',
  },
  {
    id: 'highlands',
    webm: '/brand/hero/hero-highlands.webm',
    mp4: '/brand/hero/hero-highlands.mp4',
    poster: '/brand/hero/hero-highlands.webp',
    mp4Wide: '/brand/hero/hero-highlands-wide.mp4',
    posterWide: '/brand/hero/hero-highlands-wide.webp',
    label: 'hv4_pl_highlands',
    short: 'hv4_pl_highlands_s',
  },
]

/** Milliseconds each clip stays active before the next one (package: 7 s). */
export const HERO_STEP_MS = 7000

/**
 * Phones (owner, 10 Dec 2026: «ممكن تحطه في الموبايل»): the owner's own
 * edited montage (Drive, 32 s, 4K portrait), cut into its six scenes at the
 * edges of his own cross-fades. Each scene stays exactly its length (`ms`,
 * a little under the clip so the 1.1 s fade ends on its last frame) and does
 * not loop, so the hero plays his edit in his order and pace. 1080×1920
 * H.264, CRF 25, ≤ 1.7 Mbit/s (~1–1.5 MB each). Desktop keeps HERO_CLIPS
 * until his 16:9 version arrives (a portrait clip stretched wide looks
 * zoomed in — his words: «كأن الكاميرا داخلة جوه الفيديو»).
 */
export type HeroPhoneClip = Omit<HeroClip, 'mp4Wide' | 'posterWide'> & {
  /** How long the scene stays on, in milliseconds. */
  ms: number
}

function scene(id: string, label: string, seconds: number): HeroPhoneClip {
  return {
    id: `m-${id}`,
    webm: `/brand/hero/hero-m-${id}.webm`,
    mp4: `/brand/hero/hero-m-${id}.mp4`,
    poster: `/brand/hero/hero-m-${id}.webp`,
    label: `hv4_pl_${label}`,
    short: `hv4_pl_${label}_s`,
    ms: Math.round(seconds * 1000) - 400,
  }
}

export const HERO_PHONE_CLIPS: readonly HeroPhoneClip[] = [
  scene('coast', 'beaches', 4.0),
  scene('cliffs', 'cliffs', 3.8),
  scene('kelingking', 'kelingking', 6.6),
  scene('boat', 'boat', 3.8),
  scene('horse', 'horse', 5.6),
  scene('falls', 'falls', 5.7),
]
