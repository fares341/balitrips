import 'server-only'

import { readSetting, SETTING_DEFAULTS, type SectionsSetting } from '@/app/(admin)/_lib/settings'

/**
 * Which «قريبًا» sections the owner has opened (owner, 18 Dec 2026: the
 * private driver and the packages). On a read error both stay closed — a
 * section shown as coming soon by mistake costs less than one sold by mistake.
 */
export async function readOpenSections(): Promise<SectionsSetting> {
  try {
    return await readSetting('sections')
  } catch (error) {
    console.error('[content] could not read the open sections', error)
    return SETTING_DEFAULTS.sections
  }
}
