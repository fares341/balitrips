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
    'ss.title': 'Site sections',
    'ss.description':
      'Choose for every section of the public site whether it works, shows «coming soon», or is hidden from the whole site.',
    'ss.view_site': 'View site',
    'ss.state_open': 'On',
    'ss.state_soon': 'Coming soon',
    'ss.state_hidden': 'Hidden',
    'ss.state_open_hint': 'The section works as usual.',
    'ss.state_soon_hint':
      'It leaves the menu, footer and sitemap, its home and services cards say «coming soon» and are not links, and its page says it is coming. Nothing can be booked.',
    'ss.state_hidden_hint':
      'Gone from the whole site: no link, no card, and its page does not open (page not found).',
    'ss.save': 'Save',
    'ss.ok_saved': 'Saved. The site is updated.',
    'ss.name_map': 'Interactive map',
    'ss.name_activities': 'Activities (list page)',
    'ss.name_events': 'Events',
    'ss.name_itineraries': 'Tourist itineraries',
    'ss.name_plans': 'Map plans',
    'ss.name_packages': 'Packages',
    'ss.name_driver': 'Private driver',
    'ss.name_photographer': 'Photographer',
    'ss.name_custom': 'Custom trip',
    'ss.name_explore': 'Explore Bali (regions)',
    'ss.name_nusaPenida': 'Nusa Penida',
    'ss.name_shopping': 'Shopping in Bali',
    'ss.name_reviews': 'Reviews',
    'ss.name_blog': 'Articles (blog)',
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
    'ss.title': 'أقسام الموقع',
    'ss.description': 'اختار لكل قسم في الموقع: شغّال، أو «قريبًا»، أو مخفي من الموقع كله.',
    'ss.view_site': 'عرض الموقع',
    'ss.state_open': 'شغّال',
    'ss.state_soon': 'قريبًا',
    'ss.state_hidden': 'مخفي',
    'ss.state_open_hint': 'القسم يشتغل عادي.',
    'ss.state_soon_hint':
      'يختفي من القائمة والفوتر وخريطة الموقع، وكارته في الرئيسية وصفحة الخدمات يظهر عليه «قريبًا» ومش بيفتح، وصفحته تقول إنه قادم قريبًا. مفيش حجز.',
    'ss.state_hidden_hint':
      'يختفي من الموقع كله: لا رابط ولا كارت، وصفحته مش بتفتح (صفحة غير موجودة).',
    'ss.save': 'حفظ',
    'ss.ok_saved': 'تم الحفظ، والموقع اتحدّث.',
    'ss.name_map': 'الخريطة التفاعلية',
    'ss.name_activities': 'الفعاليات (صفحة القائمة)',
    'ss.name_events': 'الفعاليات والأحداث',
    'ss.name_itineraries': 'الجداول السياحية',
    'ss.name_plans': 'باقات الخريطة',
    'ss.name_packages': 'الباقات',
    'ss.name_driver': 'السائق الخاص',
    'ss.name_photographer': 'المصوّر',
    'ss.name_custom': 'رحلة مخصصة',
    'ss.name_explore': 'استكشف بالي (المناطق)',
    'ss.name_nusaPenida': 'نوسا بينيدا',
    'ss.name_shopping': 'التسوق في بالي',
    'ss.name_reviews': 'التقييمات',
    'ss.name_blog': 'المقالات',
  },
}

export default section
