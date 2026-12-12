import type { Locale } from '@/i18n/config'

/** «SA» → «السعودية» / "Saudi Arabia"; anything that is not a region code is kept as typed. */
export function countryName(value: string, locale: Locale): string {
  const code = value.trim()
  if (!/^[A-Za-z]{2}$/.test(code)) return code
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}
