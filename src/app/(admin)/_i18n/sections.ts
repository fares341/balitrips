import type { Section } from './types'

/**
 * Studio strings — the «قريبًا» switch of the driver and packages pages
 * (`sec.*`, owner, 18 Dec 2026). en and ar must hold the same keys.
 */
const section: Section = {
  en: {
    'sec.driver_t': 'Private driver page on the site',
    'sec.packages_t': 'Packages on the site',
    'sec.open': 'Open for booking',
    'sec.closed': 'Coming soon (closed)',
    'sec.driver_hint':
      'Closed: the home card says «coming soon», the menu leaves the driver page out, the page says it is coming and no driver can be booked. Cars on activity pages are not affected.',
    'sec.packages_hint':
      'Closed: the home card says «coming soon», the menu leaves Packages out, every package page goes back to the packages page that says they are coming, and no package can be requested.',
    'sec.open_btn': 'Open now',
    'sec.close_btn': 'Close (coming soon)',
    'sec.ok_saved': 'Saved. The site is updated.',
  },
  ar: {
    'sec.driver_t': 'صفحة السائق الخاص في الموقع',
    'sec.packages_t': 'الباقات في الموقع',
    'sec.open': 'مفتوحة للحجز',
    'sec.closed': 'قريبًا (مقفولة)',
    'sec.driver_hint':
      'وهي مقفولة: كارت الرئيسية يظهر عليه «قريبًا»، ورابط صفحة السائق يختفي من القائمة، والصفحة نفسها تقول إنها قادمة قريبًا، ولا يمكن حجز سائق. سيارات صفحات الفعاليات لا تتأثر.',
    'sec.packages_hint':
      'وهي مقفولة: كارت الرئيسية يظهر عليه «قريبًا»، ورابط الباقات يختفي من القائمة، وأي صفحة باقة ترجع لصفحة الباقات التي تقول إنها قادمة قريبًا، ولا يمكن طلب أي باقة.',
    'sec.open_btn': 'افتحها الآن',
    'sec.close_btn': 'اقفلها (قريبًا)',
    'sec.ok_saved': 'تم الحفظ، والموقع اتحدّث.',
  },
}

export default section
