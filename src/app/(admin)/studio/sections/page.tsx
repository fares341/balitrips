import {
  SECTION_STATES,
  SITE_SECTIONS,
  resolveSectionStates,
  type SectionState,
} from '@/lib/content/site-sections'

import { getAdminI18n } from '../../_lib/i18n'
import { readSetting } from '../../_lib/settings'
import { requireCapability } from '../../_lib/session'
import { Flash } from '../../_ui/flash'
import { PageHead } from '../../_ui/shell'
import { saveSiteSections } from '../config/actions'

export const dynamic = 'force-dynamic'

const PILL: Record<SectionState, string> = { open: 'good', soon: 'warn', hidden: 'neutral' }

/**
 * «أقسام الموقع» (owner, 23 Dec 2026): one place to choose, for every public
 * section, whether it works (شغّال), shows «قريبًا», or is hidden from the
 * whole site. One save for all of them.
 */
export default async function SiteSectionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireCapability('config.write')
  const { t } = await getAdminI18n()
  const params = await searchParams
  const states = resolveSectionStates(await readSetting('sections'))

  return (
    <>
      <PageHead
        title={t('ss.title')}
        description={t('ss.description')}
        actions={
          <a className="a-btn ghost" href="/" target="_blank" rel="noreferrer">
            {t('ss.view_site')}
          </a>
        }
      />
      <Flash searchParams={params} />

      <div className="a-card a-ss-legend">
        {SECTION_STATES.map((state) => (
          <p key={state}>
            <span className={`a-pill ${PILL[state]}`}>{t(`ss.state_${state}`)}</span>{' '}
            <span className="a-muted">{t(`ss.state_${state}_hint`)}</span>
          </p>
        ))}
      </div>

      <form action={saveSiteSections} className="a-card a-ss-form">
        <ul className="a-ss-list" role="list">
          {SITE_SECTIONS.map((section) => {
            const current = states[section.id]
            return (
              <li key={section.id} className="a-ss-row">
                <div className="a-ss-name">
                  <strong>{t(`ss.name_${section.id}`)}</strong>
                  <a
                    className="a-muted"
                    href={section.href}
                    target="_blank"
                    rel="noreferrer"
                    dir="ltr"
                  >
                    {section.href}
                  </a>
                </div>
                <fieldset className="a-ss-seg">
                  <legend className="a-visually-hidden">{t(`ss.name_${section.id}`)}</legend>
                  {SECTION_STATES.map((state) => (
                    <label key={state} className={`a-ss-opt is-${state}`}>
                      <input
                        type="radio"
                        name={`state__${section.id}`}
                        value={state}
                        defaultChecked={current === state}
                      />
                      <span>{t(`ss.state_${state}`)}</span>
                    </label>
                  ))}
                </fieldset>
              </li>
            )
          })}
        </ul>
        <div className="a-ss-actions">
          <button type="submit" className="a-btn">
            {t('ss.save')}
          </button>
        </div>
      </form>
    </>
  )
}
