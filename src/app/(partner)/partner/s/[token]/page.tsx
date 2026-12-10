import type { Metadata } from 'next'

import { partnerDate, partnerText, type PartnerKey } from '@/lib/suppliers/dispatch/copy'
import { loadDispatchLines, loadSupplier, supplierLineIds } from '@/lib/suppliers/dispatch/load'
import { baliDay } from '@/lib/suppliers/dispatch/sweep'
import { lineToken, supplierTokenValid, tokenId } from '@/lib/suppliers/dispatch/token'
import { peopleText } from '@/lib/suppliers/dispatch/send'

export const metadata: Metadata = { title: 'Bookings' }

/** All of a supplier's bookings: waiting for an answer, upcoming, done. */
export default async function PartnerPortalPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const supplierId = tokenId(token)
  const supplier = supplierId ? await loadSupplier(supplierId) : null
  if (!supplier || !supplierTokenValid(token, supplier.id, supplier.portalVersion)) {
    return (
      <div className="pt-card">
        <h1>Bali Trips</h1>
        <p className="pt-sub">{partnerText('en', 'not_found')}</p>
        <p className="pt-sub">{partnerText('id', 'not_found')}</p>
      </div>
    )
  }
  const lang = supplier.language
  const t = (key: PartnerKey) => partnerText(lang, key)
  const lines = (await loadDispatchLines(await supplierLineIds(supplier.id))).sort((a, b) =>
    (a.travelDate ?? '').localeCompare(b.travelDate ?? ''),
  )
  const today = baliDay(new Date())
  const live = lines.filter(
    (line) =>
      !['cancelled', 'refunded'].includes(line.orderStatus) && line.bookingStatus !== 'cancelled',
  )
  const waiting = live.filter((line) => line.answer === null && line.dispatchedAt !== null)
  const upcoming = live.filter(
    (line) => line.answer === 'accepted' && (line.travelDate ?? today) >= today,
  )
  const past = live
    .filter(
      (line) =>
        line.answer === 'done' ||
        (line.answer === 'accepted' && (line.travelDate ?? today) < today),
    )
    .reverse()
    .slice(0, 30)

  const section = (title: PartnerKey, list: typeof lines) => (
    <section className="pt-card">
      <h2>
        {t(title)} ({list.length})
      </h2>
      {list.length === 0 ? (
        <p className="pt-sub">{t('portal_empty')}</p>
      ) : (
        <ul className="pt-list">
          {list.map((line) => (
            <li key={line.id}>
              <a href={`/partner/b/${lineToken(line.id, supplier.id, supplier.portalVersion)}`}>
                <b>{line.service}</b>
                <small>
                  {partnerDate(line.travelDate, lang)}
                  {line.travelTime ? ` · ${line.travelTime}` : ''} · {peopleText(line, lang)}
                </small>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )

  return (
    <>
      <section className="pt-card">
        <h1>{t('portal_title')}</h1>
        <p className="pt-sub">{supplier.name}</p>
      </section>
      {section('portal_waiting', waiting)}
      {section('portal_upcoming', upcoming)}
      {section('portal_past', past)}
    </>
  )
}
