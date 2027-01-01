'use client'

/**
 * The private driver booking — design «الشكل 3» (owner, Dec 2026): pick the
 * car, the days (one day or several separate days), where you stay, then the
 * pick-up place; a bar at the foot of the screen keeps the price in view.
 * Prices come from Studio → Transport (lib/transport); the server prices the
 * booking again and never trusts this one.
 */

import { useMemo, useRef, useState, useTransition } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { Calendar } from '@/components/booking/calendar'
import { Money } from '@/components/currency/currency-context'
import { Icon } from '@/components/ui/icon'
import { useRouter } from '@/i18n/routing'
import { DRIVER_MAX_DAYS } from '@/lib/driver/constants'
import {
  DAY,
  carHours,
  TRANSPORT_ZONES,
  carsFor,
  sameInEveryZone,
  zoneNear,
  type TransportOffer,
} from '@/lib/transport/price'

import { bookDriverAction } from './actions'

const TIMES = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00']

function tr(value: Record<string, string> | null | undefined, locale: string): string {
  if (!value) return ''
  return value[locale] ?? value.en ?? Object.values(value)[0] ?? ''
}

/** The first day that can be booked: a full day ahead in Bali (UTC+8). */
function firstDay(now: Date = new Date()): string {
  const bali = new Date(now.getTime() + 8 * 3_600_000 + 24 * 3_600_000)
  return bali.toISOString().slice(0, 10)
}

type Geo = 'idle' | 'asking' | 'ok' | 'far' | 'denied'

