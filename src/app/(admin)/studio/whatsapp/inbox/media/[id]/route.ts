import { fetchInboundMedia } from '@/lib/whatsapp/inbox'

import { isUuid } from '../../../../../_lib/form'
import { requireCapability } from '../../../../../_lib/session'

/**
 * A photo, voice note or file a customer sent on WhatsApp, opened from the
 * inbox. Meta's media links need the access token and expire, so the file is
 * fetched from Meta on each open; a provider link (Mazbot) is redirected to.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireCapability('crm.write')
  const { id } = await params
  if (!isUuid(id)) return new Response(null, { status: 404, headers: NO_STORE })
  const media = await fetchInboundMedia(id).catch(() => null)
  if (media === null) return new Response(null, { status: 404, headers: NO_STORE })
  if ('redirect' in media) {
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: media.redirect } })
  }
  // Served inline only for types a browser shows safely; anything else downloads.
  const inline = /^(image\/(jpeg|png|webp|gif)|audio\/|video\/|application\/pdf)/.test(media.mime)
  return new Response(media.bytes, {
    headers: {
      ...NO_STORE,
      'Content-Type': inline ? media.mime : 'application/octet-stream',
      'Content-Disposition': inline ? 'inline' : 'attachment',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
