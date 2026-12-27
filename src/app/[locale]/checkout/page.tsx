/**
 * Checkout — v3 screens 16 / 16b.
 *
 * The page has a URL, so signing in mid-flow is a round trip that ends here:
 * the sign-in detour records where it came from (`?next=` and an httpOnly
 * cookie) and `mergeAnonymousCartOnSignIn` folds the trip built while signed
 * out into the account. A traveller may also continue as a guest when the
 * trip holds nothing that must live in an account.
 *
 * Server-rendered parts — the review of the lines and the order summary — are
 * handed to the client flow as ready-made nodes; the flow only steps between
 * them and posts the form. The total shown is the server's, recomputed from
 * the catalogue by `buildQuote`.
 *
 * Deliberate differences from the prototype: no card fields (payment happens
 * on the provider's secure page — card data never touches this site), no
 * order number before payment (one is allocated when the order is created, so
 * a retry can reuse it), and no bank-transfer radio (see the payment step).
 */

import { BUDGET_TIER_LABEL } from '@/lib/budget-tier'
import { isItineraryTier } from '@/lib/itineraries/tiers'
import { LocalPrice } from '@/components/currency/currency-context'
import { toChargeMinor } from '@/lib/currency/charge'
import { readSarPerUsd } from '@/lib/currency/fx-store'
import { randomUUID } from 'node:crypto'

import type { Metadata } from 'next'
import { getTranslations, setRequestLocale } from 'next-intl/server'

import { Breadcrumbs, formatPrice, LinkButton } from '@/components/bt'
import { CART_HREF, HOME_HREF } from '@/components/layout/routes'
import { TRIP_KIND_ICON } from '@/components/trip'
import { partsOf, PriceBreakdown } from '@/components/trip/price-breakdown'
import { Icon, Photo } from '@/components/ui'
import { db } from '@/db'
import { driverVehicles } from '@/db/schema'
import type { Locale } from '@/i18n/config'
import { isPlaceholderEmail } from '@/lib/auth/phone'
import type { VehicleClass } from '@/lib/booking-rules'
import { driverSuggestions } from '@/lib/booking/trip'
import { bookingsOpen } from '@/lib/bookings-open'
import {
  getCartWithTotals,
  getSessionUser,
  mergeAnonymousCartOnSignIn,
  type CartLineView,
  type CartView,
} from '@/lib/cart'
import { pick, pickOptional } from '@/lib/content/localize'
import { readSetting } from '@/app/(admin)/_lib/settings'
import { holdsVip, vipPlanOffer } from '@/lib/itineraries/queries'
import { needsAccount, tripIncludesVip } from '@/lib/packages/account'
import { phoneDefaults } from '@/lib/orders/contact'
import { FEATURES } from '@/lib/features'
import { adjustmentLabel, adjustmentSign } from '@/lib/finance/labels'

import { toLocale } from '../_seo-hreflang'
import { applyCouponAction } from './actions'
import { CheckoutFlow, type DriverOffer } from './checkout-flow'
import { VipUpsellButton } from './vip-upsell'
import { ACCOUNT_ONLY_KINDS } from './constants'
import { captureModeFor } from '@/lib/orders/capture'
import { bankTransferActive } from '@/lib/payments/bank-transfer'

import '@/styles/bt-trip.css'

/** Per-visitor and money-bearing: never cached, never prerendered. */
export const dynamic = 'force-dynamic'

type PageParams = Promise<{ locale: string }>

export async function generateMetadata({ params }: { params: PageParams }): Promise<Metadata> {
  const { locale: raw } = await params
  const t = await getTranslations({ locale: toLocale(raw) })
  return {
    title: t('co_page_t'),
    description: t('chk_sub'),
    robots: { index: false, follow: false },
  }
}