export function DriverPicker({ cars }: { cars: TransportOffer[] }) {
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const nf = locale === 'ar' ? 'ar-EG-u-nu-latn' : locale
  const dayCars = cars.filter((c) => c.pricing === 'day')
  // Luxury cars get their own band under the everyday ones (owner, 11 Dec 2026).
  const everyday = cars.filter((c) => !c.luxury)
  const luxury = cars.filter((c) => c.luxury)

  const [carId, setCarId] = useState(
    () => (dayCars.find((c) => c.status === 'active') ?? cars[0])?.id ?? '',
  )
  const [mode, setMode] = useState<'single' | 'multi'>('single')
  const [single, setSingle] = useState<string | null>(null)
  const [multi, setMulti] = useState<string[]>([])
  const [picked, setZone] = useState<string | null>(null)
  // One price for all Bali: no zone to pick, any zone prices the car.
  const flat = useMemo(() => sameInEveryZone(cars.filter((c) => c.status === 'active')), [cars])
  const zone = picked ?? (flat ? (TRANSPORT_ZONES[0]?.key ?? null) : null)
  const [geo, setGeo] = useState<Geo>('idle')
  const [pickup, setPickup] = useState('')
  const [people, setPeople] = useState(2)
  const [time, setTime] = useState('08:00')
  const [hours, setHours] = useState<number>(6)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [today] = useState(firstDay)
  const top = useRef<HTMLDivElement>(null)

  const car = cars.find((c) => c.id === carId) ?? cars[0]
  const dates = useMemo(
    () => (mode === 'single' ? (single ? [single] : []) : multi),
    [mode, single, multi],
  )
  if (!car) return null

  // An hourly car offers only the lengths it is priced for (classic 6/8,
  // Bali Midori 5/10): a length left over from another car falls back to its
  // shortest.
  const lengths = car.pricing === 'hours' ? carHours(car) : []
  const hire = lengths.includes(hours) ? hours : (lengths[0] ?? hours)
  const h = car.pricing === 'hours' ? hire : DAY
  // Before a zone is picked, the price shown is the car's lowest («from»).
  const zonePrices = Object.values(car.byZone)
    .map((p) => p[h])
    .filter((p): p is number => typeof p === 'number')
  const unit = zone ? (car.byZone[zone]?.[h] ?? null) : null
  const fromUnit = zonePrices.length > 0 ? Math.min(...zonePrices) : null
  const count = carsFor(car, people)
  const days = Math.max(1, dates.length)
  const total = unit !== null && count !== null ? unit * count * days : null

  const chooseCar = (next: TransportOffer) => {
    if (next.status !== 'active') return
    setCarId(next.id)
    setError(null)
    // A luxury car seats one party only; an hourly car starts on its
    // shortest hire when the one picked isn't sold.
    if (next.luxury) setPeople((n) => Math.min(n, next.capacity))
    if (next.pricing === 'hours') {
      const first = carHours(next)[0]
      if (first !== undefined && !carHours(next).includes(hours)) setHours(first)
    }
  }

  const locate = () => {
    if (!navigator.geolocation) {
      setGeo('denied')
      return
    }
    setGeo('asking')
    let settled = false
    const giveUp = window.setTimeout(() => {
      if (settled) return
      settled = true
      setGeo('denied')
    }, 15_000)
    const settle = () => {
      if (settled) return false
      settled = true
      window.clearTimeout(giveUp)
      return true
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!settle()) return
        const { latitude: lat, longitude: lon } = pos.coords
        const near = zoneNear(lat, lon)
        if (!near) {
          setGeo('far')
          return
        }
        setGeo('ok')
        setZone(near)
        if (!pickup.trim()) {
          setPickup(
            `${t('act_trn_my_spot')}: https://maps.google.com/?q=${lat.toFixed(5)},${lon.toFixed(5)}`,
          )
        }
      },
      () => {
        if (settle()) setGeo('denied')
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  const submit = () => {
    if (dates.length === 0) return setError(t('drv_err_date'))
    if (!zone) return setError(t('drv_err_zone'))
    if (pickup.trim().length < 3) return setError(t('drv_err_pickup'))
    if (count === null) return setError(t('drv_err_size'))
    setError(null)
    start(async () => {
      const result = await bookDriverAction({
        vehicleId: car.id,
        zone,
        dates,
        time,
        people,
        hours: car.pricing === 'hours' ? hire : null,
        pickup,
      })
      if (result.ok) router.push('/my-trip')
      else setError(t(`drv_err_${result.code}`))
    })
  }

  const dayFmt = new Intl.DateTimeFormat(nf, { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const zoneLabel = zone ? tr(TRANSPORT_ZONES.find((z) => z.key === zone)?.label, locale) : ''

  const carCard = (c: TransportOffer) => {
    const on = c.id === car.id
    const soon = c.status !== 'active'
    const prices = Object.values(c.byZone)
      .flatMap((p) => (c.pricing === 'hours' ? carHours(c).map((n) => p[n]) : [p[DAY]]))
      .filter((p): p is number => typeof p === 'number')
    const from = prices.length > 0 ? Math.min(...prices) : null
    return (
      <button
        key={c.id}
        type="button"
        role="radio"
        aria-checked={on}
        aria-disabled={soon}
        className={`drv-car${on ? ' on' : ''}${soon ? ' soon' : ''}`}
        onClick={() => chooseCar(c)}
      >
        <span className="drv-car-ph">
          {c.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.imageUrl} alt="" loading="lazy" width={720} height={416} />
          ) : (
            <Icon name="car" size={40} />
          )}
        </span>
        <span className="drv-car-ck" aria-hidden="true">
          <Icon name="check" size={14} />
        </span>
        <b>{tr(c.name, locale)}</b>
        <small>
          {t('drv_cap', { n: c.capacity })} ·{' '}
          {c.pricing === 'hours' ? t('drv_by_hours') : t('drv_full_day')}
        </small>
        <span className="drv-car-pr">
          {soon || from === null ? (
            t('act_trn_soon')
          ) : (
            <>
              {t('drv_from')}{' '}
              <b dir="ltr">
                <Money minor={from} currency="SAR" />
              </b>
            </>
          )}
        </span>
      </button>
    )
  }

  const fmtDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`))
  const carDone = car.status === 'active'
  const whenDone = dates.length > 0
  const whereDone = zone !== null && pickup.trim().length >= 3
  const daysText =
    dates.length === 0
      ? null
      : dates.length === 1
        ? fmtDay(dates[0]!)
        : `${t('drv_days', { n: dates.length })} · ${[...dates].sort().slice(0, 2).map(fmtDay).join('، ')}${dates.length > 2 ? '…' : ''}`

  const head = (n: number, title: string, done: boolean, sub?: string) => (
    <header className="drv-sh">
      <span className={`drv-num${done ? ' done' : ''}`} aria-hidden="true">
        {done ? <Icon name="check" size={16} /> : n}
      </span>
      <div>
        <span className="drv-kick">{t('drv_step', { n })}</span>
        <h2>{title}</h2>
        {sub ? <p className="drv-lede">{sub}</p> : null}
      </div>
    </header>
  )

  const price = (
    <b className="drv-total" dir="ltr">
      {total !== null ? (
        <Money minor={total} currency="SAR" />
      ) : fromUnit !== null ? (
        <>
          <span className="drv-bar-from">{t('drv_from')}</span>{' '}
          <Money minor={fromUnit} currency="SAR" />
        </>
      ) : (
        t('act_trn_soon')
      )}
    </b>
  )

  const row = (label: string, value: string | null) => (
    <div className={value ? undefined : 'drv-sum-empty'}>
      <dt>{label}</dt>
      <dd>{value ?? t('drv_sum_none')}</dd>
    </div>
  )

  return (
    <div className="drv-book" ref={top}>
      <div className="drv-steps">
        {/* 1 — the car */}
        <section className="drv-step" id="drv-car">
          {head(1, t('drv_s1_t'), carDone, t('drv_s1_b'))}
          {everyday.length > 0 ? (
            <div className="drv-cars" role="radiogroup" aria-label={t('drv_s1_t')}>
              {everyday.map(carCard)}
            </div>
          ) : null}
          {luxury.length > 0 ? (
            <div className="drv-lux">
              <div className="drv-lux-head">
                <span className="drv-lux-badge">
                  <Icon name="gem" size={14} />
                  {t('drv_lux_badge')}
                </span>
                <h3>{t('drv_lux_t')}</h3>
                <p>{t('drv_lux_b')}</p>
              </div>
              <div className="drv-cars drv-lux-cars" role="radiogroup" aria-label={t('drv_lux_t')}>
                {luxury.map(carCard)}
              </div>
            </div>
          ) : null}
          {car.pricing === 'hours' ? (
            <div className="drv-hrs">
              <small>{t('act_trn_duration')}</small>
              <div
                className="drv-mode drv-hours"
                role="radiogroup"
                aria-label={t('act_trn_duration')}
              >
                {lengths.map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={hire === n}
                    className={hire === n ? 'on' : ''}
                    onClick={() => setHours(n)}
                  >
                    {t('act_trn_hours', { n })}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        {/* 2 — the days */}
        <section className="drv-step">
          {head(2, t('drv_s2_t'), whenDone)}
          <div className="drv-when">
            <div className="drv-cal">
              <div className="drv-mode">
                <button
                  type="button"
                  className={mode === 'single' ? 'on' : ''}
                  onClick={() => setMode('single')}
                >
                  {t('drv_one_day')}
                </button>
                <button
                  type="button"
                  className={mode === 'multi' ? 'on' : ''}
                  onClick={() => setMode('multi')}
                >
                  {t('drv_many_days')}
                </button>
              </div>
              {mode === 'single' ? (
                <Calendar
                  mode="single"
                  today={today}
                  value={single}
                  onChange={setSingle}
                  label={t('drv_s2_t')}
                />
              ) : (
                <Calendar
                  mode="multi"
                  today={today}
                  value={multi}
                  onChange={setMulti}
                  max={DRIVER_MAX_DAYS}
                  label={t('drv_s2_t')}
                />
              )}
            </div>
            <div className="drv-side">
              {mode === 'multi' ? (
                multi.length > 0 ? (
                  <ul className="drv-chips" role="list">
                    {[...multi].sort().map((d) => (
                      <li key={d}>
                        <button
                          type="button"
                          aria-label={t('drv_remove_day', { day: fmtDay(d) })}
                          onClick={() => setMulti(multi.filter((x) => x !== d))}
                        >
                          {fmtDay(d)}
                          <Icon name="cross" size={12} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="drv-hint drv-tip">{t('drv_multi_hint')}</p>
                )
              ) : null}
              <label className="drv-field">
                <small>{t('drv_time')}</small>
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  {TIMES.map((one) => (
                    <option key={one} value={one}>
                      {one}
                    </option>
                  ))}
                </select>
              </label>
              <div className="drv-field">
                <small>{t('drv_people')}</small>
                <div className="drv-stp">
                  <button
                    type="button"
                    aria-label={t('drv_less')}
                    onClick={() => setPeople((n) => Math.max(1, n - 1))}
                  >
                    −
                  </button>
                  <b>{people}</b>
                  <button
                    type="button"
                    aria-label={t('drv_more')}
                    onClick={() =>
                      setPeople((n) => Math.min(car.luxury ? car.capacity : 30, n + 1))
                    }
                  >
                    +
                  </button>
                </div>
              </div>
              {count !== null && count > 1 ? (
                <p className="drv-hint drv-tip">{t('drv_more_cars', { n: count })}</p>
              ) : null}
              <p className="drv-hint">
                <Icon name="clock" size={14} /> {t('drv_notice')}
              </p>
            </div>
          </div>
        </section>

        {/* 3 — where they stay */}
        <section className="drv-step">
          {head(3, t('drv_s3_t'), whereDone, flat ? undefined : t('drv_s3_b'))}
          {flat ? null : (
            <div className="drv-zones" role="radiogroup" aria-label={t('drv_s3_t')}>
              {TRANSPORT_ZONES.map((z) => (
                <button
                  key={z.key}
                  type="button"
                  role="radio"
                  aria-checked={zone === z.key}
                  className={zone === z.key ? 'on' : ''}
                  onClick={() => setZone(z.key)}
                >
                  {tr(z.label, locale)}
                </button>
              ))}
            </div>
          )}
          <div className="drv-where">
            <label className="drv-field drv-pickup">
              <small>{t('drv_pickup')}</small>
              <input
                value={pickup}
                maxLength={160}
                placeholder={t('act_trn_pickup_ph')}
                onChange={(e) => setPickup(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="drv-locate"
              onClick={locate}
              disabled={geo === 'asking'}
            >
              <Icon name="locate" size={18} />
              {geo === 'asking' ? t('act_trn_locating') : t('drv_locate')}
            </button>
          </div>
          {(geo === 'ok' && !flat) || geo === 'far' || geo === 'denied' ? (
            <p className="drv-hint" role="status">
              {t(
                geo === 'ok'
                  ? 'act_trn_loc_ok'
                  : geo === 'far'
                    ? 'act_trn_loc_far'
                    : 'act_trn_loc_denied',
              )}
            </p>
          ) : null}
        </section>
        {error ? (
          <p className="drv-err" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {/* the summary: a column beside the steps on a desktop, a bar on a phone */}
      <aside className="drv-bar" aria-live="polite">
        <div className="drv-sum-car">
          <span className="drv-sum-ph">
            {car.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={car.imageUrl} alt="" width={720} height={416} />
            ) : (
              <Icon name="car" size={28} />
            )}
          </span>
          <div>
            <small>{t('drv_sum_t')}</small>
            <b>{tr(car.name, locale)}</b>
          </div>
        </div>
        <dl className="drv-sum">
          {row(t('drv_sum_days'), daysText)}
          {row(t('drv_time'), time)}
          {row(t('drv_people'), String(people))}
          {car.pricing === 'hours'
            ? row(t('act_trn_duration'), t('act_trn_hours', { n: hire }))
            : null}
          {flat ? null : row(t('drv_sum_zone'), zoneLabel || null)}
        </dl>
        <div className="drv-foot">
          <div>
            <small className="drv-mini">
              {daysText ? `${daysText} · ` : ''}
              {tr(car.name, locale)}
            </small>
            <small className="drv-lbl">{t('drv_total')}</small>
            {price}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending || car.status !== 'active'}
            onClick={submit}
          >
            {pending ? t('drv_adding') : t('drv_book')}
            <Icon name="arrow" size={18} className="flip" />
          </button>
        </div>
        <p className="drv-sum-note">{t('drv_incl_note')}</p>
      </aside>
    </div>
  )
}
