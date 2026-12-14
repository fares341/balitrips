/**
 * Paymob Pixel (owner, Dec 2026): card and Apple Pay paid on our own page.
 *
 * The Paymob adapter answers checkout with its Unified Checkout URL, which
 * already carries the public key and the intention's client secret. Our page
 * needs the same two values, so it is reached with the secret in its query
 * (no more exposed than in Paymob's own URL) and reads the public key from the
 * server environment. Pure: tested without a network.
 */

const SECRET = /^[a-z]{2,4}_csk_(?:live|test)_[A-Za-z0-9]{8,200}$/
const PUBLIC = /^[a-z]{2,4}_pk_(?:live|test)_[A-Za-z0-9]{8,200}$/

/** The client secret of a Paymob Unified Checkout URL, or null for any other URL. */
export function paymobClientSecret(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || !/(^|\.)paymob\.com$/.test(parsed.hostname)) return null
  if (!parsed.pathname.startsWith('/unifiedcheckout')) return null
  const secret = parsed.searchParams.get('clientSecret')
  return secret !== null && isClientSecret(secret) ? secret : null
}

export function isClientSecret(value: string): boolean {
  return SECRET.test(value)
}

export function isPublicKey(value: string): boolean {
  return PUBLIC.test(value)
}

/** Secret and key from the same Paymob region (`sau_csk_…` with `sau_pk_…`). */
export function sameRegion(publicKey: string, clientSecret: string): boolean {
  return publicKey.split('_', 1)[0] === clientSecret.split('_', 1)[0]
}

/** Paymob's own page for the same intention — Tamara, Madfu, or a fallback. */
export function unifiedCheckoutUrl(
  baseUrl: string,
  publicKey: string,
  clientSecret: string,
): string {
  const base = baseUrl.replace(/\/+$/, '')
  return (
    `${base}/unifiedcheckout/?publicKey=${encodeURIComponent(publicKey)}` +
    `&clientSecret=${encodeURIComponent(clientSecret)}`
  )
}
