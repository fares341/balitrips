/**
 * Everything the WhatsApp inbox needs from a provider webhook body (owner,
 * Dec 2026: «الواتساب يبقى لايف في الاستوديو»):
 *
 *  - messages the customer sent (text, button replies, and media: image,
 *    video, voice, document, sticker, location), with the profile name;
 *  - delivery updates for messages we sent (sent / delivered / read /
 *    failed), so the inbox can show ticks.
 *
 * Three shapes are understood:
 *  - Meta Cloud API (`entry[].changes[].value`);
 *  - Mazbot outbound webhook events (api.mazbot.net, «Outbound webhooks»):
 *    `{ id, type, created_at, data: { contact: { phone, name }, message: {…} } }`
 *    with type `message.received`, `interactive.selected` and the opt-in
 *    `message.delivered` / `message.read` / `message.failed` (whose
 *    `data.message.id` is the `message_id` /send-message returned);
 *  - a flat object as other providers post it
 *    (`{ from|mobile|phone|wa_id, message|text|body, type, media_url, id }`).
 * Anything else → nothing.
 *
 * Pure: shared by the webhook route and the tests.
 */

export type InboundKind =
  'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'location' | 'button' | 'other'

export interface InboundMessage {
  /** Sender, E.164 digits without '+'. */
  from: string
  /** Provider message id (dedupe), when given. */
  id: string | null
  kind: InboundKind
  /** The text, the button title, or a media caption / file name. */
  text: string | null
  contactName: string | null
  mediaId: string | null
  mediaUrl: string | null
  mediaMime: string | null
  /** When WhatsApp received it, when the provider says so. */
  at: Date | null
}

export type DeliveryStatus = 'sent' | 'delivered' | 'read' | 'failed'

export interface DeliveryUpdate {
  id: string
  status: DeliveryStatus
  error: string | null
}

export interface ParsedWebhook {
  messages: InboundMessage[]
  statuses: DeliveryUpdate[]
}

const KINDS: readonly InboundKind[] = [
  'text',
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'location',
  'button',
]

function digits(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/\D/g, '')
    : ''
}

