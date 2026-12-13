/**
 * Sending a file from the inbox (owner, Dec 2026: «أقدر أبعت صور أو فيديوهات
 * أو PDF أو أي حاجة»): photos, videos, voice/audio and any document.
 *
 * WhatsApp decides how a file arrives by its type, with its own size limits:
 *   image  JPEG / PNG                      ≤ 5 MB   (shown as a photo)
 *   video  MP4 / 3GP                       ≤ 16 MB  (played in the chat)
 *   audio  AAC / MP3 / M4A / AMR / OGG     ≤ 16 MB
 *   document anything else (PDF, Word…)    ≤ 100 MB (sent as a file)
 * A photo or video in another format, or over its limit, goes as a document,
 * so it is still delivered.
 */

import type { ResolvedCredentials } from './settings'
import type { SendResult } from './providers'

export type OutgoingMediaKind = 'image' | 'video' | 'audio' | 'document'

export interface OutgoingMedia {
  /** E.164 digits, no '+'. */
  to: string
  bytes: Uint8Array
  filename: string
  mime: string
  caption: string
}

const MB = 1024 * 1024

/** The largest file the inbox accepts (memory and the Studio request limit). */
export const MAX_MEDIA_BYTES = 24 * MB

const IMAGE = new Set(['image/jpeg', 'image/png'])
const VIDEO = new Set(['video/mp4', 'video/3gpp'])
const AUDIO = new Set([
  'audio/aac',
  'audio/mp4',
  'audio/mpeg',
  'audio/amr',
  'audio/ogg',
  'audio/x-m4a',
  'audio/m4a',
])

/** A browser-reported type, completed from the file name when it is empty. */
export function mediaMime(type: string, filename: string): string {
  const given = type.trim().toLowerCase().split(';')[0] ?? ''
  if (given !== '' && given !== 'application/octet-stream') return given
  const ext = filename.toLowerCase().split('.').pop() ?? ''
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    '3gp': 'video/3gpp',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    amr: 'audio/amr',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain',
    zip: 'application/zip',
  }
  return byExt[ext] ?? 'application/octet-stream'
}

/** How WhatsApp should deliver this file. Pure. */
export function mediaKind(mime: string, size: number): OutgoingMediaKind {
  if (IMAGE.has(mime) && size <= 5 * MB) return 'image'
  if (VIDEO.has(mime) && size <= 16 * MB) return 'video'
  if (AUDIO.has(mime) && size <= 16 * MB) return 'audio'
  return 'document'
}

/** A safe file name for storage keys and the customer's view. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file'
  const clean = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-120)
  return clean === '' || clean === '.' || clean === '..' ? 'file' : clean
}

type Fetch = typeof fetch

const GRAPH = 'https://graph.facebook.com/v20.0'

function blob(media: OutgoingMedia): Blob {
  return new Blob([new Uint8Array(media.bytes)], { type: media.mime })
}

function failure(status: number, error: string): SendResult {
  return { ok: false, retryable: status === 429 || status >= 500, error: error.slice(0, 300) }
}

/** Meta Cloud API: upload the file, then send it by its media id. */
async function sendMeta(
  creds: ResolvedCredentials,
  media: OutgoingMedia,
  kind: OutgoingMediaKind,
  fetchImpl: Fetch,
): Promise<SendResult> {
  const token = process.env.WHATSAPP_TOKEN?.trim() || creds.apiKey || ''
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || creds.senderNumber || ''
  if (!token || !phoneNumberId) {
    return { ok: false, retryable: false, error: 'Meta token / phone number id not set' }
  }
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', media.mime)
  form.append('file', blob(media), media.filename)
  const uploaded = await fetchImpl(`${GRAPH}/${encodeURIComponent(phoneNumberId)}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  })
  const up = (await uploaded.json().catch(() => ({}))) as {
    id?: string
    error?: { message?: string }
  }
  if (!uploaded.ok || typeof up.id !== 'string') {
    return failure(uploaded.status, `Meta media upload: ${up.error?.message ?? uploaded.status}`)
  }
  const caption = media.caption.trim().slice(0, 1024)
  const payload: Record<string, unknown> = { id: up.id }
  if (caption && kind !== 'audio') payload.caption = caption
  if (kind === 'document') payload.filename = media.filename
  const response = await fetchImpl(`${GRAPH}/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: media.to,
      type: kind,
      [kind]: payload,
    }),
  })
  const body = (await response.json().catch(() => ({}))) as {
    messages?: { id?: string }[]
    error?: { message?: string }
  }
  if (!response.ok)
    return failure(response.status, body.error?.message ?? `Meta HTTP ${response.status}`)
  return { ok: true, messageId: body.messages?.[0]?.id ?? null }
}

