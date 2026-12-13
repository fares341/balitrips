import 'server-only'

import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'

import { db } from '@/db'
import { users, whatsappChats } from '@/db/schema'
import { isLocale, type Locale } from '@/i18n/config'

import { randomUUID } from 'node:crypto'

import { isPrivateStorageAvailable, readPrivateObject, uploadPrivate } from '@/lib/storage'

import { sendWithSettings } from './dispatch'
import { STATUS_RANK, windowRemaining, type DeliveryUpdate, type InboundMessage } from './inbound'
import { MAX_MEDIA_BYTES, mazbotToken, mediaMime, safeFilename, sendMedia } from './media-send'
import { readWhatsappSettings, resolveCredentials } from './settings'
import { parseTemplates, type InboxTemplate } from './templates'

/*
 * The WhatsApp inbox (Studio → WhatsApp → المحادثات): incoming messages from
 * the webhook, the team's replies, and the automatic messages, as one live
 * conversation per number.
 */

async function rows<T>(query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await db.execute(query)
  return result as unknown as T[]
}

/* ---------------- From the webhook ---------------- */

/** Stores incoming messages; a redelivered one (same provider id) is skipped. Returns how many were new. */
export async function storeInbound(messages: readonly InboundMessage[]): Promise<number> {
  let stored = 0
  for (const message of messages) {
    const inserted = await db
      .insert(whatsappChats)
      .values({
        phone: message.from,
        direction: 'in',
        kind: message.kind,
        body: message.text,
        contactName: message.contactName,
        mediaId: message.mediaId,
        mediaUrl: message.mediaUrl,
        mediaMime: message.mediaMime,
        status: 'received',
        providerMessageId: message.id,
        // A provider timestamp in the future (clock skew) is not trusted.
        createdAt:
          message.at && message.at.getTime() <= Date.now() + 60_000 ? message.at : new Date(),
      })
      .onConflictDoNothing({ target: whatsappChats.providerMessageId })
      .returning({ id: whatsappChats.id })
    stored += inserted.length
  }
  return stored
}

/** Delivery ticks for messages typed in the inbox (never moves backwards). */
export async function applyDeliveryUpdates(updates: readonly DeliveryUpdate[]): Promise<number> {
  let changed = 0
  for (const update of updates) {
    const rank = STATUS_RANK[update.status] ?? 0
    const lower = Object.entries(STATUS_RANK)
      .filter(([, value]) => value < rank)
      .map(([key]) => key)
    if (lower.length === 0) continue
    const result = await db
      .update(whatsappChats)
      .set({
        status: update.status,
        ...(update.status === 'failed' ? { error: update.error ?? 'failed' } : {}),
      })
      .where(
        and(
          eq(whatsappChats.providerMessageId, update.id),
          eq(whatsappChats.direction, 'out'),
          inArray(whatsappChats.status, lower),
        ),
      )
      .returning({ id: whatsappChats.id })
    changed += result.length
  }
  return changed
}

/* ---------------- The conversation list ---------------- */

export interface ConversationRow {
  phone: string
  name: string | null
  userId: string | null
  lastAt: Date
  lastBody: string | null
  lastDirection: 'in' | 'out'
  lastKind: string
  unread: number
  lastInboundAt: Date | null
}

interface RawConversation {
  phone: string
  last_at: string | Date
  last_body: string | null
  last_direction: string
  last_kind: string
  unread: string | number
  last_in: string | Date | null
  wa_name: string | null
  user_name: string | null
  user_id: string | null
}

const date = (value: string | Date | null): Date | null =>
  value === null ? null : value instanceof Date ? value : new Date(value)

/**
 * Newest conversation first. `search` matches the number or a name;
 * `unreadOnly` keeps conversations with unread incoming messages;
 * `withAutomations` also lists numbers that only received automatic messages.
 */
