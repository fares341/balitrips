import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { bookingPayload, parseStatusUpdate } from './api-contract'
import { cleanTime, clampResponseHours, parseChannels, sheetIdFrom, sheetTabName } from './channels'
import { partnerText } from './copy'
import { readStatus, rowFromRange, SHEET_HEADER, STATUS_COLUMN } from './sheets'
import { lineToken, lineTokenValid, supplierToken, supplierTokenValid, tokenId } from './token'
import { readReply } from '@/lib/integrations/adapters/rest'

const LINE = '3f2a9c10-1111-4222-8333-444455556666'
const SUP = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const OTHER = '99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee'

beforeAll(() => {
  process.env.PARTNER_LINK_SECRET = 'test-secret-for-partner-links-0123456789'
})

describe('channels', () => {
  it('keeps known channels in a stable order', () => {
    expect(parseChannels(['api', 'link', 'x', 'link'])).toEqual(['link', 'api'])
    expect(parseChannels(null)).toEqual([])
  })
  it('reads a sheet id from the address or alone', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab'
    expect(sheetIdFrom(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id)
    expect(sheetIdFrom(id)).toBe(id)
    expect(sheetIdFrom('not a sheet')).toBeNull()
    expect(sheetTabName("Book'ings!")).toBe('Bookings')
    expect(sheetTabName('')).toBe('Bookings')
  })
  it('clamps hours and cleans times', () => {
    expect(clampResponseHours('0')).toBe(1)
    expect(clampResponseHours('500')).toBe(72)
    expect(clampResponseHours('x')).toBe(4)
    expect(cleanTime('7:05')).toBe('07:05')
    expect(cleanTime('24:00')).toBeNull()
  })
})

describe('private links', () => {
  it('opens only for the supplier and version it was made for', () => {
    const token = lineToken(LINE, SUP, 1)
    expect(tokenId(token)).toBe(LINE)
    expect(lineTokenValid(token, LINE, SUP, 1)).toBe(true)
    // Handed to a backup supplier: the first one's link stops working.
    expect(lineTokenValid(token, LINE, OTHER, 1)).toBe(false)
    // Links retired in Studio.
    expect(lineTokenValid(token, LINE, SUP, 2)).toBe(false)
    expect(tokenId('nonsense')).toBeNull()
  })
  it('supplier page links are separate from booking links', () => {
    const token = supplierToken(SUP, 3)
    expect(supplierTokenValid(token, SUP, 3)).toBe(true)
    expect(lineTokenValid(token, SUP, SUP, 3)).toBe(false)
  })
})

describe('google sheet', () => {
  it('reads the status a supplier typed, leniently', () => {
    expect(readStatus('Accepted')).toBe('accepted')
    expect(readStatus(' diterima ')).toBe('accepted')
    expect(readStatus('DECLINED')).toBe('declined')
    expect(readStatus('Selesai')).toBe('done')
    expect(readStatus('Waiting')).toBeNull()
    expect(SHEET_HEADER[STATUS_COLUMN]).toBe('Status')
  })
  it('finds the row of an append', () => {
    expect(rowFromRange("'Bookings'!A7:O7")).toBe(7)
    expect(rowFromRange('')).toBeNull()
  })
})

describe('api contract', () => {
  const line = {
    id: LINE,
    orderNumber: 'BT-2026-0184',
    service: 'Ayung rafting — Standard',
    travelDate: '2026-12-18',
    travelTime: '08:00',
    guests: 4,
    adults: 3,
    children: 1,
    infants: 0,
    pickup: 'Hotel in Seminyak',
    car: null,
    carHours: null,
    notes: null,
    customerName: 'Sara M.',
    customerPhone: '+966500000000',
    customerEmail: 's@example.com',
    responseDueAt: new Date('2026-12-17T04:00:00Z'),
    answer: null,
  }
  it('hides the customer until the supplier accepts', () => {
    const hidden = bookingPayload(line, { reveal: 'after_accept', language: 'en' }, 'R', 'U')
    expect(hidden.customer).toBeNull()
    const shown = bookingPayload(
      { ...line, answer: 'accepted' },
      { reveal: 'after_accept', language: 'en' },
      'R',
      'U',
    )
    expect(shown.customer).toEqual({
      name: 'Sara M.',
      phone: '+966500000000',
      email: 's@example.com',
    })
    expect(
      bookingPayload(line, { reveal: 'always', language: 'en' }, 'R', 'U').customer,
    ).not.toBeNull()
  })
  it('reads status updates', () => {
    expect(
      parseStatusUpdate({
        reference: 'BT-2026-0184-3F2A',
        status: 'confirmed',
        supplier_ref: 'AY-1',
      }),
    ).toMatchObject({ status: 'accepted', supplierRef: 'AY-1', reference: 'BT-2026-0184-3F2A' })
    expect(parseStatusUpdate({ line_id: LINE, status: 'declined', reason: 'full' })).toMatchObject({
      status: 'declined',
      lineId: LINE,
      note: 'full',
    })
    expect(parseStatusUpdate({ status: 'accepted' })).toBeNull()
    expect(parseStatusUpdate({ reference: 'x', status: 'maybe' })).toBeNull()
  })
  it('reads the reply to a sent booking', () => {
    expect(readReply(200, { status: 'confirmed', supplier_ref: 'X' })).toMatchObject({
      status: 'confirmed',
      supplierRef: 'X',
    })
    expect(readReply(200, { status: 'pending' }).status).toBe('pending_supplier')
    expect(readReply(200, { status: 'declined', reason: 'full' }).status).toBe('failed')
    expect(readReply(500, null).status).toBe('failed')
  })
})

describe('copy', () => {
  it('has English and Indonesian', () => {
    expect(partnerText('en', 'accept')).toBe('Accept the booking')
    expect(partnerText('id', 'accept')).toBe('Terima pesanan')
    expect(partnerText('en', 'answer_by', { due: 'Fri 18 Dec, 14:00' })).toContain('Fri 18 Dec')
  })
})
