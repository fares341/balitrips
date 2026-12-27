/**
 * A category's pin look as inline SVG (chips, cards, list rows, the sheet):
 * the same colour and 24×24 line glyph MapLibre draws into the pins.
 */

import type { CSSProperties } from 'react'

import { pinLookFor } from '@/lib/map/pins'

export function PinGlyph({
  categoryKey,
  size = 20,
  className,
}: {
  categoryKey: string | null | undefined
  size?: number
  className?: string
}) {
  const look = pinLookFor(categoryKey)
  return (
    <span
      className={className ? `mx4-glyph ${className}` : 'mx4-glyph'}
      style={{ '--c': look.color, '--s': `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="#fff"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={look.path} />
      </svg>
    </span>
  )
}

/** Canvas pin: coloured teardrop, white ring, white line glyph. */
export function drawPin(
  color: string,
  path: string,
  cssW: number,
  ratio: number,
  /** Fill the glyph instead of stroking it (the resting pin's solid dot). */
  solid = false,
): { width: number; height: number; data: Uint8ClampedArray } | null {
  const cssH = Math.round(cssW * 1.3)
  const W = Math.round(cssW * ratio)
  const H = Math.round(cssH * ratio)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return null
  g.scale(ratio, ratio)
  const r = cssW / 2 - 2
  const cx = cssW / 2
  const cy = r + 2
  const tipY = cssH - 1.5
  g.shadowColor = 'rgba(0,0,0,0.3)'
  g.shadowBlur = 3
  g.shadowOffsetY = 1
  g.beginPath()
  const a = Math.asin(r / (tipY - cy))
  g.arc(cx, cy, r, Math.PI / 2 + a, Math.PI / 2 - a)
  g.lineTo(cx, tipY)
  g.closePath()
  g.fillStyle = color
  g.fill()
  g.shadowColor = 'transparent'
  g.lineWidth = Math.max(1.5, cssW / 16)
  g.strokeStyle = '#ffffff'
  g.stroke()
  if (typeof Path2D !== 'undefined') {
    const k = (r * 1.15) / 24
    g.save()
    g.translate(cx - 12 * k, cy - 12 * k)
    g.scale(k, k)
    g.strokeStyle = '#ffffff'
    g.lineWidth = 2.2
    g.lineCap = 'round'
    g.lineJoin = 'round'
    if (solid) {
      g.fillStyle = '#ffffff'
      g.fill(new Path2D(path))
    } else {
      g.stroke(new Path2D(path))
    }
    g.restore()
  }
  return { width: W, height: H, data: g.getImageData(0, 0, W, H).data }
}

/**
 * Canvas pin, style «C» (owner, 30 Nov 2026 — Apple Maps look): a round
 * badge in the category colour with a white ring, the white line icon in the
 * middle and a small white pointer under it. `cssD` is the badge diameter;
 * the image is a little wider and taller for the shadow and the pointer, so
 * anchor it at the bottom.
 */
export function drawCirclePin(
  color: string,
  path: string,
  cssD: number,
  ratio: number,
): { width: number; height: number; data: Uint8ClampedArray } | null {
  const pad = 3
  const tip = 7
  const cssW = cssD + pad * 2
  const cssH = cssD + pad + tip + 2
  const W = Math.round(cssW * ratio)
  const H = Math.round(cssH * ratio)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return null
  g.scale(ratio, ratio)
  const cx = cssW / 2
  const r = cssD / 2
  const cy = pad + r
  const ring = Math.max(2, cssD / 13)
  // Pointer under the badge (white), then the white ring, then the colour.
  g.shadowColor = 'rgba(0,0,0,0.32)'
  g.shadowBlur = 4
  g.shadowOffsetY = 1.5
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.moveTo(cx - 5, cy + r - 3)
  g.lineTo(cx + 5, cy + r - 3)
  g.lineTo(cx, cy + r + tip)
  g.closePath()
  g.fill()
  g.beginPath()
  g.arc(cx, cy, r, 0, Math.PI * 2)
  g.fill()
  g.shadowColor = 'transparent'
  g.fillStyle = color
  g.beginPath()
  g.arc(cx, cy, r - ring, 0, Math.PI * 2)
  g.fill()
  if (typeof Path2D !== 'undefined') {
    const k = (cssD * 0.52) / 24
    g.save()
    g.translate(cx - 12 * k, cy - 12 * k)
    g.scale(k, k)
    g.strokeStyle = '#ffffff'
    g.lineWidth = 2.2
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.stroke(new Path2D(path))
    g.restore()
  }
  return { width: W, height: H, data: g.getImageData(0, 0, W, H).data }
}

/**
 * Small red heart badge for a saved place (owner, 26 Dec 2026: «favourites
 * on the map»): a white disc with a red heart, drawn over the pin's top
 * corner. `cssD` is the disc diameter.
 */
export function drawHeartBadge(
  cssD: number,
  ratio: number,
): { width: number; height: number; data: Uint8ClampedArray } | null {
  const pad = 2
  const css = cssD + pad * 2
  const W = Math.round(css * ratio)
  const c = document.createElement('canvas')
  c.width = W
  c.height = W
  const g = c.getContext('2d')
  if (!g) return null
  g.scale(ratio, ratio)
  const cx = css / 2
  const r = cssD / 2
  g.shadowColor = 'rgba(0,0,0,0.3)'
  g.shadowBlur = 3
  g.shadowOffsetY = 1
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(cx, cx, r, 0, Math.PI * 2)
  g.fill()
  g.shadowColor = 'transparent'
  // Heart: two lobes and a point, about 60% of the disc.
  const s = cssD * 0.3
  const top = cx - s * 0.55
  g.fillStyle = '#e0475b'
  g.beginPath()
  g.moveTo(cx, cx + s * 0.95)
  g.bezierCurveTo(cx - s * 1.5, cx, cx - s * 0.95, top - s * 0.7, cx, top + s * 0.15)
  g.bezierCurveTo(cx + s * 0.95, top - s * 0.7, cx + s * 1.5, cx, cx, cx + s * 0.95)
  g.closePath()
  g.fill()
  const data = g.getImageData(0, 0, W, W).data
  return { width: W, height: W, data }
}