export async function listConversations(options: {
  search?: string | null
  unreadOnly?: boolean
  withAutomations?: boolean
  limit?: number
}): Promise<ConversationRow[]> {
  const limit = Math.min(500, Math.max(1, options.limit ?? 150))
  const term = (options.search ?? '').trim().slice(0, 60)
  const digitsTerm = term.replace(/\D/g, '')
  const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
  const autos = options.withAutomations !== false

  const list = await rows<RawConversation>(sql`
    with ev as (
      select phone, created_at, body, direction, kind from whatsapp_chats
      ${
        autos
          ? sql`union all
      select to_phone as phone, coalesce(sent_at, created_at) as created_at, body,
             'out' as direction, 'auto' as kind
        from whatsapp_messages
       where to_phone is not null and status in ('sent', 'failed', 'queued')`
          : sql``
      }
    ),
    latest as (
      select distinct on (phone) phone, created_at, body, direction, kind
        from ev order by phone, created_at desc
    ),
    enriched as (
      select l.phone, l.created_at as last_at, l.body as last_body,
             l.direction as last_direction, l.kind as last_kind,
             (select count(*) from whatsapp_chats c
               where c.phone = l.phone and c.direction = 'in' and c.read_at is null) as unread,
             (select max(c.created_at) from whatsapp_chats c
               where c.phone = l.phone and c.direction = 'in') as last_in,
             (select c.contact_name from whatsapp_chats c
               where c.phone = l.phone and c.contact_name is not null
               order by c.created_at desc limit 1) as wa_name,
             u.name as user_name, u.id as user_id
        from latest l
        left join users u on u.phone_normalized = '+' || l.phone
    )
    select * from enriched
     where true
     ${options.unreadOnly ? sql`and unread > 0` : sql``}
     ${
       term === ''
         ? sql``
         : sql`and (${digitsTerm.length >= 3 ? sql`phone like ${`%${digitsTerm}%`} or` : sql``}
               coalesce(user_name, '') ilike ${like} or coalesce(wa_name, '') ilike ${like})`
     }
     order by last_at desc
     limit ${limit}
  `)

  return list.map((row) => ({
    phone: row.phone,
    name: row.user_name ?? row.wa_name,
    userId: row.user_id,
    lastAt: date(row.last_at) ?? new Date(0),
    lastBody: row.last_body,
    lastDirection: row.last_direction === 'in' ? 'in' : 'out',
    lastKind: row.last_kind,
    unread: Number(row.unread) || 0,
    lastInboundAt: date(row.last_in),
  }))
}

/** Unread incoming messages across all conversations (the sidebar badge). */
export async function unreadInboxCount(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(whatsappChats)
    .where(and(eq(whatsappChats.direction, 'in'), isNull(whatsappChats.readAt)))
  return row?.n ?? 0
}

/* ---------------- One conversation ---------------- */

export interface ThreadMessage {
  id: string
  direction: 'in' | 'out'
  /** inbox | auto (automation) */
  source: 'inbox' | 'auto'
  kind: string
  body: string | null
  status: string
  error: string | null
  mediaId: string | null
  mediaUrl: string | null
  mediaMime: string | null
  /** A file the team sent (kept in private storage) — opened through the media route. */
  hasStoredFile: boolean
  mediaName: string | null
  template: string | null
  automation: string | null
  sentBy: string | null
  at: Date
}

export interface Thread {
  phone: string
  name: string | null
  userId: string | null
  locale: Locale
  optedOut: boolean
  lastInboundAt: Date | null
  windowMs: number
  messages: ThreadMessage[]
}

interface RawThreadRow {
  id: string
  direction: string
  source: string
  kind: string
  body: string | null
  status: string
  error: string | null
  media_id: string | null
  media_url: string | null
  media_mime: string | null
  media_key: string | null
  media_name: string | null
  template: string | null
  automation: string | null
  sent_by: string | null
  at: string | Date
}

