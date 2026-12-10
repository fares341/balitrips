import type { Metadata } from 'next'

import {
  partnerDate,
  partnerMoment,
  partnerText,
  type PartnerKey,
} from '@/lib/suppliers/dispatch/copy'
import { customerVisible, loadDispatchLine, loadSupplier } from '@/lib/suppliers/dispatch/load'
import { lineRef, peopleText, pickupText, portalUrl } from '@/lib/suppliers/dispatch/send'
import { lineTokenValid, tokenId } from '@/lib/suppliers/dispatch/token'

import { acceptBooking, declineBooking, markBookingDone } from '../../actions'

export const metadata: Metadata = { title: 'Booking' }

const MESSAGES: Record<string, { key: PartnerKey; ok: boolean }> = {
  accepted: { key: 'accepted_ok', ok: true },
  declined: { key: 'declined_ok', ok: true },
  done: { key: 'done_ok', ok: true },
  late: { key: 'too_late', ok: false },
  missing: { key: 'not_found', ok: false },
}

/** One booking, for the supplier that runs it: accept / decline / done. */
export default async function PartnerBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { token } = await params
  const query = await searchParams
  const lineId = tokenId(token)
  const line = lineId ? await loadDispatchLine(lineId) : null
  const supplier = line?.supplierId ? await loadSupplier(line.supplierId) : null
  if (!line || !supplier || !lineTokenValid(token, line.id, supplier.id, supplier.portalVersion)) {
    return (
      <div className="pt-card">
        <h1>Bali Trips</h1>
        <p className="pt-sub">{partnerText('en', 'not_found')}</p>
        <p className="pt-sub">{partnerText('id', 'not_found')}</p>
      </div>
    )
  }
  const lang = supplier.language
  const t = (key: PartnerKey, vars: Record<string, string> = {}) => partnerText(lang, key, vars)
  const message = typeof query.m === 'string' ? MESSAGES[query.m] : undefined

  const cancelled =
    ['cancelled', 'cancel_requested', 'refunded'].includes(line.bookingStatus) ||
    ['cancelled', 'refunded'].includes(line.orderStatus)
  const waiting =
    !cancelled &&
    line.answer === null &&
    ['sent_to_provider', 'pending_supplier', 'created'].includes(line.bookingStatus)
  const accepted = !cancelled && line.answer === 'accepted'
  const badge = cancelled
    ? { cls: 'no', key: 'status_cancelled' as const }
    : line.answer === 'done'
      ? { cls: 'done', key: 'status_done' as const }
      : accepted
        ? { cls: 'ok', key: 'status_accepted' as const }
        : line.answer === 'declined' || line.answer === 'timeout'
          ? { cls: 'no', key: 'status_declined' as const }
          : { cls: '', key: 'status_waiting' as const }
  const visible = customerVisible(line, supplier)

  return (
    <>
      {message ? <p className={`pt-msg${message.ok ? '' : ' err'}`}>{t(message.key)}</p> : null}
      <section className="pt-card">
        <div className="pt-row">
          <h1>{line.service}</h1>
        </div>
        <p className="pt-sub">
          {t('ref')} {lineRef(line)} ·{' '}
          <span className={`pt-badge ${badge.cls}`}>{t(badge.key)}</span>
        </p>
        {waiting && line.responseDueAt ? (
          <p className="pt-sub">
            <b>{t('answer_by', { due: partnerMoment(line.responseDueAt, lang) })}</b>
          </p>
        ) : null}
        <dl className="pt-facts">
          <dt>{t('date')}</dt>
          <dd>{partnerDate(line.travelDate, lang)}</dd>
          <dt>{t('time')}</dt>
          <dd>{line.travelTime ?? '—'}</dd>
          <dt>{t('people')}</dt>
          <dd>{peopleText(line, lang)}</dd>
          <dt>{t('pickup')}</dt>
          <dd>{pickupText(line)}</dd>
          {line.notes ? (
            <>
              <dt>{t('notes')}</dt>
              <dd>{line.notes}</dd>
            </>
          ) : null}
          {visible ? (
            <>
              <dt>{t('customer')}</dt>
              <dd>{line.customerName || '—'}</dd>
              {line.customerPhone ? (
                <>
                  <dt>{t('phone')}</dt>
                  <dd>
                    <a href={`tel:${line.customerPhone}`} dir="ltr">
                      {line.customerPhone}
                    </a>
                  </dd>
                </>
              ) : null}
            </>
          ) : null}
          {line.supplierRef && accepted ? (
            <>
              <dt>{t('your_ref')}</dt>
              <dd>{line.supplierRef}</dd>
            </>
          ) : null}
        </dl>
        {!visible ? <p className="pt-note">{t('customer_hidden')}</p> : null}
      </section>

      {waiting ? (
        <>
          <form className="pt-card pt-form" action={acceptBooking.bind(null, token)}>
            <label>
              {t('your_ref')}
              <input name="ref" maxLength={128} autoComplete="off" />
            </label>
            <label>
              {t('pickup_time')}
              <input name="pickup" type="time" />
            </label>
            <label>
              {t('note_for_us')}
              <input name="note" maxLength={500} />
            </label>
            <button className="pt-btn" type="submit">
              {t('accept')}
            </button>
          </form>
          <form className="pt-card pt-form" action={declineBooking.bind(null, token)}>
            <label>
              {t('decline_reason')}
              <input name="note" maxLength={500} />
            </label>
            <button className="pt-btn ghost" type="submit">
              {t('decline')}
            </button>
          </form>
        </>
      ) : null}

      {accepted ? (
        <form className="pt-card pt-form" action={markBookingDone.bind(null, token)}>
          <button className="pt-btn blue" type="submit">
            {t('mark_done')}
          </button>
        </form>
      ) : null}

      <a className="pt-link" href={portalUrl(supplier)}>
        {t('all_bookings')}
      </a>
    </>
  )
}
