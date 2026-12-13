/**
 * Capture mode — pure.
 *
 * Dec 2026 (owner): every order is charged at checkout. The supplier's
 * confirmation is an internal step and never holds the customer's payment.
 *
 * Before that — pay only after the supplier confirms (client, Oct 2026):
 *
 * An order with anything a supplier must run (activities, packages, drivers)
 * is only AUTHORISED at checkout: the card is held, not charged. Staff
 * confirm with the supplier and capture it from Studio; a refusal, or six
 * days without confirmation, releases the hold and nothing is charged.
 * Digital products (itineraries, VIP plans, custom plans) are charged at once.
 *
 * Stripe keeps a card authorisation for about 7 days, which is why the
 * sweep releases at 6: a capture after expiry would fail.
 */

import { isDigitalKind } from './booking-status'

export const CAPTURE_MODES = ['automatic', 'manual'] as const
export type CaptureMode = (typeof CAPTURE_MODES)[number]

/** Days an authorisation may wait for the supplier before it is released. */
export const AUTHORIZATION_DAYS = 6

/** Line kinds that carry no service (price adjustments). */
const NON_SERVICE = new Set(['discount', 'fee', 'tax'])

export function captureModeFor(kinds: readonly string[]): CaptureMode {
  // Owner, 13 Dec 2026: the customer pays at once for everything; confirming
  // with the supplier is between Bali Trips and the supplier. `manual` stays
  // in the type for orders already authorised under the old rule.
  void kinds
  return 'automatic'
}

/** The pre-Dec-2026 rule (authorise until the supplier confirms), kept for reference and tests. */
export function legacyCaptureModeFor(kinds: readonly string[]): CaptureMode {
  return kinds.some((kind) => !NON_SERVICE.has(kind) && !isDigitalKind(kind))
    ? 'manual'
    : 'automatic'
}

/** Has an authorisation waited too long for the supplier? */
export function authorizationExpired(
  authorizedAt: Date,
  now: Date,
  days: number = AUTHORIZATION_DAYS,
): boolean {
  return now.getTime() - authorizedAt.getTime() >= days * 24 * 60 * 60 * 1000
}
