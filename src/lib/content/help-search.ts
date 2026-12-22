/**
 * Help search: the FAQ answers and the policy pages, matched against what a
 * visitor typed in the help centre (QA, 21 Dec 2026: «الإلغاء» found nothing
 * — the box only searched the trips catalogue — while the cancellation
 * policy and an FAQ answer about cancelling were one click away).
 *
 * Pure: the caller passes the texts already in the page's language.
 */

/** Arabic spelling variants folded so «الإلغاء» finds «إلغاء». */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
}

/** The query's words, each without the Arabic article «ال». */
export function queryWords(query: string): string[] {
  return foldText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => (word.length > 4 && word.startsWith('ال') ? word.slice(2) : word))
    .filter((word) => word.length >= 2)
}

export interface HelpEntry {
  kind: 'faq' | 'policy'
  title: string
  /** The answer, or the policy's keywords. */
  body: string
  href: string
}

export interface HelpHit extends HelpEntry {
  score: number
}

/**
 * Entries that hold every word of the query (in the title or the body),
 * titles first, policies before FAQ answers on a tie.
 */
export function searchHelp(entries: readonly HelpEntry[], query: string, limit = 8): HelpHit[] {
  const words = queryWords(query)
  if (words.length === 0) return []
  const hits: HelpHit[] = []
  for (const entry of entries) {
    const title = foldText(entry.title)
    const body = foldText(entry.body)
    let score = 0
    let all = true
    for (const word of words) {
      if (title.includes(word)) score += 3
      else if (body.includes(word)) score += 1
      else all = false
    }
    if (!all) continue
    hits.push({ ...entry, score: score + (entry.kind === 'policy' ? 0.5 : 0) })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Words each policy answers to, in all three languages (title is added). */
export const POLICY_KEYWORDS: Record<string, string> = {
  '/refund':
    'إلغاء الغاء استرداد استرجاع رد المبلغ تعديل الموعد طقس cancel cancellation refund reschedule weather pembatalan pengembalian dana cuaca',
  '/payment-policy':
    'دفع تحويل بنكي بطاقة فاتورة ضريبة عملة payment pay bank transfer card invoice vat currency pembayaran transfer kartu',
  '/terms': 'شروط أحكام حجز مسؤولية terms conditions booking liability syarat ketentuan',
  '/privacy': 'خصوصية بيانات حذف الحساب privacy data delete account privasi data',
  '/platform-use': 'استخدام المنصة حساب كلمة المرور platform account password akun kata sandi',
  '/map-use': 'خريطة الخريطة اشتراك map subscription peta langganan',
  '/cookies': 'كوكيز ملفات الارتباط cookies',
  '/credits': 'صور حقوق مصور photos credits licence foto',
}
