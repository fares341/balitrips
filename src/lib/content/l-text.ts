/**
 * Helpers for one-time data jobs that edit stored copy. Activity and package
 * text is kept as `{ ar, en, id }` objects, alone or inside arrays and other
 * objects; these walk any such JSON value and leave everything else as it is.
 */

export type Lang = 'ar' | 'en' | 'id'
export type Rules = Partial<Record<Lang, readonly (readonly [string | RegExp, string])[]>>

const LANGS: readonly Lang[] = ['ar', 'en', 'id']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** True for a `{ ar?, en?, id? }` text object (at least one language string). */
export function isLText(value: unknown): value is Partial<Record<Lang, string>> {
  return isRecord(value) && LANGS.some((lang) => typeof value[lang] === 'string')
}

function applyRules(text: string, rules: Rules[Lang]): string {
  let out = text
  for (const [from, to] of rules ?? []) {
    out =
      typeof from === 'string'
        ? out.split(from).join(to)
        : out.replace(
            new RegExp(from.source, from.flags.includes('g') ? from.flags : from.flags + 'g'),
            to,
          )
  }
  return out
}

/** Replaces text in every language string of `value`, rules applied in order. */
export function replaceInL<T>(value: T, rules: Rules): T {
  if (Array.isArray(value)) return value.map((item) => replaceInL(item, rules)) as T
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  const text = isLText(value)
  for (const [key, item] of Object.entries(value)) {
    out[key] =
      text && LANGS.includes(key as Lang) && typeof item === 'string'
        ? applyRules(item, rules[key as Lang])
        : replaceInL(item, rules)
  }
  return out as T
}

/** Drops the text items of a list whose text in any language matches `test`. */
export function dropFromList<T>(value: T, test: RegExp): T {
  if (!Array.isArray(value)) return value
  return value.filter((item) => {
    if (typeof item === 'string') return !test.test(item)
    if (!isLText(item)) return true
    return !LANGS.some((lang) => typeof item[lang] === 'string' && test.test(item[lang] as string))
  }) as T
}

/** Replaces the text items of a list that match `test` (any language). */
export function replaceInList<T>(value: T, test: RegExp, next: Partial<Record<Lang, string>>): T {
  if (!Array.isArray(value)) return value
  return value.map((item) => {
    const hit =
      typeof item === 'string'
        ? test.test(item)
        : isLText(item) &&
          LANGS.some((lang) => typeof item[lang] === 'string' && test.test(item[lang] as string))
    return hit ? { ...next } : item
  }) as T
}

/** Stable JSON for "did this change?" checks. */
export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
