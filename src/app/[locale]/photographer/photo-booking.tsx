'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { Calendar, type CalendarRange } from '@/components/booking/calendar'
import { Money } from '@/components/currency/currency-context'
import { Icon } from '@/components/ui/icon'
import { useRouter } from '@/i18n/routing'
import { earliestDate, type PhotoArea } from '@/lib/photographer/packages'
import type { PhotoOffer } from '@/lib/photographer/load'

import { loadTripBookingAction } from '../activities/[slug]/actions'
import { bookPhotographerAction } from './actions'

const TIMES = [
  '06:00',
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
]

function tr(value: Record<string, string> | null, locale: string): string {
  if (!value) return ''
  return value[locale] ?? value.en ?? Object.values(value)[0] ?? ''
}

function daysBetween(a: string, b: string): string[] {
  const out: string[] = []
  const d = new Date(`${a}T00:00:00Z`)
  const end = new Date(`${b}T00:00:00Z`)
  while (d <= end && out.length < 15) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

export function PhotoBooking({ offers, activityId }: { offers: PhotoOffer[]; activityId: string }) {
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const [key, setKey] = useState(offers[0]?.key ?? '')
  const [area, setArea] = useState<PhotoArea>('south')
  const [mode, setMode] = useState<'single' | 'range'>('single')
  const [single, setSingle] = useState<string | null>(null)
  const [range, setRange] = useState<CalendarRange>([null, null])
  const [people, setPeople] = useState(2)
  const [time, setTime] = useState('16:00')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const calRef = useRef<HTMLDivElement>(null)
  /**
   * «Edit» on My Trip opens this page with `?edit=<itemId>` (QA, 21 Dec 2026:
   * it opened the plain activity form, with no area or start time and a
   * calendar that ignored the package's notice). The line is loaded back
   * here, one day, and saving replaces it.
   */
  const [editing, setEditing] = useState<string | null>(null)
  useEffect(() => {
    const itemId = new URLSearchParams(window.location.search).get('edit')
    if (!itemId) return
    let alive = true
    loadTripBookingAction(itemId)
      .then((booking) => {
        if (!alive || booking === null || booking.activityId !== activityId) return
        const found = offers.find((o) => o.id === booking.packageId)
        if (found) {
          setKey(found.key)
          if (!found.areas.includes('south')) setArea('north')
        }
        setMode('single')
        setSingle(booking.date)
        if (booking.time && TIMES.includes(booking.time)) setTime(booking.time)
        setPeople(Math.max(1, Math.min(20, booking.people)))
        setEditing(booking.itemId)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [activityId, offers])

  const offer = offers.find((o) => o.key === key) ?? offers[0]
  const today = offer ? earliestDate(offer.noticeDays) : earliestDate(3)
  // A loaded (or kept) day inside the package's notice is not offered.
  const singleOk = single !== null && single >= today ? single : null

  const dates = useMemo(() => {
    if (mode === 'single') return singleOk ? [singleOk] : []
    const [a, b] = range
    if (!a) return []
    return daysBetween(a, b ?? a)
  }, [mode, singleOk, range])

  if (!offer) return null

  const pick = (next: PhotoOffer) => {
    setKey(next.key)
    setError(null)
    if (!next.areas.includes(area)) setArea('south')
    // A date before the new package's notice is cleared.
    const min = earliestDate(next.noticeDays)
    if (single && single < min) setSingle(null)
    if (range[0] && range[0] < min) setRange([null, null])
  }

  const chooseArea = (next: PhotoArea) => {
    setArea(next)
    setError(null)
    if (next === 'north') {
      const full = offers.find((o) => o.areas.includes('north'))
      if (full && !offer.areas.includes('north')) pick(full)
    }
  }

  const submit = () => {
    if (dates.length === 0) {
      // Owner, 12 Dec: tapping «احجز الآن» with no date looked like nothing
      // happened (the error sat under the bar). Take him to the calendar.
      setError(t('phb_err_date'))
      const cal = calRef.current
      if (cal) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        cal.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
        cal.classList.remove('is-need')
        void cal.offsetWidth
        cal.classList.add('is-need')
      }
      return
    }
    setError(null)
    start(async () => {
      const result = await bookPhotographerAction({
        packageKey: offer.key,
        area,
        dates,
        time,
        people,
        replaceItemId: editing,
      })
      if (result.ok) router.push('/my-trip')
      else setError(t(`phb_err_${result.code}`))
    })
  }

  const dayCount = dates.length
  const dateLabel =
    dayCount === 0
      ? t('phb_no_date')
      : dayCount === 1
        ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : locale, {
            day: 'numeric',
            month: 'long',
          }).format(new Date(`${dates[0]}T00:00:00Z`))
        : t('phb_range', {
            from: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : locale, {
              day: 'numeric',
              month: 'long',
            }).format(new Date(`${dates[0]}T00:00:00Z`)),
            to: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : locale, {
              day: 'numeric',
              month: 'long',
            }).format(new Date(`${dates[dayCount - 1]}T00:00:00Z`)),
          })

  return (
    <div className="phb">
      <div className="phb-list" role="radiogroup" aria-label={t('phb_pick')}>
        {offers.map((o) => {
          const on = o.key === offer.key
          const blocked = !o.areas.includes(area)
          return (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={blocked}
              className={`phb-row${on ? ' on' : ''}`}
              onClick={() => pick(o)}
            >
              <span className="phb-ic">
                <Icon name={o.video ? 'play' : 'camera'} size={22} />
              </span>
              <span className="phb-tx">
                <b>{tr(o.name, locale)}</b>
                <small>
                  {tr(o.duration, locale)} · {tr(o.gets, locale)}
                </small>
              </span>
              <span className="phb-pr" dir="ltr">
                <Money minor={o.priceMinor} currency={o.currency} />
              </span>
              <span className="phb-rd" aria-hidden="true" />
            </button>
          )
        })}
      </div>

      <div className="phb-card">
        <div className="phb-step">
          <Icon name="pin" size={18} />
          {t('phb_area')}
        </div>
        <div className="phb-mode">
          <button
            type="button"
            className={area === 'south' ? 'on' : ''}
            onClick={() => chooseArea('south')}
          >
            {t('phb_area_south')}
          </button>
          <button
            type="button"
            className={area === 'north' ? 'on' : ''}
            onClick={() => chooseArea('north')}
          >
            {t('phb_area_north')}
          </button>
        </div>
        {area === 'north' && <p className="phb-hint">{t('phb_north_note')}</p>}

        <div className="phb-step">
          <Icon name="cal" size={18} />
          {t('phb_date')}
        </div>
        <div className="phb-mode" hidden={editing !== null}>
          <button
            type="button"
            className={mode === 'single' ? 'on' : ''}
            onClick={() => setMode('single')}
          >
            {t('phb_one_day')}
          </button>
          <button
            type="button"
            className={mode === 'range' ? 'on' : ''}
            onClick={() => setMode('range')}
          >
            {t('phb_many_days')}
          </button>
        </div>
        <div
          className="phb-cal"
          ref={calRef}
          onAnimationEnd={(e) => e.currentTarget.classList.remove('is-need')}
        >
          {mode === 'single' ? (
            <Calendar
              mode="single"
              today={today}
              value={singleOk}
              onChange={setSingle}
              label={t('phb_date')}
            />
          ) : (
            <Calendar
              mode="range"
              today={today}
              value={range}
              onChange={setRange}
              label={t('phb_date')}
            />
          )}
        </div>
        {error && dates.length === 0 && (
          <p className="phb-err phb-err-in" role="alert">
            {error}
          </p>
        )}
        <p className="phb-hint">{t('phb_notice', { n: offer.noticeDays })}</p>

        <div className="phb-row2">
          <label className="phb-field">
            <small>{t('phb_time')}</small>
            <select value={time} onChange={(e) => setTime(e.target.value)}>
              {TIMES.map((one) => (
                <option key={one} value={one}>
                  {one}
                </option>
              ))}
            </select>
          </label>
          <div className="phb-field">
            <small>{t('phb_people')}</small>
            <div className="phb-stp">
              <button
                type="button"
                aria-label="−"
                onClick={() => setPeople((n) => Math.max(1, n - 1))}
              >
                −
              </button>
              <b>{people}</b>
              <button
                type="button"
                aria-label="+"
                onClick={() => setPeople((n) => Math.min(20, n + 1))}
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="phb-bar" aria-live="polite">
        <div>
          <small>
            {tr(offer.name, locale)}
            {dayCount > 0 ? ` · ${t('phb_days', { n: dayCount })}` : ''}
          </small>
          <small>{dateLabel}</small>
          <b dir="ltr">
            <Money minor={offer.priceMinor * Math.max(1, dayCount)} currency={offer.currency} />
          </b>
        </div>
        <button type="button" className="btn btn-primary" disabled={pending} onClick={submit}>
          {pending ? t('phb_adding') : editing !== null ? t('phb_save') : t('phb_book')}
        </button>
      </div>
      {error && dates.length > 0 && (
        <p className="phb-err" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