/** The latest `limit` messages of one number, oldest first. */
export async function loadThread(phone: string, limit = 300): Promise<Thread> {
  const capped = Math.min(1000, Math.max(20, limit))
  const [messages, [person], [named], [lastIn]] = await Promise.all([
    rows<RawThreadRow>(sql`
      select * from (
        select c.id::text, c.direction, 'inbox' as source, c.kind, c.body, c.status, c.error,
               c.media_id, c.media_url, c.media_mime, c.media_key, c.media_name,
               c.template, null::text as automation,
               u.name as sent_by, c.created_at as at
          from whatsapp_chats c
          left join users u on u.id = c.sent_by_id
         where c.phone = ${phone}
        union all
        select m.id::text, 'out', 'auto', 'text', m.body, m.status, m.error,
               null, null, null, null, null, null, m.automation, null,
               coalesce(m.sent_at, m.created_at)
          from whatsapp_messages m
         where m.to_phone = ${phone} and m.status in ('sent', 'failed', 'queued')
         order by at desc
         limit ${capped}
      ) t order by at asc
    `),
    db
      .select({
        id: users.id,
        name: users.name,
        locale: users.locale,
        optedOut: users.whatsappOptedOutAt,
      })
      .from(users)
      .where(eq(users.phoneNormalized, `+${phone}`))
      .limit(1),
    db
      .select({ name: whatsappChats.contactName })
      .from(whatsappChats)
      .where(and(eq(whatsappChats.phone, phone), isNotNull(whatsappChats.contactName)))
      .orderBy(sql`${whatsappChats.createdAt} desc`)
      .limit(1),
    db
      .select({ at: sql<Date | string | null>`max(${whatsappChats.createdAt})` })
      .from(whatsappChats)
      .where(and(eq(whatsappChats.phone, phone), eq(whatsappChats.direction, 'in'))),
  ])
  const lastInboundAt = date(lastIn?.at ?? null)
  const locale = person?.locale && isLocale(person.locale) ? person.locale : 'ar'
  return {
    phone,
    name: person?.name ?? named?.name ?? null,
    userId: person?.id ?? null,
    locale,
    optedOut: Boolean(person?.optedOut),
    lastInboundAt,
    windowMs: windowRemaining(lastInboundAt),
    messages: messages.map((row) => ({
      id: row.id,
      direction: row.direction === 'in' ? 'in' : 'out',
      source: row.source === 'auto' ? 'auto' : 'inbox',
      kind: row.kind,
      body: row.body,
      status: row.status,
      error: row.error,
      mediaId: row.media_id,
      mediaUrl: row.media_url,
      mediaMime: row.media_mime,
      hasStoredFile: row.media_key !== null,
      mediaName: row.media_name,
      template: row.template,
      automation: row.automation,
      sentBy: row.sent_by,
      at: date(row.at) ?? new Date(0),
    })),
  }
}

/** Marks the number's incoming messages as read. */
export async function markConversationRead(phone: string): Promise<void> {
  await db
    .update(whatsappChats)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(whatsappChats.phone, phone),
        eq(whatsappChats.direction, 'in'),
        isNull(whatsappChats.readAt),
      ),
    )
}

/* ---------------- Sending from the inbox ---------------- */

export type InboxSendError = 'empty' | 'too_large' | 'opted_out' | 'not_configured' | 'provider'

export type InboxSendResult =
  { ok: true; id: string } | { ok: false; reason: InboxSendError; detail?: string; id?: string }

/**
 * One message typed in the inbox: plain text inside the 24-hour window, or an
 * approved template (Mazbot template id / Meta template name) with its
 * values at any time. Logged before it is sent, so a failure stays visible
 * in the thread with its error.
 */
