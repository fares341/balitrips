import type { Translate } from '../../../_i18n'

/** Isnad: where one line stands with its supplier (Orders → line). */
export function DispatchStatus({
  line,
  t,
  intl,
}: {
  line: {
    supplierId: string | null
    dispatchedAt: Date | null
    responseDueAt: Date | null
    dispatchChannels: string[] | null
    dispatchError: string | null
    supplierAnswer: string | null
    supplierAnswerAt: Date | null
    supplierAnswerVia: string | null
    supplierNote: string | null
    supplierPickupTime: string | null
  }
  t: Translate
  intl: string
}) {
  if (!line.supplierId) return null
  const when = (at: Date | null) =>
    at
      ? new Intl.DateTimeFormat(intl, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Makassar',
        }).format(at)
      : '—'
  const via = (code: string | null) => (code ? t(`isnad.via_${code}`) : '')
  const parts: string[] = []
  if (line.dispatchedAt && (line.dispatchChannels ?? []).length > 0) {
    parts.push(
      t('isnad.sent', {
        when: when(line.dispatchedAt),
        channels: (line.dispatchChannels ?? []).map((c) => via(c)).join(' + '),
      }),
    )
    if (!line.supplierAnswer && line.responseDueAt) {
      parts.push(t('isnad.due', { when: when(line.responseDueAt) }))
    }
  } else if (!line.dispatchedAt) {
    parts.push(t('isnad.not_sent'))
  }
  if (line.supplierAnswer) {
    parts.push(
      t(`isnad.answer_${line.supplierAnswer}`, {
        when: when(line.supplierAnswerAt),
        via: via(line.supplierAnswerVia),
      }),
    )
  }
  if (line.supplierPickupTime) parts.push(t('isnad.pickup', { time: line.supplierPickupTime }))
  return (
    <div className="a-hint" style={{ display: 'grid', gap: 4 }}>
      <span>{parts.join(' · ')}</span>
      {line.supplierNote ? <span>{t('isnad.note', { note: line.supplierNote })}</span> : null}
      {line.dispatchError ? (
        <span style={{ color: 'var(--danger, #b3261e)' }}>
          {t('isnad.error', { error: line.dispatchError })}
        </span>
      ) : null}
    </div>
  )
}
