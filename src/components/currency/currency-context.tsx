'use client'

/**
 * Visitor display currency.
 *
 * Decided on the server and applied before first paint (see the provider);
 * only an explicit switcher pick writes the `bt_cur_choice` cookie.
 */

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { BASE_CURRENCY } from '@/lib/currency/fx'
import { formatMoneyText } from '@/lib/currency/money-format'
import {
  CURRENCY_COOKIE,
  catalogPartsTotal,
  DEFAULT_DISPLAY_CURRENCY,
  formatCatalog,
  formatExact,
  isDisplayCurrency,
  type DisplayCurrency,
} from '@/lib/currency/shared'

type State = {
  currency: DisplayCurrency
  rates: Record<string, number>
  supported: readonly string[]
  setCurrency: (currency: DisplayCurrency) => void
}

const CurrencyContext = createContext<State>({
  currency: DEFAULT_DISPLAY_CURRENCY,
  rates: { [BASE_CURRENCY]: 1 },
  supported: [BASE_CURRENCY],
  setCurrency: () => {},
})

type Runtime = { get: () => string; set: (code: string) => void }
const runtime = (): Runtime | undefined => (window as unknown as { __btMoney?: Runtime }).__btMoney

const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const snapshot = () =>
  runtime()?.get() ?? document.documentElement.getAttribute('data-cur') ?? BASE_CURRENCY
const serverSnapshot = () => DEFAULT_DISPLAY_CURRENCY

/**
 * The visitor's display currency. Decided on the server (`src/proxy.ts`
 * sets the geo cookie; the switcher cookie wins) and applied to the HTML
 * before first paint by the inline runtime (`@/lib/currency/money-runtime`);
 * this provider only mirrors it for the switcher.
 */
export function CurrencyProvider({
  children,
  rates,
  supported,
}: {
  children: React.ReactNode
  rates: Record<string, number>
  supported: readonly string[]
}) {
  const currency = useSyncExternalStore(subscribe, snapshot, serverSnapshot)

  const setCurrency = useCallback(
    (next: DisplayCurrency) => {
      if (!isDisplayCurrency(next, supported)) return
      try {
        // Only here, on an explicit pick: never written automatically.
        document.cookie = `${CURRENCY_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
      } catch {
        // Cookies blocked: the choice lasts for this page only.
      }
      runtime()?.set(next)
      listeners.forEach((fn) => fn())
    },
    [supported],
  )

  const value = useMemo(
    () => ({ currency, rates, supported, setCurrency }),
    [currency, rates, supported, setCurrency],
  )
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
}

export function useDisplayCurrency(): State {
  return useContext(CurrencyContext)
}

/**
 * The visitor's amount next to a SAR charge (checkout), whole and rounded up. Empty
 * for SAR visitors. Rendered empty and filled by the runtime, so the markup
 * is identical on the server and the client.
 */
export function LocalPrice({
  minor,
  currency,
  className,
  parts,
}: {
  minor: number
  currency: string
  className?: string
  /** Unit × quantity rows, so it equals the prices shown on the way (see Money). */
  parts?: readonly (readonly [number, number])[]
}) {
  return (
    <small
      className={className ?? 'local-price muted'}
      style={{ display: 'block', fontWeight: 500 }}
    >
      <bdi
        data-money={minor}
        data-from={currency}
        data-money-mode="approx"
        data-money-parts={
          parts && parts.length > 0 ? parts.map(([u, q]) => `${u}*${q}`).join(',') : undefined
        }
        suppressHydrationWarning
      />
    </small>
  )
}

/**
 * A catalogue price — the primary price everywhere public. Rendered as SAR
 * (identical HTML for every visitor, cache-friendly); the inline runtime
 * shows it in the visitor's currency before first paint. Whole and rounded
 * up, never «≈» (owner, Dec 2026).
 *
 * `parts` (a total of unit × quantity rows): each unit is rounded up before
 * it is multiplied, so the total always matches the rows above it.
 */
export function Money({
  minor,
  currency,
  className,
  parts,
  exact = false,
}: {
  minor: number
  currency: string
  className?: string
  parts?: readonly (readonly [number, number])[]
  /** To the cent (taxes, fees), not rounded up like a catalogue price. */
  exact?: boolean
}) {
  const locale = useLocale()
  const sum = parts && parts.length > 0 ? catalogPartsTotal(parts, currency, BASE_CURRENCY) : null
  return (
    <bdi
      className={className}
      data-money={minor}
      data-from={currency}
      data-money-mode={exact ? 'exact' : undefined}
      data-money-parts={
        parts && parts.length > 0 ? parts.map(([u, q]) => `${u}*${q}`).join(',') : undefined
      }
      suppressHydrationWarning
    >
      {sum !== null
        ? formatMoneyText(sum, BASE_CURRENCY, locale, true)
        : exact
          ? formatExact(minor, currency, BASE_CURRENCY, locale)
          : formatCatalog(minor, currency, BASE_CURRENCY, locale)}
    </bdi>
  )
}

/** Compact <select> for the header / drawer. */
export function CurrencySwitcher({ className }: { className?: string }) {
  const t = useTranslations()
  const { currency, setCurrency, supported } = useDisplayCurrency()
  return (
    <label className={className ?? 'currency-switcher'} style={{ display: 'inline-flex' }}>
      <span className="sr-only">{t('cur_label')}</span>
      <select
        value={currency}
        onChange={(e) => {
          setCurrency(e.target.value)
        }}
        aria-label={t('cur_label')}
        dir="ltr"
        className="currency-select"
      >
        {(supported.includes(currency) ? supported : [...supported, currency]).map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </select>
    </label>
  )
}
