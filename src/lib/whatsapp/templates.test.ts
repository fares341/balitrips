import { describe, expect, it } from 'vitest'

import { parseTemplates } from './templates'

describe('parseTemplates (Mazbot GET /whatsapp-templates)', () => {
  it('keeps approved templates with their body and value count', () => {
    const list = parseTemplates({
      success: true,
      data: [
        {
          id: 3778,
          name: 'bali_supplier_new_booking',
          language: 'ar',
          status: 'APPROVED',
          components: [
            { type: 'HEADER', format: 'TEXT', text: 'Bali Trips' },
            { type: 'BODY', text: 'حجز جديد {{1}} بتاريخ {{2}}، المرجع {{1}}' },
          ],
        },
        { id: 3809, name: 'bali_supplier_reminder', language: 'ar', status: 'PENDING' },
        { template_id: '12', template_name: 'welcome', lang: 'en', body: 'Hello!' },
      ],
    })
    expect(list).toEqual([
      {
        id: '3778',
        name: 'bali_supplier_new_booking',
        language: 'ar',
        body: 'حجز جديد {{1}} بتاريخ {{2}}، المرجع {{1}}',
        params: 2,
      },
      { id: '12', name: 'welcome', language: 'en', body: 'Hello!', params: 0 },
    ])
  })

  it('accepts a nested list and ignores junk', () => {
    expect(parseTemplates({ data: { templates: [{ id: 1, name: 'a' }] } })).toHaveLength(1)
    expect(parseTemplates(null)).toEqual([])
    expect(parseTemplates({ data: [null, 'x', { id: 2 }] })).toEqual([])
  })
})
