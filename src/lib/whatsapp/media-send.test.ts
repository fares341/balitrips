import { describe, expect, it, vi } from 'vitest'

import { mediaKind, mediaMime, safeFilename, sendMedia } from './media-send'
import type { ResolvedCredentials } from './settings'

const MB = 1024 * 1024

const creds = (provider: 'meta' | 'mazbot'): ResolvedCredentials => ({
  provider,
  apiUrl: 'https://mazbot.test/api',
  apiKey: 'KEY',
  loginEmail: 'staff@x.test',
  password: 'pw',
  senderNumber: '1234567890',
  fromEnv: { apiUrl: false, apiKey: false, loginEmail: false, password: false },
})

const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('mediaKind', () => {
  it('sends photos, videos and audio natively within WhatsApp limits', () => {
    expect(mediaKind('image/jpeg', 2 * MB)).toBe('image')
    expect(mediaKind('image/png', 5 * MB)).toBe('image')
    expect(mediaKind('video/mp4', 10 * MB)).toBe('video')
    expect(mediaKind('audio/mpeg', 1 * MB)).toBe('audio')
  })
  it('falls back to a document so the file is still delivered', () => {
    expect(mediaKind('image/jpeg', 6 * MB)).toBe('document')
    expect(mediaKind('image/heic', 1 * MB)).toBe('document')
    expect(mediaKind('video/quicktime', 3 * MB)).toBe('document')
    expect(mediaKind('application/pdf', 3 * MB)).toBe('document')
  })
})

describe('mediaMime and safeFilename', () => {
  it('fills a missing type from the extension', () => {
    expect(mediaMime('', 'Itinerary.PDF')).toBe('application/pdf')
    expect(mediaMime('application/octet-stream', 'clip.mp4')).toBe('video/mp4')
    expect(mediaMime('image/jpeg; charset=x', 'a.bin')).toBe('image/jpeg')
    expect(mediaMime('', 'noext')).toBe('application/octet-stream')
  })
  it('strips paths and unsafe characters', () => {
    expect(safeFilename('C:\\Users\\me\\جدول بالي.pdf')).toBe('جدول بالي.pdf')
    expect(safeFilename('../../etc/passwd')).toBe('passwd')
    expect(safeFilename('a<b>:c?.pdf')).toBe('abc.pdf')
    expect(safeFilename('..')).toBe('file')
  })
})

describe('sendMedia', () => {
  const file = { to: '966501234567', bytes: new Uint8Array([1, 2, 3]), caption: 'Your ticket' }

  it('Meta: uploads, then sends a document with its name and caption', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ id: 'MEDIA9' }))
      .mockResolvedValueOnce(json({ messages: [{ id: 'wamid.OUT' }] }))
    const out = await sendMedia(
      creds('meta'),
      { ...file, filename: 'ticket.pdf', mime: 'application/pdf' },
      fetchImpl as unknown as typeof fetch,
    )
    expect(out).toEqual({ kind: 'document', result: { ok: true, messageId: 'wamid.OUT' } })
    expect(fetchImpl.mock.calls[0]?.[0]).toContain('/1234567890/media')
    const body = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))
    expect(body).toEqual({
      messaging_product: 'whatsapp',
      to: '966501234567',
      type: 'document',
      document: { id: 'MEDIA9', caption: 'Your ticket', filename: 'ticket.pdf' },
    })
  })

  it('Meta: a photo goes as an image', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ id: 'M1' }))
      .mockResolvedValueOnce(json({ messages: [{ id: 'w1' }] }))
    const out = await sendMedia(
      creds('meta'),
      { ...file, filename: 'a.jpg', mime: 'image/jpeg' },
      fetchImpl as unknown as typeof fetch,
    )
    expect(out.kind).toBe('image')
    const body = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))
    expect(body.image).toEqual({ id: 'M1', caption: 'Your ticket' })
  })

  it('Mazbot: logs in, then posts the file as multipart', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ token: 'JWT' }))
      .mockResolvedValueOnce(json({ success: true, message_id: 'mz-9' }))
    const out = await sendMedia(
      creds('mazbot'),
      { ...file, filename: 'a.jpg', mime: 'image/jpeg' },
      fetchImpl as unknown as typeof fetch,
    )
    expect(out).toEqual({ kind: 'image', result: { ok: true, messageId: 'mz-9' } })
    const [url, init] = fetchImpl.mock.calls[1] as [string, RequestInit]
    expect(url).toBe('https://mazbot.test/api/send-message')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer JWT')
    const form = init.body as FormData
    expect(form.get('mobile')).toBe('966501234567')
    expect(form.get('message')).toBe('Your ticket')
    expect((form.get('image') as File).name).toBe('a.jpg')
    expect(form.get('document')).toBeNull()
  })

  it('Mazbot: anything but a photo goes as `document`; over 10 MB is refused', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ token: 'JWT' }))
      .mockResolvedValueOnce(json({ success: true, data: { message_id: 7 } }))
    const out = await sendMedia(
      creds('mazbot'),
      { ...file, filename: 'clip.mp4', mime: 'video/mp4' },
      fetchImpl as unknown as typeof fetch,
    )
    expect(out).toEqual({ kind: 'document', result: { ok: true, messageId: '7' } })
    const form = (fetchImpl.mock.calls[1] as [string, RequestInit])[1].body as FormData
    expect((form.get('document') as File).name).toBe('clip.mp4')

    const big = await sendMedia(
      creds('mazbot'),
      { ...file, bytes: new Uint8Array(11 * MB), filename: 'a.pdf', mime: 'application/pdf' },
      vi.fn().mockResolvedValue(json({ token: 'JWT' })) as unknown as typeof fetch,
    )
    expect(big.result.ok).toBe(false)
  })

  it('Mazbot: the 24-hour refusal keeps its error code', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ token: 'JWT' }))
      .mockResolvedValueOnce(
        json(
          {
            success: false,
            message: 'This contact has not messaged you in the last 24 hours',
            data: { error_code: 'outside_24h_window' },
          },
          422,
        ),
      )
    const out = await sendMedia(
      creds('mazbot'),
      { ...file, filename: 'a.jpg', mime: 'image/jpeg' },
      fetchImpl as unknown as typeof fetch,
    )
    expect(out.result).toMatchObject({ ok: false, retryable: false })
    expect(out.result.ok === false && out.result.error).toContain('outside_24h_window')
  })

  it('reports a provider refusal', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ token: 'JWT' }))
      .mockResolvedValueOnce(json({ success: false, message: 'Invalid file' }))
    const out = await sendMedia(
      creds('mazbot'),
      { ...file, filename: 'a.zip', mime: 'application/zip' },
      fetchImpl as unknown as typeof fetch,
    )
    expect(out.result).toEqual({ ok: false, retryable: false, error: 'Invalid file' })
  })
})