/**
 * Mazbot (api.mazbot.net, «Send Session Message»): `POST /send-message` as
 * multipart with `mobile`, `message` (the caption, max 1024) and either
 * `image` (JPEG/PNG, max 5 MB) or `document` (max 10 MB; the customer sees
 * the file's own name). Mazbot has no video or audio field for a session
 * message, so those go as a document too. Outside the 24-hour window it
 * answers 422 `outside_24h_window` before anything is sent.
 */
export const MAZBOT_DOCUMENT_MAX = 10 * MB

async function sendMazbot(
  creds: ResolvedCredentials,
  media: OutgoingMedia,
  kind: OutgoingMediaKind,
  fetchImpl: Fetch,
  token: string | null,
): Promise<{ kind: OutgoingMediaKind; result: SendResult }> {
  const field = kind === 'image' ? 'image' : 'document'
  const sentAs: OutgoingMediaKind = field === 'image' ? 'image' : 'document'
  if (field === 'document' && media.bytes.byteLength > MAZBOT_DOCUMENT_MAX) {
    return {
      kind: sentAs,
      result: { ok: false, retryable: false, error: 'File is larger than 10 MB (Mazbot limit)' },
    }
  }
  const form = new FormData()
  form.append('mobile', media.to)
  const caption = media.caption.trim().slice(0, 1024)
  if (caption) form.append('message', caption)
  form.append(field, blob(media), media.filename)
  const headers: Record<string, string> = { apikey: creds.apiKey ?? '', Accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  let response: Response
  try {
    response = await fetchImpl(`${creds.apiUrl}/send-message`, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    return {
      kind: sentAs,
      result: { ok: false, retryable: true, error: `Mazbot unreachable: ${String(error)}` },
    }
  }
  const body: unknown = await response.json().catch(() => null)
  const b = (body ?? {}) as Record<string, unknown>
  const data = (b.data ?? {}) as Record<string, unknown>
  if (!response.ok || b.success === false) {
    const code = typeof data.error_code === 'string' ? data.error_code : ''
    const message = typeof b.message === 'string' ? b.message : `Mazbot HTTP ${response.status}`
    return {
      kind: sentAs,
      result: failure(response.status, code ? `${code}: ${message}` : message),
    }
  }
  const id = b.message_id ?? data.message_id ?? null
  return { kind: sentAs, result: { ok: true, messageId: id === null ? null : String(id) } }
}

/** Mazbot staff login (JWT), as the text sender does. */
export async function mazbotToken(
  creds: ResolvedCredentials,
  fetchImpl: Fetch,
): Promise<string | null> {
  if (!creds.loginEmail || !creds.password) return null
  const response = await fetchImpl(`${creds.apiUrl}/login`, {
    method: 'POST',
    headers: {
      apikey: creds.apiKey ?? '',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: creds.loginEmail, password: creds.password }),
  })
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
  const data = (body?.data ?? {}) as Record<string, unknown>
  const token = body?.token ?? body?.access_token ?? data.token ?? data.access_token ?? null
  return typeof token === 'string' && token !== '' ? token : null
}

export async function sendMedia(
  creds: ResolvedCredentials,
  media: OutgoingMedia,
  fetchImpl: Fetch = fetch,
): Promise<{ kind: OutgoingMediaKind; result: SendResult }> {
  const kind = mediaKind(media.mime, media.bytes.byteLength)
  if (media.bytes.byteLength > MAX_MEDIA_BYTES) {
    return { kind, result: { ok: false, retryable: false, error: 'File is too large' } }
  }
  if (creds.provider === 'meta') {
    return { kind, result: await sendMeta(creds, media, kind, fetchImpl) }
  }
  if (!creds.apiKey) {
    return { kind, result: { ok: false, retryable: false, error: 'Mazbot API key is not set' } }
  }
  let token: string | null = null
  try {
    token = await mazbotToken(creds, fetchImpl)
  } catch (error) {
    return { kind, result: { ok: false, retryable: true, error: String(error) } }
  }
  return sendMazbot(creds, media, kind, fetchImpl, token)
}
