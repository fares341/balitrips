import Link from 'next/link'

import { Logo } from '@/components/ui/logo'

import { translator } from '../_i18n'
import { adminHref } from '../_lib/admin-path'
import { canOpen } from '../_lib/route-access'
import { setAdminLocale } from '../_lib/i18n-actions'
import type { AdminSession, TwoFactorGate } from '../_lib/session'
import { SECURITY_PATH } from '../_lib/session'
import { uiI18n } from './i18n-server'
import { CommandPalette, type PaletteEntry } from './command-palette'
import { adminBasePath } from '../_lib/admin-path'
import { HelpButton } from './help-panel'
import { UnsavedGuard } from './studio-ux'
import { Icon } from './icons'
import { NAV_GROUPS, paletteEntries } from './nav'
import { SideFrame, SideNav, type SideNavGroup } from './side-nav'

/**
 * The admin frame: sidebar (a drawer on phones), identity, language switch,
 * and the slot everything renders into.
 */
export async function Shell({
  session,
  twoFactor,
  children,
}: {
  session: AdminSession
  twoFactor: TwoFactorGate
  children: React.ReactNode
}) {
  const { t, locale } = await uiI18n()
  const otherLocale = locale === 'ar' ? 'en' : 'ar'

  // A link is shown exactly when the page behind it opens for this role.
  const groups: SideNavGroup[] = NAV_GROUPS.map((group) => ({
    id: group.id,
    title: t(group.titleKey),
    items: group.items
      .filter((item) => canOpen(session.role, item.path))
      .map((item) => ({
        href: adminHref(item.path),
        label: t(item.labelKey),
        exact: item.exact ?? false,
        icon: item.icon,
      })),
  })).filter((group) => group.items.length > 0)

  // ⌘K: every screen this role may open, searchable in Arabic and English.
  const ar = translator('ar')
  const en = translator('en')
  const palette: PaletteEntry[] = paletteEntries()
    .filter((entry) => canOpen(session.role, entry.path))
    .map((entry) => ({
      href: adminHref(entry.path),
      label: t(entry.labelKey),
      group: t(entry.groupKey),
      search: `${ar(entry.labelKey)} ${en(entry.labelKey)} ${ar(entry.groupKey)} ${en(entry.groupKey)}`,
    }))

  const brand = (
    <>
      {/* The real Bali Trips logo (owner, 23 Dec 2026), the light wordmark
          made for forest backgrounds, instead of a plain «B». */}
      <Logo variant="light" height={34} alt={t('shell.brand')} priority className="a-brand-logo" />
      <span className="a-brand-text">
        <small>{t('shell.studio')}</small>
      </span>
    </>
  )

  // Arabic Studio: every date field carries a format hint (CSS reads it from
  // this variable, see admin.css `.a-field:has(input[type='date'])`), because
  // the browser's own date box follows the device language, not the Studio's.
  const dateHint =
    locale === 'ar'
      ? t('form.date_hint', {
          example: new Intl.DateTimeFormat('ar-u-nu-latn', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Asia/Makassar',
          }).format(new Date()),
        })
      : null

  return (
    <div
      className="a-shell"
      style={
        dateHint
          ? ({ '--a-date-hint': JSON.stringify(dateHint) } as React.CSSProperties)
          : undefined
      }
    >
      <a className="a-skip" href="#a-content">
        {t('shell.skip_to_content')}
      </a>

      <SideFrame brand={brand} menuLabel={t('shell.menu')} closeLabel={t('shell.close_menu')}>
        <CommandPalette
          entries={palette}
          labels={{
            open: t('palette.open'),
            placeholder: t('palette.placeholder'),
            empty: t('palette.empty'),
            hint: t('palette.hint'),
          }}
        />
        <SideNav
          groups={groups}
          ariaLabel={t('nav.aria')}
          storageKey={`studio.nav.${session.userId}`}
        />

        <div className="a-side-foot">
          <form action={setAdminLocale} className="a-lang">
            <input type="hidden" name="locale" value={otherLocale} />
            <button
              type="submit"
              className="a-lang-btn"
              lang={otherLocale}
              title={t('shell.switch_language')}
            >
              <Icon name="globe" size={18} />
              <span>{t('shell.lang_other')}</span>
            </button>
          </form>

          <div className="a-me">
            <span className="a-me-avatar" aria-hidden="true">
              {(session.name ?? session.email).trim().charAt(0).toUpperCase()}
            </span>
            <span className="a-me-text">
              <b>{session.name ?? session.email}</b>
              <span>{t(`shell.role_${session.role}`)}</span>
            </span>
          </div>
        </div>
      </SideFrame>

      {/*
        The banner appears only while there is something to do about it —
        the account has not enrolled, or this session has not answered the
        challenge. A warning that cannot be cleared trains people to ignore
        warnings, so once the second factor is satisfied this disappears
        entirely.
      */}
      <main className="a-main" id="a-content" tabIndex={-1}>
        {twoFactor === 'satisfied' ? null : (
          <div className="a-flash warn" role="status">
            <Icon name="lock" size={20} />
            <span>
              {twoFactor === 'enrol' ? t('shell.twofa_enrol') : t('shell.twofa_challenge')}{' '}
              <Link href={adminHref(SECURITY_PATH)}>
                {twoFactor === 'enrol'
                  ? t('shell.twofa_enrol_link')
                  : t('shell.twofa_challenge_link')}
              </Link>
            </span>
          </div>
        )}
        {children}
        <UnsavedGuard />
        <HelpButton base={adminBasePath()} />
      </main>
    </div>
  )
}

/** Page title block, with an optional action cluster on the trailing side. */
export function PageHead({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <header className="a-head">
      <div className="a-head-text">
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="a-actions">{actions}</div> : null}
    </header>
  )
}
