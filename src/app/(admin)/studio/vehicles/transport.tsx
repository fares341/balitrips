import { asc } from 'drizzle-orm'

import { db } from '@/db'
import { transportVehicles, type TransportVehicleRow } from '@/db/schema'
import { locales } from '@/i18n/config'
import { pick } from '@/lib/content/localize'
import {
  asPricing,
  carPriceMinor,
  DAY,
  HOURLY_OPTIONS,
  TRANSPORT_ZONES,
} from '@/lib/transport/price'

import { readSetting } from '../../_lib/settings'
import { getAdminI18n } from '../../_lib/i18n'
import { saveTransportCar, saveTransportSettings } from './transport-actions'

/** Minor → the number typed in the form ("125", "2250000"). */
const major = (minor: number | undefined | null) =>
  typeof minor === 'number' ? String(minor / 100).replace(/\.0+$/, '') : ''

/** A riyal price for the hint next to each cost. */
const riyal = (minor: number | null) =>
  minor === null ? '—' : `${(minor / 100).toLocaleString('en-US')} ر.س`

/**
 * «سيارات صفحة الفعالية» (owner, Dec 2026): the cars offered with a driver
 * on the activity page, what each costs Bali Trips per zone, its markup, and
 * the IDR rate. The traveller's price is shown next to every cost.
 */
export async function TransportSection({ lockPrices }: { lockPrices: boolean }) {
  const { t, locale } = await getAdminI18n()
  const [cars, setting] = await Promise.all([
    db.select().from(transportVehicles).orderBy(asc(transportVehicles.sortOrder)),
    readSetting('transport'),
  ])

  return (
    <section>
      <h2 className="a-vd-h" id="transport">
        {t('trn.title')}
      </h2>
      <p className="a-hint">{t('trn.hint')}</p>

      <form className="a-card a-row" action={saveTransportSettings}>
        <label className="a-check">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={setting.enabled}
            disabled={lockPrices}
          />{' '}
          {t('trn.enabled')}
        </label>
        <div className="a-field">
          <label htmlFor="idrPerSar">{t('trn.idr_rate')}</label>
          <input
            className="a-input"
            id="idrPerSar"
            name="idrPerSar"
            inputMode="decimal"
            dir="ltr"
            defaultValue={String(setting.idrPerSar)}
            disabled={lockPrices}
          />
          <span className="a-hint">{t('trn.idr_rate_hint')}</span>
        </div>
        <div className="a-actions">
          <button className="a-btn" type="submit" disabled={lockPrices}>
            {t('common.save')}
          </button>
        </div>
      </form>

      {cars.map((car) => (
        <CarForm
          key={car.id}
          car={car}
          idrPerSar={setting.idrPerSar}
          lockPrices={lockPrices}
          t={t}
          locale={locale}
        />
      ))}
      <details className="a-card">
        <summary>
          <b>{t('trn.add')}</b>
        </summary>
        <CarForm
          car={null}
          idrPerSar={setting.idrPerSar}
          lockPrices={lockPrices}
          t={t}
          locale={locale}
        />
      </details>
    </section>
  )
}

