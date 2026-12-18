import { describe, expect, it } from 'vitest'

import { bankPaymentId, bankTransferActive, groupIban } from './bank-transfer'

const base = { enabled: true, bankName: 'Bank', accountName: 'Owner', iban: 'SA00', holdHours: 24 }

describe('bank transfer', () => {
  it('is active only when switched on with an IBAN and a name', () => {
    expect(bankTransferActive(base)).toBe(true)
    expect(bankTransferActive({ ...base, enabled: false })).toBe(false)
    expect(bankTransferActive({ ...base, iban: '' })).toBe(false)
    expect(bankTransferActive({ ...base, accountName: '' })).toBe(false)
    expect(bankTransferActive(null)).toBe(false)
  })

  it('groups an IBAN in fours', () => {
    expect(groupIban('SA0380000000608010167519')).toBe('SA03 8000 0000 6080 1016 7519')
    expect(groupIban('SA03 8000')).toBe('SA03 8000')
  })

  it('keys the payment row by order', () => {
    expect(bankPaymentId('BT-1022')).toBe('bank:BT-1022')
  })
})
