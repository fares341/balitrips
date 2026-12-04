import type { Section } from './types'

/**
 * Studio strings — cars with a driver on the activity page (`trn.*`, owner,
 * Dec 2026). en and ar must hold the same keys.
 */
const section: Section = {
  en: {
    'trn.title': 'Activity-page cars (with a driver)',
    'trn.hint':
      'The cars offered with a driver on the activity page. Enter what each car costs you per area; the site adds the markup and rounds up to a whole riyal. The area of each activity is set on the activity (Booking tab).',
    'trn.enabled': 'Offer a car with a driver on activity pages',
    'trn.idr_rate': 'Rupiah per riyal',
    'trn.idr_rate_hint':
      'Used for costs in rupiah (the classic car). Market on 4 Dec 2026: about 4,816.',
    'trn.add': 'Add a car',
    'trn.name': 'Name',
    'trn.key': 'Code',
    'trn.image': 'Picture (link, e.g. /transport/standard.webp)',
    'trn.capacity': 'Seats',
    'trn.pricing': 'Priced',
    'trn.pricing_day': 'Per day (10 hours)',
    'trn.pricing_hours': 'By the hour (6 / 8)',
    'trn.status': 'Status',
    'trn.status_active': 'On sale',
    'trn.status_soon': 'Coming soon (shown, not bookable)',
    'trn.status_hidden': 'Hidden',
    'trn.cost_currency': 'Cost currency',
    'trn.markup': 'Markup %',
    'trn.overtime': 'Extra time cost (per hour)',
    'trn.costs_hint_day':
      'Your cost for one car for the day, by area. Leave blank where the car is not offered.',
    'trn.costs_hint_hours':
      'Your cost by hours, by area. Leave blank where the car is not offered.',
    'trn.zone': 'Area (for the car with a driver)',
    'trn.zone_hint': 'Decides the car price. «No car» for islands and boat trips.',
    'trn.zone_none': 'No car',
    'trn.hours_n': '{n} hours',
    'trn.order_car': 'Car with a driver',
    'trn.order_stay': 'Stays in',
    'trn.order_pickup': 'Pickup',
    'trn.sell': 'Customer pays',
    'trn.capacity_n': 'Seats {n}',
    'trn.err_capacity': 'Seats must be between 1 and 60.',
    'trn.err_markup': 'The markup looks wrong (over 300%).',
    'trn.err_image': 'The picture must be a link starting with / or https://.',
    'trn.err_gone': 'This car no longer exists.',
    'trn.ok_saved': 'Car saved. Activity pages are updated.',
    'trn.ok_settings': 'Saved. Activity pages are updated.',
    'audit.entity_transport_vehicle': 'Activity-page car',
  },
  ar: {
    'trn.title': 'سيارات صفحة الفعالية (مع سائق)',
    'trn.hint':
      'السيارات التي تظهر مع سائق في صفحة الفعالية. أدخل تكلفة كل سيارة عليك في كل منطقة، ويضيف الموقع نسبة الزيادة ويقرّب السعر لأعلى إلى ريال كامل. تُحدَّد منطقة كل فعالية من صفحة الفعالية نفسها (تبويب الحجز).',
    'trn.enabled': 'إظهار خيار «مع سائق» في صفحات الفعاليات',
    'trn.idr_rate': 'عدد الروبيات مقابل الريال',
    'trn.idr_rate_hint':
      'يُستخدم للتكاليف بالروبية (السيارة الكلاسيكية). سعر السوق في 4 ديسمبر 2026 نحو 4,816.',
    'trn.add': 'إضافة سيارة',
    'trn.name': 'الاسم',
    'trn.key': 'الكود',
    'trn.image': 'الصورة (رابط، مثل /transport/standard.webp)',
    'trn.capacity': 'عدد الركاب',
    'trn.pricing': 'طريقة السعر',
    'trn.pricing_day': 'لليوم (10 ساعات)',
    'trn.pricing_hours': 'بالساعات (6 / 8)',
    'trn.status': 'الحالة',
    'trn.status_active': 'متاحة للحجز',
    'trn.status_soon': 'قريبًا (تظهر ولا تُحجز)',
    'trn.status_hidden': 'مخفية',
    'trn.cost_currency': 'عملة التكلفة',
    'trn.markup': 'نسبة الزيادة %',
    'trn.overtime': 'تكلفة الوقت الإضافي (لكل ساعة)',
    'trn.costs_hint_day':
      'تكلفة سيارة واحدة لليوم في كل منطقة. اتركها فارغة إذا لم تكن السيارة متاحة هناك.',
    'trn.costs_hint_hours':
      'التكلفة بالساعات في كل منطقة. اتركها فارغة إذا لم تكن السيارة متاحة هناك.',
    'trn.zone': 'المنطقة (لسيارة مع سائق)',
    'trn.zone_hint': 'تحدد سعر السيارة. اختر «بدون سيارة» للجزر ورحلات القارب.',
    'trn.zone_none': 'بدون سيارة',
    'trn.hours_n': '{n} ساعات',
    'trn.order_car': 'سيارة مع سائق',
    'trn.order_stay': 'السكن في',
    'trn.order_pickup': 'نقطة الالتقاء',
    'trn.sell': 'العميل يدفع',
    'trn.capacity_n': 'تتسع لـ {n}',
    'trn.err_capacity': 'يجب أن يكون عدد الركاب بين 1 و60.',
    'trn.err_markup': 'نسبة الزيادة غير منطقية (أكثر من 300%).',
    'trn.err_image': 'يجب أن تكون الصورة رابطًا يبدأ بـ / أو https://.',
    'trn.err_gone': 'هذه السيارة لم تعد موجودة.',
    'trn.ok_saved': 'حُفظت السيارة وتحدّثت صفحات الفعاليات.',
    'trn.ok_settings': 'حُفظ الإعداد وتحدّثت صفحات الفعاليات.',
    'audit.entity_transport_vehicle': 'سيارة صفحة الفعالية',
  },
}

export default section
