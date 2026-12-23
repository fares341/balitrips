/**
 * Latin digits in the map's Arabic counts. Safari writes `#` in an «ar» plural
 * with Arabic-Indic digits (٣٠) where every other browser, and every price on
 * the site, shows 30. Each `#` becomes an explicit number with the `latn`
 * format (see `request.ts`).
 */
export const LATIN_DIGITS = { numberingSystem: 'latn' } as const

const PLURAL = /\{\s*(\w+)\s*,\s*plural\s*,/

export function latinPluralDigits(message: string): string {
  const name = PLURAL.exec(message)?.[1]
  // One plural per message only: with two, `#` would need its own argument.
  if (name === undefined || message.split(/,\s*plural\s*,/).length !== 2) return message
  return message.replaceAll('#', `{${name}, number, latn}`)
}

/** Applies it to the map's own strings (`mx…`). */
export function withLatinMapDigits<T extends Record<string, unknown>>(messages: T): T {
  const out: Record<string, unknown> = { ...messages }
  for (const [key, value] of Object.entries(messages)) {
    if (/^mx\d?_/.test(key) && typeof value === 'string') out[key] = latinPluralDigits(value)
  }
  return out as T
}
