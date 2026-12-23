import 'server-only'

import { readSetting, SETTING_DEFAULTS, type SectionsSetting } from '@/app/(admin)/_lib/settings'

import {
  resolveSectionStates,
  type SectionState,
  type SectionStates,
  type SiteSectionId,
} from './site-sections'

/**
 * The owner's section switches (Studio → أقسام الموقع). `driverOpen` and
 * `packagesOpen` are kept true only while that section is `open`, so the
 * older callers (booking actions, assistant, packages pages) agree with the
 * new three-state choice. On a read error the defaults apply — the driver
 * and packages stay closed: a section shown as coming soon by mistake costs
 * less than one sold by mistake.
 */
export async function readOpenSections(): Promise<SectionsSetting & { all: SectionStates }> {
  let stored: SectionsSetting
  try {
    stored = await readSetting('sections')
  } catch (error) {
    console.error('[content] could not read the open sections', error)
    stored = SETTING_DEFAULTS.sections
  }
  const all = resolveSectionStates(stored)
  return {
    ...stored,
    driverOpen: all.driver === 'open',
    packagesOpen: all.packages === 'open',
    all,
  }
}

export async function readSectionState(id: SiteSectionId): Promise<SectionState> {
  return (await readOpenSections()).all[id]
}
