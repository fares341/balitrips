import type { OutgoingImage } from './providers'

/* ---------------- Header pictures (rich templates) ---------------- */

const HEADER_IMAGE_MAX_BYTES = 2 * 1024 * 1024

/**
 * A header picture under /public (the shipped `/whatsapp/*.jpg`, or one the
 * team picked in Studio). Mazbot takes the file itself (max 2 MB, jpeg/png);
 * the Cloud API takes its public URL.
 */
export async function loadHeaderImage(path: string): Promise<OutgoingImage | null> {
  const clean = path.trim()
  if (!/^\/[A-Za-z0-9._\-/]+\.(jpe?g|png)$/i.test(clean) || clean.includes('..')) return null
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  try {
    const bytes = new Uint8Array(await readFile(join(process.cwd(), 'public', clean)))
    if (bytes.byteLength === 0 || bytes.byteLength > HEADER_IMAGE_MAX_BYTES) return null
    const png = /\.png$/i.test(clean)
    return {
      bytes,
      filename: clean.split('/').pop() ?? (png ? 'image.png' : 'image.jpg'),
      type: png ? 'image/png' : 'image/jpeg',
      url: `${(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')}${clean}`,
    }
  } catch {
    return null
  }
}
