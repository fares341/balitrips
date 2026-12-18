import { saveSectionOpen } from '../studio/config/actions'
import type { Translate } from '../_i18n'
import type { SectionName } from '../_lib/settings'

/**
 * The «قريبًا» switch of a public section (owner, 18 Dec 2026): one card at
 * the top of the section's Studio page, with its state and one button.
 */
export function SectionSwitch({
  section,
  open,
  t,
}: {
  section: SectionName
  open: boolean
  t: Translate
}) {
  return (
    <form action={saveSectionOpen} className={`a-card a-sec-switch${open ? ' on' : ''}`}>
      <input type="hidden" name="section" value={section} />
      <input type="hidden" name="open" value={open ? '' : 'on'} />
      <div>
        <h2>
          {t(`sec.${section}_t`)}{' '}
          <span className={`a-pill ${open ? 'good' : 'warn'}`}>
            {t(open ? 'sec.open' : 'sec.closed')}
          </span>
        </h2>
        <p className="a-muted">{t(`sec.${section}_hint`)}</p>
      </div>
      <button type="submit" className={`a-btn${open ? ' ghost' : ''}`}>
        {t(open ? 'sec.close_btn' : 'sec.open_btn')}
      </button>
    </form>
  )
}