function str(value: unknown, max: number): string | null {
  if (typeof value === 'number') return String(value).slice(0, max)
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed.slice(0, max)
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function when(value: unknown): Date | null {
  if (value === undefined || value === null || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  if (Number.isFinite(n) && n > 0) {
    // Seconds (Meta) or milliseconds.
    const date = new Date(n < 1e12 ? n * 1000 : n)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? null : date
}

function kindOf(value: unknown): InboundKind {
  const raw = typeof value === 'string' ? value.toLowerCase() : ''
  if (raw === 'voice' || raw === 'ptt') return 'audio'
  if (raw === 'file') return 'document'
  if (raw === 'interactive' || raw === 'button_reply' || raw === 'list_reply') return 'button'
  if (raw === '' || raw === 'chat') return 'text'
  return (KINDS as readonly string[]).includes(raw) ? (raw as InboundKind) : 'other'
}

function validNumber(value: string): boolean {
  return value.length >= 8 && value.length <= 15
}

/* ---------------- Meta Cloud API ---------------- */

interface MetaMedia {
  id?: unknown
  mime_type?: unknown
  caption?: unknown
  filename?: unknown
  link?: unknown
}

function metaMessage(raw: unknown, names: Map<string, string>): InboundMessage | null {
  const m = obj(raw)
  if (!m) return null
  const from = digits(m.from)
  if (!validNumber(from)) return null
  const kind = kindOf(m.type)
  let text: string | null = null
  let media: MetaMedia | null = null

  if (kind === 'text') text = str(obj(m.text)?.body, 4096)
  else if (kind === 'button') {
    const button = obj(m.button)
    const interactive = obj(m.interactive)
    text =
      str(button?.text, 500) ??
      str(obj(interactive?.button_reply)?.title, 500) ??
      str(obj(interactive?.list_reply)?.title, 500)
  } else if (kind === 'location') {
    const loc = obj(m.location)
    const lat = loc?.latitude
    const lng = loc?.longitude
    const label = str(loc?.name, 200) ?? str(loc?.address, 300)
    text =
      typeof lat === 'number' && typeof lng === 'number'
        ? `${label ? `${label} · ` : ''}https://maps.google.com/?q=${lat},${lng}`
        : label
  } else if (kind !== 'other') {
    media = (obj(m[kind]) ?? obj(m[String(m.type)]) ?? {}) as MetaMedia
    text = str(media.caption, 4096) ?? str(media.filename, 300)
  } else {
    // reaction, contacts, order…: keep a readable trace.
    const reaction = obj(m.reaction)
    text = reaction ? str(reaction.emoji, 20) : str(m.type, 40)
  }

  return {
    from,
    id: str(m.id, 120),
    kind,
    text,
    contactName: names.get(from) ?? null,
    mediaId: media ? str(media.id, 200) : null,
    mediaUrl: media ? str(media.link, 2000) : null,
    mediaMime: media ? str(media.mime_type, 100) : null,
    at: when(m.timestamp),
  }
}

function metaStatus(raw: unknown): DeliveryUpdate | null {
  const s = obj(raw)
  const id = str(s?.id, 120)
  const status = s?.status
  if (
    !id ||
    (status !== 'sent' && status !== 'delivered' && status !== 'read' && status !== 'failed')
  ) {
    return null
  }
  const errors = Array.isArray(s?.errors) ? (s.errors as unknown[]) : []
  const first = obj(errors[0])
  const error =
    status === 'failed'
      ? (str(obj(first?.error_data)?.details, 300) ??
        str(first?.title, 300) ??
        str(first?.message, 300))
      : null
  return { id, status, error }
}

/* ---------------- Flat (Mazbot and similar) ---------------- */

function flatMessage(source: Record<string, unknown>): InboundMessage | null {
  // Our own outgoing echo, when a provider posts those too.
  const direction = String(source.direction ?? source.type_of ?? '').toLowerCase()
  if (
    source.from_me === true ||
    source.fromMe === true ||
    direction === 'out' ||
    direction === 'outgoing'
  ) {
    return null
  }
  const contact = obj(source.contact) ?? obj(source.sender)
  const from = digits(
    source.from ??
      source.mobile ??
      source.phone ??
      source.wa_id ??
      source.waId ??
      contact?.phone ??
      contact?.mobile ??
      contact?.wa_id ??
      (typeof source.sender === 'string' || typeof source.sender === 'number'
        ? source.sender
        : undefined),
  )
  if (!validNumber(from)) return null

  const rawText = source.text ?? source.body ?? source.message ?? source.caption
  const textValue = typeof rawText === 'object' && rawText !== null ? obj(rawText)?.body : rawText
  const mediaUrl = str(
    source.media_url ?? source.mediaUrl ?? source.file_url ?? source.fileUrl ?? source.url,
    2000,
  )
  const declared = source.message_type ?? source.messageType ?? source.type
  let kind = kindOf(declared)
  if (kind === 'text' && mediaUrl) {
    const mime = String(source.mime_type ?? source.mimetype ?? '')
    kind = mime.startsWith('image/')
      ? 'image'
      : mime.startsWith('video/')
        ? 'video'
        : mime.startsWith('audio/')
          ? 'audio'
          : 'document'
  }
  const text = str(textValue, 4096) ?? str(source.filename ?? source.file_name, 300)
  if (text === null && mediaUrl === null) return null

  return {
    from,
    id: str(source.id ?? source.message_id ?? source.messageId ?? source.wamid, 120),
    kind,
    text,
    contactName:
      str(source.name ?? source.contact_name ?? source.profile_name ?? source.pushName, 120) ??
      str(contact?.name, 120),
    mediaId: null,
    mediaUrl: mediaUrl !== null && /^https?:\/\//i.test(mediaUrl) ? mediaUrl : null,
    mediaMime: str(source.mime_type ?? source.mimetype, 100),
    at: when(source.timestamp ?? source.created_at ?? source.time),
  }
}

/* ---------------- Mazbot events ---------------- */

const MAZBOT_STATUS: Record<string, DeliveryStatus> = {
  'message.delivered': 'delivered',
  'message.read': 'read',
  'message.failed': 'failed',
}

/** The first http(s) link among a message's possible media fields. */
function mediaLink(message: Record<string, unknown>): string | null {
  for (const key of [
    'media_url',
    'mediaUrl',
    'file_url',
    'fileUrl',
    'url',
    'link',
    'file',
    'media',
    'attachment',
    'header_image',
    'header_document',
    'header_video',
    'header_audio',
  ]) {
    const raw = message[key]
    const value = typeof raw === 'object' && raw !== null ? (obj(raw)?.url ?? obj(raw)?.link) : raw
    if (typeof value === 'string' && /^https?:\/\//i.test(value.trim()))
      return value.trim().slice(0, 2000)
  }
  return null
}

function mazbotEvent(body: Record<string, unknown>, out: ParsedWebhook): void {
  const type = String(body.type)
  const data = obj(body.data)
  if (!data) return
  const message = obj(data.message) ?? {}
  const contact = obj(data.contact) ?? {}

  const status = MAZBOT_STATUS[type]
  if (status) {
    const id = str(message.id, 120)
    if (!id) return
    const code = message.error_code
    const text = str(message.error_message, 280)
    out.statuses.push({
      id,
      status,
      error:
        status === 'failed'
          ? [code !== undefined && code !== null ? `#${String(code)}` : null, text]
              .filter(Boolean)
              .join(' ') || 'failed'
          : null,
    })
    return
  }

  if (type !== 'message.received' && type !== 'interactive.selected') return
  const from = digits(contact.phone ?? contact.mobile ?? contact.wa_id)
  if (!validNumber(from)) return

  let kind: InboundKind
  let text: string | null
  const link = mediaLink(message)
  if (type === 'interactive.selected') {
    kind = 'button'
    text = str(obj(data.selection)?.text, 500) ?? str(message.value, 500)
  } else {
    kind = kindOf(message.message_type ?? message.meta_type ?? message.type)
    const value = str(message.value ?? message.message ?? message.text ?? message.body, 4096)
    // A media message may carry its link in `value`.
    text =
      link === null && value !== null && /^https?:\/\//i.test(value) && kind !== 'text'
        ? null
        : value
    text = text ?? str(message.caption ?? message.file_name ?? message.filename, 1024)
    if (kind === 'location' && text === null) {
      const lat = message.latitude
      const lng = message.longitude
      if (typeof lat === 'number' && typeof lng === 'number') {
        text = `https://maps.google.com/?q=${lat},${lng}`
      }
    }
  }
  const valueLink =
    link ??
    (typeof message.value === 'string' && /^https?:\/\//i.test(message.value) && kind !== 'text'
      ? message.value.slice(0, 2000)
      : null)
  // An empty text is noise; a photo or voice note without a link still shows.
  if (kind === 'text' && text === null) return
  out.messages.push({
    from,
    // Mazbot's message id; the event id as a fallback (redeliveries reuse it).
    id: str(message.id, 120) ?? str(message.wamid, 120) ?? str(body.id, 120),
    kind,
    text,
    contactName: str(contact.name, 120),
    mediaId: null,
    mediaUrl: valueLink,
    mediaMime: str(message.mime_type ?? message.mimetype, 100),
    at: when(message.created_at ?? body.created_at),
  })
}

/* ---------------- Entry point ---------------- */

export function parseWebhook(payload: unknown): ParsedWebhook {
  const out: ParsedWebhook = { messages: [], statuses: [] }
  const body = obj(payload)
  if (!body) return out

  if (Array.isArray(body.entry)) {
    for (const entry of body.entry as unknown[]) {
      const changes = obj(entry)?.changes
      for (const change of Array.isArray(changes) ? (changes as unknown[]) : []) {
        const value = obj(obj(change)?.value)
        if (!value) continue
        const names = new Map<string, string>()
        for (const c of Array.isArray(value.contacts) ? (value.contacts as unknown[]) : []) {
          const contact = obj(c)
          const id = digits(contact?.wa_id)
          const name = str(obj(contact?.profile)?.name, 120)
          if (id && name) names.set(id, name)
        }
        for (const m of Array.isArray(value.messages) ? (value.messages as unknown[]) : []) {
          const parsed = metaMessage(m, names)
          if (parsed) out.messages.push(parsed)
        }
        for (const s of Array.isArray(value.statuses) ? (value.statuses as unknown[]) : []) {
          const parsed = metaStatus(s)
          if (parsed) out.statuses.push(parsed)
        }
      }
    }
    return out
  }

  if (typeof body.type === 'string' && /^[a-z_]+\.[a-z_.]+$/.test(body.type) && obj(body.data)) {
    mazbotEvent(body, out)
    return out
  }

  // Flat: the body itself, a `data` / `message` wrapper, or a list of them.
  const candidates: unknown[] = Array.isArray(body.data)
    ? (body.data as unknown[])
    : Array.isArray(body.messages)
      ? (body.messages as unknown[])
      : [body, body.data, body.message]
  for (const candidate of candidates) {
    const source = obj(candidate)
    if (!source) continue
    const parsed = flatMessage(source)
    if (parsed) {
      out.messages.push(parsed)
      if (!Array.isArray(body.data) && !Array.isArray(body.messages)) break
    }
  }
  return out
}

/* ---------------- The 24-hour window ---------------- */

export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * WhatsApp lets a business send free text only within 24 hours of the
 * customer's last message; after that, an approved template is required.
 * Returns the milliseconds left (0 = closed).
 */
export function windowRemaining(lastInboundAt: Date | null, now: Date = new Date()): number {
  if (!lastInboundAt) return 0
  return Math.max(0, lastInboundAt.getTime() + SESSION_WINDOW_MS - now.getTime())
}

/** Higher = further along; an update never moves a message backwards. */
export const STATUS_RANK: Record<string, number> = {
  queued: 0,
  sent: 1,
  failed: 2,
  delivered: 3,
  read: 4,
}