export async function sendInboxMessage(input: {
  phone: string
  text: string
  template?: string | null
  params?: readonly string[]
  actorId: string
}): Promise<InboxSendResult> {
  const text = input.text.replace(/\r\n/g, '\n').trim().slice(0, 4096)
  const template = (input.template ?? '').trim().slice(0, 120) || null
  const params = (input.params ?? []).map((value) => value.trim().slice(0, 1000))
  if (template === null && text === '') return { ok: false, reason: 'empty' }

  const thread = await loadThread(input.phone, 20)
  // Owner, Dec 2026: free text may be typed at any time — the provider
  // decides. On the official API (Meta, or a Mazbot Cloud API number) a text
  // outside the 24-hour window is refused by WhatsApp and shows as failed
  // with that reason; a template always goes through.
  // STOP: a template (business-initiated) is never sent; a reply to someone
  // who wrote to us within the window is.
  if (thread.optedOut && (template !== null || thread.windowMs <= 0)) {
    return { ok: false, reason: 'opted_out' }
  }

  const settings = await readWhatsappSettings()
  const creds = await resolveCredentials(settings)
  const configured =
    creds.provider === 'meta'
      ? Boolean(process.env.WHATSAPP_TOKEN?.trim() || creds.apiKey)
      : Boolean(creds.apiKey)
  if (!configured) return { ok: false, reason: 'not_configured' }

  const shown = template === null ? text : text || `[${template}] ${params.join(' · ')}`.trim()
  const [row] = await db
    .insert(whatsappChats)
    .values({
      phone: input.phone,
      direction: 'out',
      kind: template === null ? 'text' : 'template',
      body: shown,
      template,
      status: 'queued',
      sentById: input.actorId,
    })
    .returning({ id: whatsappChats.id })
  if (!row) return { ok: false, reason: 'provider', detail: 'not logged' }

  let provider = settings.provider as string
  let outcome: InboxSendResult
  try {
    const sent = await sendWithSettings(settings, {
      to: input.phone,
      text,
      locale: thread.locale,
      template,
      params: [...params],
    })
    provider = sent.provider
    if (sent.result.ok) {
      await db
        .update(whatsappChats)
        .set({
          status: 'sent',
          provider,
          // Unique: a provider that repeats an id must not fail the update.
          providerMessageId: sent.result.messageId
            ? `${sent.result.messageId}`.slice(0, 120)
            : null,
        })
        .where(eq(whatsappChats.id, row.id))
        .catch(async () => {
          await db
            .update(whatsappChats)
            .set({ status: 'sent', provider })
            .where(eq(whatsappChats.id, row.id))
        })
      outcome = { ok: true, id: row.id }
    } else {
      await db
        .update(whatsappChats)
        .set({ status: 'failed', provider, error: sent.result.error.slice(0, 500) })
        .where(eq(whatsappChats.id, row.id))
      outcome = { ok: false, reason: 'provider', detail: sent.result.error, id: row.id }
    }
  } catch (error) {
    await db
      .update(whatsappChats)
      .set({ status: 'failed', provider, error: String(error).slice(0, 500) })
      .where(eq(whatsappChats.id, row.id))
    outcome = { ok: false, reason: 'provider', detail: String(error), id: row.id }
  }
  // Answering a conversation reads it.
  await markConversationRead(input.phone)
  return outcome
}

/**
 * A file typed into the inbox: photo, video, audio or any document, with an
 * optional caption. The copy kept in private storage is what the thread
 * shows; when no private storage is set up (local development), the file is
 * still sent and the thread shows its name only.
 */
export async function sendInboxFile(input: {
  phone: string
  bytes: Uint8Array
  filename: string
  type: string
  caption: string
  actorId: string
}): Promise<InboxSendResult> {
  if (input.bytes.byteLength === 0) return { ok: false, reason: 'empty' }
  if (input.bytes.byteLength > MAX_MEDIA_BYTES) return { ok: false, reason: 'too_large' }
  const filename = safeFilename(input.filename)
  const mime = mediaMime(input.type, filename)
  const caption = input.caption.replace(/\r\n/g, '\n').trim().slice(0, 1024)

  const thread = await loadThread(input.phone, 20)
  if (thread.optedOut && thread.windowMs <= 0) return { ok: false, reason: 'opted_out' }

  const settings = await readWhatsappSettings()
  const creds = await resolveCredentials(settings)
  const configured =
    creds.provider === 'meta'
      ? Boolean(process.env.WHATSAPP_TOKEN?.trim() || creds.apiKey)
      : Boolean(creds.apiKey)
  if (!configured) return { ok: false, reason: 'not_configured' }

  let key: string | null = null
  if (isPrivateStorageAvailable()) {
    const candidate = `whatsapp/out/${input.phone}/${randomUUID()}/${filename.replace(/[^\w.\-]+/g, '_')}`
    try {
      await uploadPrivate({ key: candidate, body: input.bytes, contentType: mime })
      key = candidate
    } catch (error) {
      console.error('[whatsapp] inbox file not stored', error)
    }
  }

  const kindGuess = mime.startsWith('image/')
    ? 'image'
    : mime.startsWith('video/')
      ? 'video'
      : mime.startsWith('audio/')
        ? 'audio'
        : 'document'
  const [row] = await db
    .insert(whatsappChats)
    .values({
      phone: input.phone,
      direction: 'out',
      kind: kindGuess,
      body: caption || null,
      mediaMime: mime,
      mediaKey: key,
      mediaName: filename,
      status: 'queued',
      sentById: input.actorId,
    })
    .returning({ id: whatsappChats.id })
  if (!row) return { ok: false, reason: 'provider', detail: 'not logged' }

  let outcome: InboxSendResult
  try {
    const { kind, result } = await sendMedia(creds, {
      to: input.phone,
      bytes: input.bytes,
      filename,
      mime,
      caption,
    })
    if (result.ok) {
      await db
        .update(whatsappChats)
        .set({
          kind,
          status: 'sent',
          provider: creds.provider,
          providerMessageId: result.messageId ? result.messageId.slice(0, 120) : null,
        })
        .where(eq(whatsappChats.id, row.id))
        .catch(async () => {
          await db
            .update(whatsappChats)
            .set({ kind, status: 'sent', provider: creds.provider })
            .where(eq(whatsappChats.id, row.id))
        })
      outcome = { ok: true, id: row.id }
    } else {
      await db
        .update(whatsappChats)
        .set({
          kind,
          status: 'failed',
          provider: creds.provider,
          error: result.error.slice(0, 500),
        })
        .where(eq(whatsappChats.id, row.id))
      outcome = { ok: false, reason: 'provider', detail: result.error, id: row.id }
    }
  } catch (error) {
    await db
      .update(whatsappChats)
      .set({ status: 'failed', provider: creds.provider, error: String(error).slice(0, 500) })
      .where(eq(whatsappChats.id, row.id))
    outcome = { ok: false, reason: 'provider', detail: String(error), id: row.id }
  }
  await markConversationRead(input.phone)
  return outcome
}