function CarForm({
  car,
  idrPerSar,
  lockPrices,
  t,
  locale,
}: {
  car: TransportVehicleRow | null
  idrPerSar: number
  lockPrices: boolean
  t: Awaited<ReturnType<typeof getAdminI18n>>['t']
  locale: Awaited<ReturnType<typeof getAdminI18n>>['locale']
}) {
  const id = car?.id ?? 'new'
  const pricing = asPricing(car?.pricing ?? 'day')
  const hours = pricing === 'hours' ? HOURLY_OPTIONS.map(Number) : [DAY]
  const costs = car?.costs ?? {}
  const sellRule = car
    ? { costs, costCurrency: car.costCurrency, markupPct: car.markupPct, pricing }
    : null
  return (
    <form className="a-day" action={saveTransportCar.bind(null, id)}>
      <div className="a-day-no" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        {car?.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a small Studio preview
          <img
            src={car.imageUrl}
            alt=""
            width={96}
            height={56}
            style={{ objectFit: 'contain', background: '#fff', borderRadius: 8 }}
          />
        ) : null}
        <b>{car ? pick(car.name, locale, car.key) : t('trn.add')}</b>
      </div>
      <div className="a-row">
        {locales.map((l) => (
          <div className="a-field" key={l}>
            <label htmlFor={`name_${l}_${id}`}>
              {t('trn.name')} ({l})
            </label>
            <input
              className="a-input"
              id={`name_${l}_${id}`}
              name={`name_${l}`}
              defaultValue={car?.name[l] ?? ''}
              dir={l === 'ar' ? 'rtl' : 'ltr'}
            />
          </div>
        ))}
      </div>
      <div className="a-row">
        <div className="a-field">
          <label htmlFor={`key_${id}`}>{t('trn.key')}</label>
          <input
            className="a-input"
            id={`key_${id}`}
            name="key"
            defaultValue={car?.key ?? ''}
            dir="ltr"
          />
        </div>
        <div className="a-field">
          <label htmlFor={`img_${id}`}>{t('trn.image')}</label>
          <input
            className="a-input"
            id={`img_${id}`}
            name="imageUrl"
            defaultValue={car?.imageUrl ?? ''}
            dir="ltr"
          />
        </div>
        <div className="a-field">
          <label htmlFor={`cap_${id}`}>{t('trn.capacity')}</label>
          <input
            className="a-input"
            id={`cap_${id}`}
            name="capacity"
            inputMode="numeric"
            defaultValue={String(car?.capacity ?? 4)}
          />
        </div>
        <div className="a-field">
          <label htmlFor={`sort_${id}`}>{t('common.order')}</label>
          <input
            className="a-input"
            id={`sort_${id}`}
            name="sortOrder"
            inputMode="numeric"
            defaultValue={String(car?.sortOrder ?? 0)}
          />
        </div>
      </div>
      <div className="a-row">
        <div className="a-field">
          <label htmlFor={`pricing_${id}`}>{t('trn.pricing')}</label>
          <select className="a-select" id={`pricing_${id}`} name="pricing" defaultValue={pricing}>
            <option value="day">{t('trn.pricing_day')}</option>
            <option value="hours">{t('trn.pricing_hours')}</option>
          </select>
        </div>
        <div className="a-field">
          <label htmlFor={`status_${id}`}>{t('trn.status')}</label>
          <select
            className="a-select"
            id={`status_${id}`}
            name="status"
            defaultValue={car?.status ?? 'active'}
          >
            <option value="active">{t('trn.status_active')}</option>
            <option value="soon">{t('trn.status_soon')}</option>
            <option value="hidden">{t('trn.status_hidden')}</option>
          </select>
        </div>
        <div className="a-field">
          <label htmlFor={`cur_${id}`}>{t('trn.cost_currency')}</label>
          <select
            className="a-select"
            id={`cur_${id}`}
            name="costCurrency"
            defaultValue={car?.costCurrency ?? 'SAR'}
            disabled={lockPrices}
          >
            <option value="SAR">SAR — ريال</option>
            <option value="IDR">IDR — روبية</option>
          </select>
        </div>
        <div className="a-field">
          <label htmlFor={`markup_${id}`}>{t('trn.markup')}</label>
          <input
            className="a-input"
            id={`markup_${id}`}
            name="markupPct"
            inputMode="decimal"
            dir="ltr"
            defaultValue={String(car?.markupPct ?? 10)}
            readOnly={lockPrices}
          />
        </div>
        <div className="a-field">
          <label htmlFor={`ot_${id}`}>{t('trn.overtime')}</label>
          <input
            className="a-input"
            id={`ot_${id}`}
            name="overtime"
            inputMode="decimal"
            dir="ltr"
            defaultValue={major(car?.overtimeCostMinor)}
            readOnly={lockPrices}
          />
        </div>
      </div>
      <label className="a-check">
        <input type="checkbox" name="luxury" defaultChecked={car?.luxury ?? false} />
        <span>{t('trn.luxury')}</span>
      </label>
      <p className="a-hint">
        {pricing === 'hours' ? t('trn.costs_hint_hours') : t('trn.costs_hint_day')}
      </p>
      <table className="a-table">
        <thead>
          <tr>
            <th>{t('trn.zone')}</th>
            {hours.map((h) => (
              <th key={h}>{h === DAY ? t('trn.pricing_day') : t('trn.hours_n', { n: h })}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {TRANSPORT_ZONES.map((zone) => (
            <tr key={zone.key}>
              <td>{pick(zone.label, locale)}</td>
              {hours.map((h) => {
                const sell = sellRule ? carPriceMinor(sellRule, zone.key, h, idrPerSar) : null
                return (
                  <td key={h}>
                    <input
                      className="a-input"
                      name={`cost_${zone.key}_${h}`}
                      inputMode="decimal"
                      dir="ltr"
                      style={{ maxWidth: 140 }}
                      defaultValue={major(costs[zone.key]?.[String(h)])}
                      readOnly={lockPrices}
                      aria-label={`${pick(zone.label, locale)} ${h}`}
                    />
                    <span className="a-hint" style={{ display: 'block' }}>
                      {t('trn.sell')}: {riyal(sell)}
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {lockPrices ? <p className="a-hint">{t('team.prices_locked')}</p> : null}
      <div className="a-actions">
        <button className="a-btn" type="submit">
          {t('common.save')}
        </button>
      </div>
    </form>
  )
}
