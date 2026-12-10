import type { Metadata, Viewport } from 'next'

import { fontVariables } from '@/styles/fonts'

import './partner.css'

/**
 * Isnad (owner, Dec 2026): pages for the companies, drivers and
 * photographers who run our bookings. A third root layout, outside
 * `[locale]` and the site chrome: a supplier opens one from WhatsApp or
 * e-mail, with no account. English or Indonesian (the supplier's language).
 */
export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata: Metadata = {
  title: { default: 'Bali Trips partners', template: '%s · Bali Trips' },
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1b3f22' }

export default function PartnerRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body className="pt-body">
        <header className="pt-top">
          <span className="pt-logo">
            Bali<b>Trips</b>
          </span>
          <span className="pt-tag">Partners</span>
        </header>
        <main className="pt-main">{children}</main>
      </body>
    </html>
  )
}
