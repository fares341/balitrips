/**
 * «Get directions» to the place itself, not a spot next to it (owner, 3 Dec
 * 2026). Best first:
 *
 *  1. the owner's own Google Maps list entry (its CID): opens that exact
 *     business on Google Maps, Directions one tap away;
 *  2. a usable Google Places match: directions to that place ID;
 *  3. the coordinates.
 */

const CID = /^\d{1,24}$/
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/

export interface DirectionsTarget {
  lat: number
  lon: number
  /** Google Maps CID from the owner's list (`map_places.google_maps_cid`). */
  googleCid?: string | null
  /** Places API ID, only when the match is usable (auto / confirmed). */
  googlePlaceId?: string | null
}

export function directionsUrl(target: DirectionsTarget): string {
  const cid = target.googleCid?.trim() ?? ''
  if (CID.test(cid)) return `https://maps.google.com/?cid=${cid}`
  const destination = `${target.lat},${target.lon}`
  const placeId = target.googlePlaceId?.trim() ?? ''
  if (PLACE_ID.test(placeId))
    return `https://www.google.com/maps/dir/?api=1&destination=${destination}&destination_place_id=${encodeURIComponent(placeId)}`
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`
}
