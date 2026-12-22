import { describe, expect, it } from 'vitest'

import { foldText, queryWords, searchHelp, type HelpEntry } from './help-search'

const entries: HelpEntry[] = [
  { kind: 'policy', title: 'سياسة الإلغاء والاسترداد', body: 'إلغاء استرداد', href: '/refund' },
  { kind: 'policy', title: 'سياسة الدفع', body: 'دفع تحويل', href: '/payment-policy' },
  { kind: 'faq', title: 'هل يمكنني إلغاء حجزي؟', body: 'نعم قبل الموعد…', href: '/faq#x' },
  { kind: 'faq', title: 'كيف أدفع؟', body: 'بالتحويل البنكي', href: '/faq#y' },
]

describe('help search', () => {
  it('folds Arabic spellings and drops the article', () => {
    expect(foldText('الإلغاء')).toBe('الالغاء')
    expect(queryWords('الإلغاء')).toEqual(['الغاء'])
  })

  it('finds the cancellation policy and the FAQ answer for «الإلغاء» (QA BT-02)', () => {
    const hits = searchHelp(entries, 'الإلغاء')
    expect(hits.map((hit) => hit.href)).toEqual(['/refund', '/faq#x'])
  })

  it('needs every word of the query', () => {
    expect(searchHelp(entries, 'دفع إلغاء')).toEqual([])
    expect(searchHelp(entries, 'cancel')).toEqual([])
  })
})
