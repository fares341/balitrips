/**
 * Small duotone brand icons (owner, Dec 2026: «ايقونات بهوية البراند») — the
 * style of the activity page's «مع سائق» car: a forest line, a soft orange
 * fill and an orange accent dot. Used in the activities list and page.
 *
 * Decorative (`aria-hidden`). Colours follow the tokens and can be set per use
 * with `--bri-line`, `--bri-fill` and `--bri-accent`.
 */

export type BrandIconName = 'search' | 'filter' | 'pin' | 'clock' | 'spark' | 'check' | 'plus'

const LINE = 'var(--bri-line, var(--forest, #26552e))'
const FILL = 'var(--bri-fill, #ffe7c7)'
const ACCENT = 'var(--bri-accent, var(--orange, #ff9000))'

const stroke = {
  stroke: LINE,
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function shape(name: BrandIconName) {
  switch (name) {
    case 'search':
      return (
        <>
          <circle cx="10.6" cy="10.6" r="6.4" fill={FILL} {...stroke} />
          <path d="m15.4 15.4 4.6 4.6" fill="none" {...stroke} />
        </>
      )
    case 'filter':
      return (
        <>
          <path d="M4 7h16M4 12h16M4 17h16" fill="none" {...stroke} />
          <circle cx="9" cy="7" r="2.2" fill={ACCENT} stroke={LINE} strokeWidth={1.5} />
          <circle cx="15.5" cy="12" r="2.2" fill={FILL} stroke={LINE} strokeWidth={1.5} />
          <circle cx="8" cy="17" r="2.2" fill={FILL} stroke={LINE} strokeWidth={1.5} />
        </>
      )
    case 'pin':
      return (
        <>
          <path
            d="M12 21.5s-7-6-7-11.6a7 7 0 0 1 14 0c0 5.6-7 11.6-7 11.6Z"
            fill={FILL}
            {...stroke}
          />
          <circle cx="12" cy="9.8" r="2.6" fill={ACCENT} />
        </>
      )
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="8.6" fill={FILL} {...stroke} />
          <path d="M12 7.4V12l3 2" fill="none" {...stroke} />
          <circle cx="12" cy="12" r="1.3" fill={ACCENT} />
        </>
      )
    case 'spark':
      return (
        <path
          d="M12 2.8c.5 4.6 2.6 6.7 7.2 7.2-4.6.5-6.7 2.6-7.2 7.2-.5-4.6-2.6-6.7-7.2-7.2 4.6-.5 6.7-2.6 7.2-7.2Z"
          fill={ACCENT}
        />
      )
    case 'check':
      return (
        <>
          <circle cx="12" cy="12" r="10" fill="var(--bri-check-fill, #e3f1e4)" />
          <path
            d="m7.5 12.3 3 2.9 6-6.2"
            fill="none"
            stroke={LINE}
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )
    case 'plus':
      return <path d="M12 5.5v13M5.5 12h13" fill="none" {...stroke} strokeWidth={2.2} />
  }
}

export function BrandIcon({
  name,
  size = 18,
  className,
}: {
  name: BrandIconName
  size?: number
  className?: string
}) {
  return (
    <svg
      className={className ? `bri ${className}` : 'bri'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {shape(name)}
    </svg>
  )
}
