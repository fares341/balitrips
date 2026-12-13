import { describe, expect, it } from 'vitest'

import { parseWebhook, SESSION_WINDOW_MS, windowRemaining } from './inbound'

const meta = (value: object) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA', changes: [{ field: 'messages', value }] }],
})

describe('parseWebhook — Meta Cloud API', () => {
  it('reads a text message with the profile name and time', () => {
    const parsed = parseWebhook(
      meta({
        contacts: [{ wa_id: '966501234567', profile: { name: 'Abdullah' } }],
        messages: [
          {
            from: '966501234567',
            id: 'wamid.A',
            timestamp: '1765700000',
            type: 'text',
            text: { body: 'السلام عليكم، متى رحلة نوسا بينيدا؟' },
          },
        ],
      }),
    )
    expect(parsed.statuses).toEqual([])
    expect(parsed.messages).toHaveLength(1)
    expect(parsed.messages[0]).toMatchObject({
      from: '966501234567',
      id: 'wamid.A',
      kind: 'text',
      text: 'السلام عليكم، متى رحلة نوسا بينيدا؟',
      contactName: 'Abdullah',
      mediaId: null,
    })
    expect(parsed.messages[0]?.at?.toISOString()).toBe(new Date(1765700000 * 1000).toISOString())
  })

  it('keeps media ids, captions and mime types; voice notes are audio', () => {
    const parsed = parseWebhook(
      meta({
        messages: [
          {
            from: '966501234567',
            id: 'wamid.I',
            type: 'image',
            image: { id: 'MEDIA1', mime_type: 'image/jpeg', caption: 'passport' },
          },
          { from: '966501234567', id: 'wamid.V', type: 'voice', voice: { id: 'MEDIA2' } },
          {
            from: '966501234567',
            id: 'wamid.D',
            type: 'document',
            document: { id: 'MEDIA3', filename: 'ticket.pdf', mime_type: 'application/pdf' },
          },
        ],
      }),
    )
    expect(parsed.messages.map((m) => [m.kind, m.text, m.mediaId, m.mediaMime])).toEqual([
      ['image', 'passport', 'MEDIA1', 'image/jpeg'],
      ['audio', null, 'MEDIA2', null],
      ['document', 'ticket.pdf', 'MEDIA3', 'application/pdf'],
    ])
  })

  it('reads button replies and locations', () => {
    const parsed = parseWebhook(
      meta({
        messages: [
          {
            from: '628123456789',
            id: 'b1',
            type: 'interactive',
            interactive: { type: 'button_reply', button_reply: { id: 'x', title: 'Confirm' } },
          },
          {
            from: '628123456789',
            id: 'l1',
            type: 'location',
            location: { latitude: -8.5, longitude: 115.26, name: 'Ubud' },
          },
        ],
      }),
    )
    expect(parsed.messages[0]).toMatchObject({ kind: 'button', text: 'Confirm' })
    expect(parsed.messages[1]).toMatchObject({
      kind: 'location',
      text: 'Ubud · https://maps.google.com/?q=-8.5,115.26',
    })
  })

  it('reads delivery updates and failure reasons', () => {
    const parsed = parseWebhook(
      meta({
        statuses: [
          { id: 'wamid.X', status: 'delivered', recipient_id: '966501234567' },
          { id: 'wamid.Y', status: 'read' },
          {
            id: 'wamid.Z',
            status: 'failed',
            errors: [{ code: 131047, title: 'Re-engagement message' }],
          },
          { id: 'wamid.W', status: 'deleted' },
        ],
      }),
    )
    expect(parsed.messages).toEqual([])
    expect(parsed.statuses).toEqual([
      { id: 'wamid.X', status: 'delivered', error: null },
      { id: 'wamid.Y', status: 'read', error: null },
      { id: 'wamid.Z', status: 'failed', error: 'Re-engagement message' },
    ])
  })

  it('ignores numbers that are too short or long', () => {
    const parsed = parseWebhook(
      meta({ messages: [{ from: '123', id: 'a', type: 'text', text: { body: 'hi' } }] }),
    )
    expect(parsed.messages).toEqual([])
  })
})

describe('parseWebhook — flat providers (Mazbot)', () => {
  it('reads a flat text message', () => {
    const parsed = parseWebhook({
      mobile: '+966 50 123 4567',
      message: 'hello',
      id: 'mz-1',
      name: 'Sara',
    })
    expect(parsed.messages).toEqual([
      expect.objectContaining({
        from: '966501234567',
        text: 'hello',
        id: 'mz-1',
        kind: 'text',
        contactName: 'Sara',
      }),
    ])
  })

  it('reads a wrapped message with a media link', () => {
    const parsed = parseWebhook({
      event: 'message.received',
      data: {
        contact: { phone: '966501234567', name: 'Omar' },
        message_type: 'image',
        media_url: 'https://cdn.example.com/a.jpg',
        caption: 'here',
        message_id: 77,
      },
    })
    expect(parsed.messages[0]).toMatchObject({
      from: '966501234567',
      kind: 'image',
      text: 'here',
      mediaUrl: 'https://cdn.example.com/a.jpg',
      id: '77',
      contactName: 'Omar',
    })
  })

  it('infers the kind from a mime type and refuses non-http links', () => {
    const parsed = parseWebhook({
      from: '966501234567',
      file_url: 'https://cdn.example.com/v.ogg',
      mime_type: 'audio/ogg',
    })
    expect(parsed.messages[0]).toMatchObject({
      kind: 'audio',
      mediaUrl: 'https://cdn.example.com/v.ogg',
    })
    const bad = parseWebhook({ from: '966501234567', media_url: 'javascript:alert(1)', text: 'x' })
    expect(bad.messages[0]?.mediaUrl).toBeNull()
  })

  it('skips our own outgoing echoes and empty bodies', () => {
    expect(parseWebhook({ from: '966501234567', message: 'x', from_me: true }).messages).toEqual([])
    expect(parseWebhook({ from: '966501234567' }).messages).toEqual([])
    expect(parseWebhook(null).messages).toEqual([])
    expect(parseWebhook('text').messages).toEqual([])
  })
})

describe('windowRemaining', () => {
  const now = new Date('2026-12-14T12:00:00Z')
  it('is closed with no customer message', () => {
    expect(windowRemaining(null, now)).toBe(0)
  })
  it('counts down 24 hours from the last customer message', () => {
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000)
    expect(windowRemaining(oneHourAgo, now)).toBe(SESSION_WINDOW_MS - 60 * 60 * 1000)
  })
  it('is closed after 24 hours', () => {
    expect(windowRemaining(new Date(now.getTime() - SESSION_WINDOW_MS - 1), now)).toBe(0)
  })
})
