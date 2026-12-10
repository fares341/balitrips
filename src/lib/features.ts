/**
 * Feature flags for the public website — one switch per postponed service.
 *
 * `driver`: the private driver service was taken off the public site by the
 * client (design package v3.2, `BT.FEAT.driver = false` in bt.js). While it is
 * `false`:
 *  - no menu, footer, home, services, map, booking, checkout, My Trip, FAQ,
 *    policy or package link/line mentions or sells a driver;
 *  - `/driver` answers 404;
 *  - the server refuses to add a driver line (booking box, checkout
 *    suggestion, assistant), so pricing and quotes simply have no driver line.
 * The page, the fleet data and the pricing code stay in place; the Studio
 * still shows and manages the fleet. To bring the service back, set it to
 * `true` (nothing else to change).
 */
/**
 * `shopping`: the «Shopping in Bali» page and its home card, hidden by the
 * owner (Nov 2026). While `false` the home card and sitemap entry are gone and
 * `/shopping` answers 404. Set to `true` to bring it back.
 */
/**
 * `driverPage`: the new private-driver page (owner, 10 Dec 2026), booked as
 * the hidden `bali-private-driver` activity with a car from Studio →
 * Transport (lib/driver). It opens `/driver` and its menu, home and sitemap
 * links only; the old per-day driver add-on stays behind `driver`.
 */
export type FeatureName = 'driver' | 'shopping' | 'driverPage'

// Typed as plain booleans (not literals) so flipping a value never changes
// how TypeScript narrows the code behind it.
export const FEATURES: Readonly<Record<FeatureName, boolean>> = {
  driver: false,
  shopping: false,
  driverPage: true,
}

export function isFeatureOn(name: FeatureName): boolean {
  return FEATURES[name]
}
