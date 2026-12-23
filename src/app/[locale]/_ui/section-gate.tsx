import type { ReactNode } from 'react'

import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { LinkButton } from '@/components/bt'
import { Icon } from '@/components/ui'
import { readSectionState } from '@/lib/content/open-sections'
import { SITE_SECTIONS, type SiteSectionId } from '@/lib/content/site-sections'

import '@/styles/bt-section-soon.css'

/**
 * Wraps a public section's pages (its `layout.tsx`) with the owner's choice
 * in Studio → أقسام الموقع (23 Dec 2026): open shows the pages, hidden answers
 * 404 and «قريبًا» shows a coming-soon page instead of the content.
 *
 * `ownSoonPage`: the section's page already shows its own «قريبًا» state
 * (driver, packages), so only `hidden` is handled here.
 */
export async function SectionGate({
  section,
  ownSoonPage = false,
  children,
}: {
  section: SiteSectionId
  ownSoonPage?: boolean
  children: ReactNode
}) {
  const state = await readSectionState(section)
  if (state === 'hidden') notFound()
  if (state === 'open' || ownSoonPage) return <>{children}</>
  return <ComingSoon section={section} />
}

async function ComingSoon({ section }: { section: SiteSectionId }) {
  const t = await getTranslations()
  const def = SITE_SECTIONS.find((one) => one.id === section)
  const name = def ? t(def.nameKey) : ''

  return (
    <main className="nf sec-soon">
      <div className="arc" aria-hidden="true" />
      <div className="stack nf-in" role="status">
        <span className="sec-soon-pill">
          <Icon name="clock" size={16} />
          {t('hv6_guide_soon')}
        </span>
        <h1 className="h2">{name}</h1>
        <p className="muted">{t('sec_soon_body')}</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <LinkButton href="/">{t('nf4_home')}</LinkButton>
          <LinkButton href="/services" variant="ghost">
            {t('navr_services')}
          </LinkButton>
        </div>
      </div>
    </main>
  )
}