/** The fleet's day rates, for the driver suggestion shown before payment. */
async function loadDriverRates() {
  return db
    .select({
      vehicleClass: driverVehicles.vehicleClass,
      dayRateMinor: driverVehicles.dayRateMinor,
      currency: driverVehicles.currency,
      label: driverVehicles.label,
    })
    .from(driverVehicles)
}

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: PageParams
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { locale: raw } = await params
  // Phase 6: too many discount codes tried in a short time (see applyCouponAction).
  const couponParam = (await searchParams).coupon
  const couponLimited = couponParam === 'limited'
  // "Apply" pressed with nothing typed (audit L8).
  const couponEmpty = couponParam === 'empty'
  const locale = toLocale(raw)
  setRequestLocale(locale)

  const t = await getTranslations({ locale })
  const user = await getSessionUser()
  // Arriving straight after signing in is the normal path. Idempotent.
  if (user) await mergeAnonymousCartOnSignIn(user.id)
  const cart = await getCartWithTotals()

  const shell = (children: React.ReactNode) => (
    <main className="trip-page ck-page">
      <div className="wrap">
        <Breadcrumbs
          label={t('c_breadcrumb')}
          trail={[
            { label: t('c_home'), href: HOME_HREF },
            { label: t('ct2_title'), href: CART_HREF },
            { label: t('co_page_t') },
          ]}
        />
        <h1 className="h1 trip-h1 ck-h1">{t('co_page_t')}</h1>
        {children}
      </div>
    </main>
  )

  const notice = (
    icon: 'cal' | 'suitcase' | 'alert',
    title: string,
    text: string,
    action: React.ReactNode,
  ) =>
    shell(
      <section className="panel empty trip-empty">
        <span className="ill" aria-hidden="true">
          <Icon name={icon} size={36} />
        </span>
        <h2 className="h3">{title}</h2>
        <p className="muted" style={{ maxWidth: '46ch' }}>
          {text}
        </p>
        {action}
      </section>,
    )

  // Bookings closed: no flow, no idempotency key minted. Safe to read the
  // flag here — the route is force-dynamic.
  if (!bookingsOpen()) {
    return notice(
      'cal',
      t('bk_closed_t'),
      t('bk_closed_b'),
      <LinkButton href="/custom" variant="primary">
        {t('bk_closed_cta')}
      </LinkButton>,
    )
  }

  const lines = cart?.groups.flatMap((group) => group.lines) ?? []
  const payable = lines.filter((line) => line.lineTotalMinor !== null && line.lineTotalMinor > 0)
  if (cart === null || payable.length === 0) {
    // Nothing to charge. Say why and what to do next (audit H2): an empty
    // trip and a trip of saved places / unavailable items are different
    // situations, and neither is helped by a lone "back" button.
    const empty = lines.length === 0
    return notice(
      'suitcase',
      t(empty ? 'co_empty_t' : 'co_nothing_t'),
      t(empty ? 'co_empty_b' : 'co_nothing_b'),
      <div className="row" style={{ justifyContent: 'center' }}>
        <LinkButton href="/activities" variant="primary">
          {t('trip_browse_act')}
        </LinkButton>
        <LinkButton href="/itineraries" variant="ghost">
          {t('trip_ready_itin')}
        </LinkButton>
        {!empty && (
          <LinkButton href={CART_HREF} variant="ghost">
            {t('co_back_trip')}
          </LinkButton>
        )}
      </div>,
    )
  }
  if (!cart.ok) {
    return notice(
      'alert',
      t('co_blocked_t'),
      t('ct2_blocked'),
      <LinkButton href={CART_HREF} variant="forest">
        {t('co_back_trip')}
      </LinkButton>,
    )
  }

  // Exact SAR at checkout (what is charged), never a rounded or converted
  // figure — written the way the trip and every other page write it
  // ("200 ر.س.", "1,022.50 ر.س."), not "200.00" on this page alone.
  const money = (minor: number, currency: string) => formatPrice(minor, currency, locale)

  // The card is always debited in SAR (the base currency). Say so plainly,
  // with the visitor's own amount under it when they browse in another currency
  // (built from the same rows the trip showed, so it matches them).
  const chargeLabel = await (async () => {
    try {
      const sarPerUsd = await readSarPerUsd()
      const charge = toChargeMinor(cart.totalMinor, cart.currency, sarPerUsd)
      return money(charge.amountMinor, charge.currency)
    } catch {
      return money(cart.totalMinor, cart.currency)
    }
  })()
  const chargeNote = (
    <div className="ck-charge-note" data-testid="charge-note" role="note">
      <b>{t('pay_charge_sar', { amount: chargeLabel })}</b>
      <LocalPrice minor={cart.totalMinor} currency={cart.currency} parts={chargeParts(cart)} />
    </div>
  )
  const titleOf = (line: CartLineView) => {
    const name = pick(line.name, locale, '')
    return name === '' ? t(`ct2_grp_${line.kind}`) : name
  }
  const day = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${value}T00:00:00Z`))
  const when = (line: CartLineView): string => {
    if (line.travelDate === null) return t('co_digital')
    const end =
      line.endDate !== null && line.endDate !== line.travelDate ? ` – ${day(line.endDate)}` : ''
    return `${day(line.travelDate)}${end}`
  }
  // The aside says what was chosen, not only the day: the time and the
  // package were only shown on the review step (QA, 27 Dec).
  const chosen = (line: CartLineView): string => {
    if (line.travelDate === null) return when(line)
    const time = line.travelTime !== null ? ` · ${line.travelTime.slice(0, 5)}` : ''
    const pkg = line.breakdown?.find((part) => part.kind === 'package' && part.name !== null)
    const pkgName = pkg?.name ? pick(pkg.name, locale, '') : ''
    return `${when(line)}${time}${pkgName !== '' ? ` · ${pkgName}` : ''}`
  }

  // ---- Driver suggestion (activities but no driver) ----
  // None while the driver service is off (lib/features.ts).
  const rates: Awaited<ReturnType<typeof loadDriverRates>> = FEATURES.driver
    ? await loadDriverRates()
    : []
  const sameCurrency = rates.filter((rate) => rate.currency === cart.currency)
  const driverOffers: DriverOffer[] = driverSuggestions(
    lines,
    sameCurrency.map((rate) => ({ ...rate, vehicleClass: rate.vehicleClass as VehicleClass })),
  ).map((offer) => {
    const line = lines.find((l) => l.id === offer.itemId)
    const rate = sameCurrency.find((r) => r.vehicleClass === offer.vehicleClass)
    return {
      itemId: offer.itemId,
      activity: line ? titleOf(line) : '',
      vehicle: pick(rate?.label ?? null, locale, offer.vehicleClass),
      days: offer.days,
      price: money(offer.totalMinor, offer.currency),
    }
  })

  // ---- Contact defaults ----
  // The account's saved phone prefills the field, in its own country.
  const phone = phoneDefaults(user?.phone ?? null)
  const defaults = {
    name: user?.name ?? '',
    email: user === null || isPlaceholderEmail(user.email) ? '' : user.email,
    phoneCountry: phone.country,
    phone: phone.phone,
  }
  // Phase 3: a package that comes with an itinerary or VIP needs an account too.
  const guestAllowed = !(await needsAccount(lines, ACCOUNT_ONLY_KINDS))

  // Phase 3: "add VIP" — only when switched on in Studio, the trip has an
  // itinerary or activities, nothing in it already gives VIP, and the
  // traveller does not hold VIP. Unticked by default; a separate paid line.
  const vipSettings = await readSetting('vip')
  // «تحويل بنكي فقط» (owner, 18 Dec 2026): the button and methods say so.
  const bankTransfer = bankTransferActive(await readSetting('bankTransfer').catch(() => null))
  const vipUpsell =
    user !== null &&
    vipSettings.checkoutUpsell &&
    lines.some((line) =>
      ['itinerary', 'activity', 'activity_tier', 'package'].includes(line.kind),
    ) &&
    !(await tripIncludesVip(lines)) &&
    !(await holdsVip(user.id))
      ? await vipPlanOffer(
          vipSettings.upsellPlanId === '' ? null : vipSettings.upsellPlanId,
          user.id,
        )
      : null
  const vipOffer = vipUpsell !== null && vipUpsell.currency === cart.currency ? vipUpsell : null
  const words = {
    discount: (code: string) => t('adj_discount', { code }),
    serviceFee: t('adj_service_fee'),
    bookingFee: t('adj_booking_fee'),
    surcharge: t('adj_surcharge'),
    tax: t('adj_tax'),
    taxIncluded: t('adj_tax_included'),
  }

  const review = (
    <div className="stack ck-review">
      {vipOffer !== null && (
        <div className="ck-vip" role="note">
          <span>
            <b>{t('p3_upsell_t')}</b>
            <small className="muted">
              {t('p3_upsell_b', { price: money(vipOffer.priceMinor, vipOffer.currency) })}
            </small>
            {pickOptional(vipSettings.refundNote, locale) !== null && (
              <small className="muted">{pickOptional(vipSettings.refundNote, locale)}</small>
            )}
          </span>
          <VipUpsellButton planId={vipOffer.planId} label={t('p3_upsell_cta')} />
        </div>
      )}
      {lines.map((line) => (
        <div key={line.id} className="ck-line">
          <LineThumb line={line} locale={locale} />
          <div className="minw0" style={{ flex: 1 }}>
            <div className="ck-line-top">
              <b className="ck-line-name">{titleOf(line)}</b>
              <b className="price" dir="ltr">
                {line.lineTotalMinor === 0
                  ? t('trip_no_cost')
                  : money(line.lineTotalMinor ?? 0, line.currency ?? cart.currency)}
              </b>
            </div>
            <div className="card-meta">
              <span>{when(line)}</span>
              {line.travelTime !== null && (
                <span className="num" dir="ltr">
                  {line.travelTime.slice(0, 5)}
                </span>
              )}
              {(line.kind === 'activity' ? line.quantity : line.guests) !== null && (
                <span>
                  {t('trip_people_n', {
                    n: line.kind === 'activity' ? line.quantity : (line.guests ?? 1),
                  })}
                </span>
              )}
            </div>
            {line.children + line.infants > 0 && (
              <small className="muted">
                {t('trip_party_split', {
                  adults: (line.guests ?? line.quantity) - line.children - line.infants,
                  children: line.children,
                  infants: line.infants,
                })}
              </small>
            )}
            {line.devices !== null && (
              <small className="muted">{t('cart_plan_devices', { count: line.devices })}</small>
            )}
            {line.audience !== null && (
              <small className="muted">{t('it_aud_line', { audience: line.audience })}</small>
            )}
            {isItineraryTier(line.tier) && (
              <small className="muted">
                {t('it_tier_line', { tier: t(BUDGET_TIER_LABEL[line.tier]) })}
              </small>
            )}
            {line.coveredByName !== null && (
              <small className="ck-confirm ok">
                <Icon name="check" size={14} />{' '}
                {t('p3_covered_by', { name: pick(line.coveredByName, locale, '') })}
              </small>
            )}
            {line.creditMinor !== null && line.creditMinor > 0 && (
              <small className="ck-confirm ok">
                <Icon name="check" size={14} />{' '}
                {t('p3_credit', {
                  amount: money(line.creditMinor, line.currency ?? cart.currency),
                })}
              </small>
            )}
            {line.confirmation !== null && (
              <small className={line.confirmation.instant ? 'ck-confirm ok' : 'ck-confirm'}>
                <Icon name={line.confirmation.instant ? 'bolt' : 'clock'} size={14} />{' '}
                {line.confirmation.instant
                  ? t('act_confirm_instant')
                  : t('act_confirm_hours', { n: line.confirmation.hours })}
              </small>
            )}
            {line.breakdown !== null && line.breakdown.length > 0 && (
              <PriceBreakdown
                parts={line.breakdown}
                currency={line.currency ?? cart.currency}
                locale={locale}
              />
            )}
          </div>
        </div>
      ))}
    </div>
  )

  const summary = (
    <aside className="panel stack ck-sum" aria-labelledby="ck-sum-t">
      <h2 className="h3" id="ck-sum-t">
        {t('co_sum_t')}
      </h2>
      <div className="mini-items">
        {payable.map((line) => (
          <div key={line.id}>
            <LineThumb line={line} locale={locale} size={52} />
            <span className="minw0" style={{ flex: 1 }}>
              <b>{titleOf(line)}</b>
              <small className="muted">{chosen(line)}</small>
            </span>
            <b className="price" dir="ltr">
              {money(line.lineTotalMinor ?? 0, line.currency ?? cart.currency)}
            </b>
          </div>
        ))}
      </div>
      <div className="sum-row">
        <span>{t('co_subtotal')}</span>
        <span className="price" dir="ltr">
          {money(cart.subtotalMinor, cart.currency)}
        </span>
      </div>
      {cart.adjustments.map((line, index) => (
        <div
          key={`${line.kind}-${index}`}
          className={line.kind === 'discount' ? 'sum-row trip-discount' : 'sum-row'}
        >
          <span>{adjustmentLabel(line, locale, words)}</span>
          <span className="price" dir="ltr">
            {adjustmentSign(line)}
            {money(line.amountMinor, cart.currency)}
          </span>
        </div>
      ))}
      <div className="sum-total">
        <span>{t('co_final_total')}</span>
        <b className="price" dir="ltr">
          {money(cart.totalMinor, cart.currency)}
        </b>
      </div>
      {chargeNote}
      {/* Only for a visitor browsing in another currency: for a SAR visitor
          there is no conversion to explain (hidden by `html[data-cur]`). */}
      <small className="muted cur-foreign-only">{t('cur_checkout_note')}</small>
      <form action={applyCouponAction} className="ck-coupon stack" style={{ gap: 8 }}>
        <input type="hidden" name="locale" value={locale} />
        <label htmlFor="ck-coupon-code" className="muted" style={{ fontSize: 13 }}>
          {t('co_coupon_l')}
        </label>
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <input
            id="ck-coupon-code"
            name="code"
            className="input"
            dir="ltr"
            autoComplete="off"
            maxLength={40}
            defaultValue={cart.couponCode ?? ''}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button type="submit" name="intent" value="apply" className="btn btn-ghost">
            {t('co_coupon_apply')}
          </button>
          {cart.couponCode !== null && (
            <button type="submit" name="intent" value="remove" className="btn btn-ghost">
              {t('co_coupon_remove')}
            </button>
          )}
        </div>
        {cart.couponCode !== null && cart.couponError === null && (
          <small role="status" style={{ color: 'var(--palm, #2f6b3a)' }}>
            {t('co_coupon_ok', { code: cart.couponCode })}
          </small>
        )}
        {cart.couponCode !== null && cart.couponError !== null && (
          <small role="alert" className="err">
            {t(`co_coupon_err_${cart.couponError}`)}
          </small>
        )}
        {couponEmpty && cart.couponCode === null && (
          <small role="alert" className="err">
            {t('co_coupon_empty')}
          </small>
        )}
        {couponLimited && (
          <small role="alert" className="err">
            {t('co_coupon_rate_limited')}
          </small>
        )}
      </form>
    </aside>
  )

  return shell(
    <CheckoutFlow
      signedInAs={user === null ? null : (user.name ?? defaults.email ?? '')}
      userId={user?.id ?? null}
      guestAllowed={guestAllowed}
      defaults={defaults}
      hasDigital={lines.some((line) => ACCOUNT_ONLY_KINDS.includes(line.kind))}
      expectedTotalMinor={cart.totalMinor}
      totalLabel={chargeLabel}
      chargeNote={chargeNote}
      // New per render, so a double-click submits the same key and cannot
      // buy the trip twice, while a fresh visit gets a fresh one.
      idempotencyKey={randomUUID()}
      review={review}
      summary={summary}
      driverOffers={driverOffers}
      authorizeOnly={!bankTransfer && captureModeFor(lines.map((line) => line.kind)) === 'manual'}
      bankTransfer={bankTransfer}
    />,
  )
}

function LineThumb({
  line,
  locale,
  size = 72,
}: {
  line: CartLineView
  locale: Locale
  size?: number
}) {
  if (line.imageUrl === null) {
    return (
      <span className="ck-thumb" style={{ width: size, height: size }} aria-hidden="true">
        <Icon name={TRIP_KIND_ICON[line.kind]} size={Math.round(size / 2.6)} />
      </span>
    )
  }
  return (
    <Photo
      src={line.imageUrl}
      alt={pick(line.imageAlt, locale, '')}
      width={size}
      height={size}
      radius={12}
      style={{ width: size, height: size, flexShrink: 0 }}
    />
  )
}

/**
 * The visitor-currency rows behind the charge: each activity line as its
 * priced rows (list unit × qty), any other line whole. None when a discount,
 * fee or tax sits between the rows and the charge.
 */
function chargeParts(cart: CartView): [number, number][] | undefined {
  if (cart.adjustments.length > 0) return undefined
  const lines = cart.groups.flatMap((group) => group.lines)
  const out: [number, number][] = []
  let sum = 0
  for (const line of lines) {
    const total = line.lineTotalMinor ?? 0
    if (total <= 0) continue
    sum += total
    const rows =
      line.breakdown && line.breakdown.reduce((s, p) => s + p.totalMinor, 0) === total
        ? partsOf(line.breakdown)
        : undefined
    if (rows) out.push(...rows)
    else out.push([total, 1])
  }
  return sum === cart.totalMinor && out.length > 0 ? out : undefined
}