/* ---------------- Templates (Mazbot) ---------------- */

export type { InboxTemplate }

let templateCache: { at: number; list: InboxTemplate[] } | null = null

/** Approved templates from Mazbot (cached 5 minutes); [] for Meta or on any error. */
export async function listInboxTemplates(): Promise<InboxTemplate[]> {
  if (templateCache && Date.now() - templateCache.at < 5 * 60 * 1000) return templateCache.list
  const settings = await readWhatsappSettings()
  const creds = await resolveCredentials(settings)
  if (creds.provider !== 'mazbot' || !creds.apiKey) return []
  try {
    const token = await mazbotToken(creds, fetch)
    const response = await fetch(`${creds.apiUrl}/whatsapp-templates`, {
      headers: {
        apikey: creds.apiKey,
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return []
    const list = parseTemplates(await response.json().catch(() => null))
    templateCache = { at: Date.now(), list }
    return list
  } catch (error) {
    console.error('[whatsapp] templates not loaded', error)
    return []
  }
}

/* ---------------- Media (Meta) ---------------- */

const GRAPH = 'https://graph.facebook.com/v20.0'

/**
 * The bytes of a Meta media id (an image or voice note a customer sent), for
 * the Studio media route. Meta's media links need the access token and
 * expire, so they are fetched on demand, never stored. Null when the id is
 * not one of our incoming messages or Meta is not configured.
 */
export async function fetchInboundMedia(
  chatId: string,
): Promise<{ bytes: ArrayBuffer; mime: string } | { redirect: string } | null> {
  const [row] = await db
    .select({
      mediaId: whatsappChats.mediaId,
      mediaUrl: whatsappChats.mediaUrl,
      mime: whatsappChats.mediaMime,
      key: whatsappChats.mediaKey,
    })
    .from(whatsappChats)
    .where(eq(whatsappChats.id, chatId))
    .limit(1)
  if (!row) return null
  if (row.key) {
    const bytes = await readPrivateObject(row.key)
    if (bytes === null) return null
    return {
      bytes: bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
      mime: row.mime ?? 'application/octet-stream',
    }
  }
  if (!row.mediaId) return row.mediaUrl ? { redirect: row.mediaUrl } : null

  const settings = await readWhatsappSettings()
  const creds = await resolveCredentials(settings)
  const token =
    process.env.WHATSAPP_TOKEN?.trim() || (creds.provider === 'meta' ? creds.apiKey : null)
  if (!token) return null
  const meta = await fetch(`${GRAPH}/${encodeURIComponent(row.mediaId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const info = (await meta.json().catch(() => ({}))) as { url?: string; mime_type?: string }
  if (!meta.ok || typeof info.url !== 'string') return null
  const file = await fetch(info.url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  })
  if (!file.ok) return null
  return {
    bytes: await file.arrayBuffer(),
    mime: info.mime_type ?? row.mime ?? 'application/octet-stream',
  }
}

/** Also exported for the automation log: the number of messages ever received. */
export async function inboundTotal(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(whatsappChats)
    .where(eq(whatsappChats.direction, 'in'))
  return row?.n ?? 0
}
