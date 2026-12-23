import type { ReactNode } from 'react'

import { SectionGate } from '../../_ui/section-gate'

/** Studio → أقسام الموقع: open / «قريبًا» / hidden (owner, 23 Dec 2026). */
export default function Layout({ children }: { children: ReactNode }) {
  return <SectionGate section="activities">{children}</SectionGate>
}
