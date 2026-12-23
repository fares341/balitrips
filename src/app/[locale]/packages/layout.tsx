import type { ReactNode } from 'react'

import { SectionGate } from '../_ui/section-gate'

/** Studio → أقسام الموقع: open / «قريبًا» / hidden (owner, 23 Dec 2026). The page shows its own «قريبًا» state; this layout only hides it. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <SectionGate section="packages" ownSoonPage>
      {children}
    </SectionGate>
  )
}
