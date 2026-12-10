/**
 * Private links for suppliers — no account, no password (owner, Dec 2026).
 *
 *   booking link   /partner/b/<line>.<mac>   one booking line
 *   supplier link  /partner/s/<supplier>.<mac>   all of a supplier's bookings
 *
 * `mac` is an HMAC-SHA256 (truncated to 128 bits) of the line or supplier id
 * WITH the supplier and its `portal_version`. So a line handed to another
 * supplier (a decline, a backup, staff) stops opening for the first one, and
 * bumping the version in Studio retires every link a supplier holds.
 * Secret: PARTNER_LINK_SECRET, else BETTER_AUTH_SECRET.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

function secret(): string {
  const value = process.env.PARTNER_LINK_SECRET || process.env.BETTER_AUTH_SECRET || ''
  if (value.length < 16) throw new Error('PARTNER_LINK_SECRET (or BETTER_AUTH_SECRET) is not set')
  return value
}

const UUID = /^[0-9a-f]{32}$/

function compact(id: string): string {
  return id.replace(/-/g, '').toLowerCase()
}

function expand(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function mac(text: string, key = secret()): string {
  return createHmac('sha256', key).update(text).digest().subarray(0, 16).toString('base64url')
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function lineToken(lineId: string, supplierId: string, version: number): string {
  return `${compact(lineId)}.${mac(`line:${lineId}:${supplierId}:${version}`)}`
}

export function supplierToken(supplierId: string, version: number): string {
  return `${compact(supplierId)}.${mac(`supplier:${supplierId}:${version}`)}`
}

/** The id a token names, before its MAC is checked against the database. */
export function tokenId(token: string): string | null {
  const [hex, sig] = token.split('.', 2)
  if (!hex || !sig || !UUID.test(hex) || !/^[\w-]{20,24}$/.test(sig)) return null
  return expand(hex)
}

export function lineTokenValid(
  token: string,
  lineId: string,
  supplierId: string,
  version: number,
): boolean {
  return same(token, lineToken(lineId, supplierId, version))
}

export function supplierTokenValid(token: string, supplierId: string, version: number): boolean {
  return same(token, supplierToken(supplierId, version))
}
