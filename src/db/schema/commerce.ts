import { relations } from 'drizzle-orm'
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

import { currency, localized, moneyMinor, priceMinor, timestamps, type Localized } from './_shared'
import { plans } from './product'
import { users } from './auth'
import { activitySupplierOffers, supplierSettlements, suppliers } from './suppliers'

/**
 * A car with a driver from the activity page (Dec 2026): the car, the hours
 * of an hourly car, where the traveller stays (a transport zone — the farther
 * of it and the activity prices the car) and the hotel the driver picks them
 * up at. Priced by the server, never the client.
 */
export interface TransportPick {
  vehicleId: string
  hours?: number | null
  stayZone?: string | null
  pickup?: string | null
}

/** Add-on selection stored on a cart line. */
export interface BookingOptions {
  addons?: { id: string; qty: number }[]
  /** A car with a driver from the activity page (Dec 2026). */
  transport?: TransportPick | null
  /**
   * Phase 2: how many of `guests` are children / infants (ages from the
   * activity). Absent = every guest is an adult, as before.
   */
  children?: number
  infants?: number
  /**
   * Times picked for the package's included activities that have their own
   * slot (`tier_included_activities.timing = 'own_slot'`). Null time = none.
   */
  included?: { activityId: string; time: string | null }[]
  /**
   * Itinerary line: who the plan is for (one of the itinerary's own
   * audience labels, as the buyer saw it — e.g. "Families"). One product
   * serves several audiences; this is the buyer's choice, shown to staff.
   */
  audience?: string
  /**
   * Itinerary line: the level bought — economy | mid | luxury (client, Oct
   * 2026). Priced from `itineraries.tier_prices`, never from the client.
   */
  tier?: string
  /**
   * Activity line booked from «فعاليات جدولي»: the bought itinerary it belongs
   * to. Never a price — the «كل الفعاليات» discount is recomputed by the
   * server (`@/lib/itineraries/bundle-server`) for the itinerary's owner only.
   */
  itineraryBundle?: string
  /**
   * Plan line: how many devices the buyer chose (owner, Nov 2026). The
   * server clamps it to the plan's range and prices it; the grant copies
   * the clamped count onto the entitlement.
   */
  devices?: number
}

/** One line between subtotal and total, frozen on the order (phase 4). */
export interface OrderAdjustmentLine {
  kind: 'discount' | 'service_fee' | 'booking_fee' | 'surcharge' | 'tax'
  /** Positive for charges, positive for a discount too (it is subtracted). */
  amountMinor: number
  /** Percentage lines: the rate in basis points. */
  bps?: number
  /** Discount: the code. Tax: the label in each language. */
  code?: string
  label?: Partial<Localized> | null
  /** «كل الفعاليات» discount: the bought itinerary it was granted for (counts its uses). */
  itineraryId?: string
  /** Tax: already inside the prices (Saudi VAT, owner Dec 2026) — shown, never added. */
  included?: boolean
}

/** One priced line of a booking, frozen on the order item. */
export interface OrderItemPriceLine {
  /**
   * `included`: another activity that comes with the package, at zero.
   * `child`: the children of a per-person package at the child price.
   * `single`: the odd person of a couples package at its single price.
   */
  kind: 'package' | 'child' | 'single' | 'addon' | 'included' | 'transport'
  /** Included activity with its own slot: the time picked. */
  time?: string | null
  refId: string | null
  name: Localized | null
  unitMinor: number
  quantity: number
  totalMinor: number
  /** Included in the package: shown, never charged. */
  included?: boolean
}

export interface OrderItemOptions extends BookingOptions {
  lines?: OrderItemPriceLine[]
  /**
   * Set on the order item of an activity that came with a package: the
   * package (`activity_tiers.id`) it was included in. Its price is 0 and its
   * `parentItemId` is the package's order item.
   */
  includedInTier?: string
  /**
   * Phase 3, a child line created when a package is paid: the package
   * (`packages.id`) it came with. Price 0, `parentItemId` = the package line.
   */
  includedInPackage?: string
  /** Phase 3: the line was in the cart but another line already paid for it. */
  coveredByCartLine?: true
  /** Phase 3, package lines: an earlier itinerary purchase deducted. */
  credit?: { itineraryId: string; amountMinor: number }
}

// ---------------------------------------------------------------------------
// Cart — server-owned, so prices cannot be tampered with client-side
// ---------------------------------------------------------------------------

export const carts = pgTable(
  'carts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Exactly one of userId / anonymousToken is set. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    /** Cookie value for signed-out carts, merged into the user cart on login. */
    anonymousToken: varchar('anonymous_token', { length: 64 }),
    currency: currency(),
    /**
     * Phase 4: the discount code the traveller applied. Only the code — the
     * discount is recomputed by the server on every read and at checkout.
     */
    couponCode: varchar('coupon_code', { length: 40 }),
    ...timestamps,
  },
  (t) => [index('carts_user_idx').on(t.userId), uniqueIndex('carts_anon_idx').on(t.anonymousToken)],
)

export const cartItems = pgTable(
  'cart_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),

    /** 'activity' | 'driver' | 'itinerary' | 'package' | 'place' | 'plan' | 'custom' */
    kind: varchar('kind', { length: 24 }).notNull(),
    /** Id of the source entity. Null for driver, which has no catalog row. */
    refId: uuid('ref_id'),

    quantity: integer('quantity').notNull().default(1),

    /**
     * Travel date as a plain DATE, never a timestamp.
     *
     * The customer may be in Riyadh (UTC+3), the server in Singapore
     * (UTC+8), and the trip in Bali (UTC+8). "12 August" must mean
     * 12 August in Bali regardless of who is asking.
     */
    travelDate: date('travel_date'),
    travelTime: time('travel_time'),
    guests: integer('guests'),

    /** Driver-specific. */
    vehicleClass: varchar('vehicle_class', { length: 16 }),
    endDate: date('end_date'),

    /**
     * Price snapshot, for display continuity only. The server ALWAYS
     * recomputes from the catalog at checkout and rejects mismatches —
     * otherwise anyone can book a $500 package for $1.
     */
    unitPriceMinor: priceMinor('unit_price_minor'),

    /**
     * Links a driver add-on to the activity that sold it, so removing the
     * activity cannot leave an orphaned driver charge.
     */
    parentItemId: uuid('parent_item_id'),

    /**
     * Booking choices of an activity line (handoff OrderItem): the add-ons
     * picked and, for a multi-day activity, nothing else — the package is
     * `refId` (kind `activity_tier`), dates/time/people are the columns above,
     * and a driver is its own linked line. Ids and quantities only: the
     * server prices them from `activity_addons`, never from this column.
     */
    options: jsonb('options').$type<BookingOptions>(),

    ...timestamps,
  },
  (t) => [index('cart_items_cart_idx').on(t.cartId)],
)

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Human-facing reference, e.g. BT-1184 (earlier orders: BT-2026-0184). */
    orderNumber: varchar('order_number', { length: 32 }).notNull().unique(),
    userId: uuid('user_id').references(() => users.id),

    /** pending | paid | confirmed | cancelled | refunded | partially_refunded */
    status: varchar('status', { length: 24 }).notNull().default('pending'),

    /** What the buyer saw. */
    presentmentCurrency: currency('presentment_currency'),
    subtotalMinor: priceMinor('subtotal_minor'),
    totalMinor: priceMinor('total_minor'),

    /** What actually settled. May differ; refunds reconcile against it. */
    settlementCurrency: varchar('settlement_currency', { length: 3 }),
    settlementTotalMinor: moneyMinor('settlement_total_minor'),
    exchangeRate: varchar('exchange_rate', { length: 32 }),

    /** Contact details frozen at purchase. */
    customerSnapshot: jsonb('customer_snapshot').$type<{
      name: string
      email: string
      phone?: string
      country?: string
      locale: string
      /** Lead traveller's note for the provider (checkout step 1). */
      notes?: string
      /** Phase 4: ticked "send me offers" at checkout (unticked by default). */
      marketingConsent?: boolean
      /** Ticked «send my booking updates on WhatsApp» at checkout. */
      whatsappConsent?: boolean
    }>(),

    /**
     * Timestamped proof the cancellation ladder was accepted. This is the
     * compelling evidence that wins "services not rendered" disputes, and
     * the dispute window on future-dated travel runs up to ~540 days.
     */
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
    termsVersion: varchar('terms_version', { length: 32 }),

    placedAt: timestamp('placed_at', { withTimezone: true }),

    // --- Phase 5 (migration 0021): where the order came from ---
    /** Last-touch campaign (UTM) when the order was placed. Null = direct / unknown. */
    utmSource: varchar('utm_source', { length: 100 }),
    utmMedium: varchar('utm_medium', { length: 100 }),
    utmCampaign: varchar('utm_campaign', { length: 100 }),
    /** First-touch campaign of the same visitor. */
    utmFirst: jsonb('utm_first').$type<{
      source: string | null
      medium: string | null
      campaign: string | null
    }>(),
    /** First-party visitor id (only when the visitor allowed analytics). */
    analyticsAnonId: varchar('analytics_anon_id', { length: 64 }),
    /** Tracking choices at checkout: '' (none) | 'a' (analytics) | 'm' | 'am'. */
    trackingConsent: varchar('tracking_consent', { length: 4 }),

    /**
     * Guest checkout: sha256 of the placing browser's `bt_guest` cookie, so
     * that browser — and nobody else — can open the order page. Null for an
     * order placed while signed in.
     */
    guestTokenHash: varchar('guest_token_hash', { length: 64 }),
    /** The cart the order was placed from; the webhook empties a guest's cart by it. */
    sourceCartId: uuid('source_cart_id'),

    /**
     * Client, Oct 2026: 'manual' = the card is only authorised at checkout and
     * charged once the supplier confirms (bookings); 'automatic' = charged at
     * once (digital products). `authorized_at` starts the 6-day window.
     */
    captureMode: varchar('capture_mode', { length: 12 }).notNull().default('automatic'),
    authorizedAt: timestamp('authorized_at', { withTimezone: true }),

    // --- Phase 4 (migration 0020): discounts, fees, taxes, invoices ---

    /**
     * The coupon used, frozen with its code. No foreign key in the ORM (the
     * coupons table lives in ./finance, which imports this file); the database
     * keeps one, ON DELETE SET NULL. `coupon_code` survives either way.
     */
    couponId: uuid('coupon_id'),
    couponCode: varchar('coupon_code', { length: 40 }),
    /** Discount taken off `subtotal_minor`. 0 = none. */
    discountMinor: moneyMinor('discount_minor').notNull().default(0),
    /** Service + booking fee + payment surcharge charged. 0 = none (the default). */
    feesMinor: moneyMinor('fees_minor').notNull().default(0),
    /** Tax charged. 0 = none (the default). */
    taxMinor: moneyMinor('tax_minor').notNull().default(0),
    /**
     * The lines between subtotal and total exactly as charged (discount, each
     * fee, tax) with their labels and rates, for the receipt and invoice.
     */
    adjustments: jsonb('adjustments').$type<OrderAdjustmentLine[]>(),
    /** INV-YY-NNN (earlier: BT-INV-YYYY-NNNNN), gap-free per year, issued when the order is paid. */
    invoiceNumber: varchar('invoice_number', { length: 32 }).unique(),
    invoicedAt: timestamp('invoiced_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('orders_user_idx').on(t.userId),
    index('orders_status_idx').on(t.status),
    index('orders_guest_token_idx').on(t.guestTokenHash),
  ],
)

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),

    kind: varchar('kind', { length: 24 }).notNull(),
    refId: uuid('ref_id'),

    /**
     * IMMUTABLE snapshot. The name and price the customer actually bought,
     * so editing or unpublishing a product later cannot rewrite history.
     */
    nameSnapshot: localized('name_snapshot').$type<Localized>().notNull(),
    unitPriceMinor: priceMinor('unit_price_minor'),
    quantity: integer('quantity').notNull(),
    lineTotalMinor: priceMinor('line_total_minor'),

    /** Version of the itinerary bought, pinning its delivered PDF. */
    refVersion: integer('ref_version'),

    travelDate: date('travel_date'),
    travelTime: time('travel_time'),
    guests: integer('guests'),
    vehicleClass: varchar('vehicle_class', { length: 16 }),
    endDate: date('end_date'),

    /** pending | confirmed | delivered | cancelled | refunded */
    fulfilmentStatus: varchar('fulfilment_status', { length: 24 }).notNull().default('pending'),
    /**
     * Provider-facing life of the booked item (v3 handoff, migration 0014;
     * pending_availability / pending_supplier / in_progress / failed since 0018):
     * created → sent_to_provider → confirmed → completed, and
     * cancel_requested → cancelled → refunded. "confirmed" is set only when
     * the provider confirms — never by payment; digital products complete on
     * payment. Rules in `@/lib/orders/booking-status`.
     */
    bookingStatus: varchar('booking_status', { length: 24 }).notNull().default('created'),
    bookingStatusAt: timestamp('booking_status_at', { withTimezone: true }),
    refundedMinor: moneyMinor('refunded_minor').notNull().default(0),

    parentItemId: uuid('parent_item_id'),

    // --- Phase 2 (migration 0018): who runs it, what it costs us ---

    /** Supplier running this line. Assigned on payment (auto rule) or by staff. */
    supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    supplierOfferId: uuid('supplier_offer_id').references(() => activitySupplierOffers.id, {
      onDelete: 'set null',
    }),
    /** What we pay the supplier for this line, frozen at assignment. */
    costMinor: moneyMinor('cost_minor'),
    costCurrency: varchar('cost_currency', { length: 3 }),
    /** The supplier's own confirmation number. */
    supplierRef: varchar('supplier_ref', { length: 128 }),
    supplierConfirmedAt: timestamp('supplier_confirmed_at', { withTimezone: true }),
    /**
     * Places this line holds in `activity_availability` (0 = none). Set when
     * reserved on payment, back to 0 when released, so release is idempotent.
     */
    capacityHeld: integer('capacity_held').notNull().default(0),
    // --- Isnad (migration 0066): the line with its supplier ---
    /** Sent to the supplier (by the channels in `dispatchChannels`). */
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    /** The supplier answers by then, or the backup / the team takes over. */
    responseDueAt: timestamp('response_due_at', { withTimezone: true }),
    dispatchChannels: jsonb('dispatch_channels').$type<string[]>(),
    /** Why the last send did not go out (shown to staff). */
    dispatchError: text('dispatch_error'),
    /** Suppliers already asked for this line, oldest first (the backup chain). */
    dispatchTried: jsonb('dispatch_tried').$type<string[]>().notNull().default([]),
    /** accepted | declined | timeout | done */
    supplierAnswer: varchar('supplier_answer', { length: 12 }),
    supplierAnswerAt: timestamp('supplier_answer_at', { withTimezone: true }),
    /** link | sheet | api | staff */
    supplierAnswerVia: varchar('supplier_answer_via', { length: 8 }),
    /** The supplier's note: why it declined, or anything for the customer. */
    supplierNote: text('supplier_note'),
    /** Pick-up time the supplier gave (`HH:mm`). */
    supplierPickupTime: varchar('supplier_pickup_time', { length: 5 }),
    supplierDoneAt: timestamp('supplier_done_at', { withTimezone: true }),
    supplierRemindedAt: timestamp('supplier_reminded_at', { withTimezone: true }),
    /** Row of this line in the supplier's Google Sheet. */
    sheetRow: integer('sheet_row'),
    /** The supplier payment run this line was paid in. Null = not settled yet. */
    settlementId: uuid('settlement_id').references(() => supplierSettlements.id, {
      onDelete: 'set null',
    }),

    /**
     * Frozen booking breakdown: the add-ons bought and the priced lines
     * (package × units, each add-on, included ones at zero) exactly as
     * charged, with their names, so the order page and the provider see
     * what was sold even after the catalogue changes.
     */
    options: jsonb('options').$type<OrderItemOptions>(),
    ...timestamps,
  },
  (t) => [
    index('order_items_order_idx').on(t.orderId),
    index('order_items_supplier_idx').on(t.supplierId),
  ],
)

// ---------------------------------------------------------------------------
// Payments — provider-agnostic by design
// ---------------------------------------------------------------------------

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),

    provider: varchar('provider', { length: 32 }).notNull(),
    /** The provider's id is a column, never the source of truth. */
    providerPaymentId: varchar('provider_payment_id', { length: 128 }),

    /** requires_action | processing | succeeded | failed | cancelled */
    status: varchar('status', { length: 24 }).notNull(),
    amountMinor: priceMinor('amount_minor'),
    currency: currency(),

    /**
     * Payment method (الوثيقة 22.7): 'card' | 'apple_pay' | 'google_pay' |
     * 'bank_transfer' | 'manual' | provider type (e.g. 'link', 'alipay').
     * NULL = not known yet (recorded best-effort after the provider settles).
     */
    method: varchar('method', { length: 32 }),

    /** Guards against double-charge on double-click, enforced by the index. */
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),

    rawPayload: jsonb('raw_payload'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('payments_idempotency_idx').on(t.idempotencyKey),
    index('payments_order_idx').on(t.orderId),
    index('payments_provider_id_idx').on(t.providerPaymentId),
  ],
)

export const refunds = pgTable('refunds', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentId: uuid('payment_id')
    .notNull()
    .references(() => payments.id),
  orderItemId: uuid('order_item_id').references(() => orderItems.id),
  amountMinor: priceMinor('amount_minor'),
  currency: currency(),
  reason: text('reason'),
  /** Staff member who issued it. Refunds are always attributable. */
  actorId: uuid('actor_id').references(() => users.id),
  providerRefundId: varchar('provider_refund_id', { length: 128 }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  ...timestamps,
})

/**
 * Webhook idempotency.
 *
 * Providers routinely deliver the success webhook BEFORE the customer
 * returns to the site, deliver events out of order, and replay them. Order
 * state is driven from here, and the unique index makes replay a no-op.
 */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: varchar('provider', { length: 32 }).notNull(),
    providerEventId: varchar('provider_event_id', { length: 128 }).notNull(),
    eventType: varchar('event_type', { length: 64 }),
    payload: jsonb('payload'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('webhook_event_unique').on(t.provider, t.providerEventId)],
)

// ---------------------------------------------------------------------------
// Entitlements — what actually gates the map
// ---------------------------------------------------------------------------

export const entitlements = pgTable(
  'entitlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    /** 'basic' (no map) | 'map_access' | 'vip' */
    kind: varchar('kind', { length: 32 }).notNull(),

    grantedByOrderId: uuid('granted_by_order_id').references(() => orders.id),
    /** Set when staff grants manually; audited. */
    grantedByActorId: uuid('granted_by_actor_id').references(() => users.id),

    startsAt: timestamp('starts_at', { withTimezone: true }).notNull().defaultNow(),
    /**
     * NULL = lifetime, which is what the design's copy describes
     * ("One-time payment — yours for the whole trip"). A non-null value
     * makes the same table support recurring plans with no schema change.
     */
    expiresAt: timestamp('expires_at', { withTimezone: true }),

    /** Set on refund. Never hard-delete — the grant is an audit record. */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'),

    /**
     * عدد الأجهزة المسموح بها لهذه الصلاحية.
     *
     * NULL = القيمة الافتراضية للمنصة (`DEFAULT_DEVICE_LIMIT`). عند وجود عدة
     * صلاحيات فعّالة يُؤخذ الحد الأعلى بينها — من اشترى باقة إضافية لا يجب
     * أن تُقيّده باقته الأصغر.
     */
    deviceLimit: integer('device_limit'),
    /** الباقة التي منحت هذا الصف، إن وُجدت. المدة والحد منسوخان هنا وقت الشراء. */
    planId: uuid('plan_id').references(() => plans.id),
    /** فرد في باقة عائلية: من شاركها معه. صف مُشارك لا يُشارك مجدداً. */
    sharedByUserId: uuid('shared_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    ...timestamps,
  },
  (t) => [index('entitlements_user_kind_idx').on(t.userId, t.kind)],
)

// ---------------------------------------------------------------------------
// Driver fleet and capacity
// ---------------------------------------------------------------------------

export const driverVehicles = pgTable('driver_vehicles', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 'sedan' | 'suv' | 'van' */
  vehicleClass: varchar('vehicle_class', { length: 16 }).notNull().unique(),
  label: localized('label').notNull(),
  description: localized('description'),

  minPassengers: integer('min_passengers').notNull(),
  maxPassengers: integer('max_passengers').notNull(),

  /** Rate lives here, not duplicated across three components as literals. */
  dayRateMinor: priceMinor('day_rate_minor'),
  currency: currency(),

  /** How many exist. This is what makes overbooking possible. */
  fleetSize: integer('fleet_size').notNull().default(0),

  /** Phase 1 (0042): this vehicle's own notice days; null = the `driver` setting. */
  noticeDaysOverride: integer('notice_days_override'),
  /** Phase 1 (0042): driver hours included in one day. */
  hoursPerDay: integer('hours_per_day').notNull().default(10),

  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
})

/**
 * Per-date holds against fleetSize.
 *
 * The decrement MUST happen in the same transaction as the order, with row
 * locking — two customers booking the last van for the same date is a race
 * that an application-level "check then insert" loses silently.
 */
export const driverCapacity = pgTable(
  'driver_capacity',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vehicleClass: varchar('vehicle_class', { length: 16 }).notNull(),
    /** Plain date, interpreted in Bali time. */
    day: date('day').notNull(),
    /** Committed bookings. Must never exceed the vehicle's fleetSize. */
    bookedCount: integer('booked_count').notNull().default(0),
    /** Admin can close a date without changing fleet size. */
    isBlocked: boolean('is_blocked').notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex('driver_capacity_unique').on(t.vehicleClass, t.day)],
)

// ---------------------------------------------------------------------------
// Leads and misc
// ---------------------------------------------------------------------------

export const customTripRequests = pgTable('custom_trip_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id),
  /** The prototype captured NONE of this — there was no lead record at all. */
  name: varchar('name', { length: 128 }),
  email: varchar('email', { length: 256 }),
  phone: varchar('phone', { length: 32 }),

  startDate: date('start_date'),
  endDate: date('end_date'),
  /** عدد أيام الرحلة شاملاً اليومين (الوثيقة 22.4)، محسوب عند الإدراج. */
  days: integer('days'),
  travellers: integer('travellers'),
  theme: varchar('theme', { length: 32 }),
  /**
   * Client revision 1: the traveller picks a budget category, never a number —
   * 'economy' | 'mid' | 'luxury' (src/lib/budget-tier.ts). Migration 0015.
   */
  budgetTier: varchar('budget_tier', { length: 16 }),
  /** Legacy (before 0015): the per-person amount from the old slider. */
  budgetPerPersonMinor: moneyMinor('budget_per_person_minor'),
  currency: varchar('currency', { length: 3 }),
  interests: jsonb('interests').$type<string[]>(),
  wantsDriver: boolean('wants_driver'),
  hasChildren: boolean('has_children'),
  wantsVipMap: boolean('wants_vip_map'),
  /** الوثيقة 5.2: المناطق المفضلة (مفاتيح `regions.key`). */
  preferredAreas: jsonb('preferred_areas').$type<string[]>(),
  /** الوثيقة 5.2: هل يريد مطاعم فاخرة؟ */
  wantsLuxuryDining: boolean('wants_luxury_dining'),
  /** قائمة المهام (checklist): هل يريد مغامرة؟ */
  wantsAdventure: boolean('wants_adventure'),
  notes: text('notes'),

  /**
   * 'new' | 'under_review' | 'in_progress' | 'waiting_customer' | 'completed' | 'cancelled'
   * (الوثيقة 5.3). الهجرتان 0007 و0008 تنقلان الحالات القديمة.
   */
  status: varchar('status', { length: 24 }).notNull().default('new'),
  /** ملاحظات الفريق الداخلية — لا تُعرض للعميل. */
  adminNotes: text('admin_notes'),

  /**
   * عرض السعر (الوثيقة 13.1 "جدول مخصص"): يحدده الفريق، ويدفعه العميل كبند
   * سلة من نوع `custom`. السعر يُقرأ من هنا على الخادم دائماً.
   */
  quoteMinor: moneyMinor('quote_minor'),
  quoteCurrency: varchar('quote_currency', { length: 3 }),
  quotedAt: timestamp('quoted_at', { withTimezone: true }),
  /** الطلب المدفوع الذي سدّد العرض. NULL = لم يُدفع. */
  paidOrderId: uuid('paid_order_id').references(() => orders.id, { onDelete: 'set null' }),
  /**
   * Package request (client, Oct 2026): the package asked for, the vehicle
   * chosen and the estimate shown to the customer. FK in SQL (ON DELETE SET
   * NULL), not here — ./content imports nothing from this file's side.
   */
  packageId: uuid('package_id'),
  vehicleKey: varchar('vehicle_key', { length: 32 }),
  estimateMinor: moneyMinor('estimate_minor'),
  estimateCurrency: varchar('estimate_currency', { length: 3 }),
  /** Phase 4: الموظف المسؤول عن هذا الطلب. */
  assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  ...timestamps,
})

export const contactMessages = pgTable('contact_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 128 }).notNull(),
  email: varchar('email', { length: 256 }).notNull(),
  subject: varchar('subject', { length: 256 }),
  message: text('message').notNull(),
  status: varchar('status', { length: 24 }).notNull().default('new'),
  ...timestamps,
})

export const favorites = pgTable(
  'favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 'activity' | 'place' | 'itinerary' | 'package' */
    kind: varchar('kind', { length: 24 }).notNull(),
    refId: uuid('ref_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('favorites_unique').on(t.userId, t.kind, t.refId),
    // "الأكثر حفظاً" في البحث ولوحة التحكم يعدّ حسب العنصر لا المستخدم.
    index('favorites_ref_idx').on(t.kind, t.refId),
  ],
)

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id').references(() => users.id),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: uuid('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    ipAddress: varchar('ip_address', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_entity_idx').on(t.entityType, t.entityId),
    index('audit_actor_idx').on(t.actorId),
  ],
)

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  items: many(orderItems),
  payments: many(payments),
}))

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
}))

export const cartsRelations = relations(carts, ({ one, many }) => ({
  user: one(users, { fields: [carts.userId], references: [users.id] }),
  items: many(cartItems),
}))

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, { fields: [cartItems.cartId], references: [carts.id] }),
}))

export const entitlementsRelations = relations(entitlements, ({ one }) => ({
  user: one(users, { fields: [entitlements.userId], references: [users.id] }),
  order: one(orders, { fields: [entitlements.grantedByOrderId], references: [orders.id] }),
}))

/* --------------------------------------------------------------------------
   الباقة العائلية — الأفراد المدعوون
   -------------------------------------------------------------------------- */

/**
 * فرد في باقة عائلية. صاحب الباقة يدعو بالبريد؛ إن كان للبريد حساب يُمنح فوراً
 * صف `entitlements` بنفس النوع والمدة (و`granted_by_order_id` نفسه، فالاسترداد
 * يسحبه تلقائياً)، وإلا يبقى "مدعواً" ويُفعَّل عند إنشاء الحساب بهذا البريد.
 */
export const planMembers = pgTable(
  'plan_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** صلاحية صاحب الباقة التي يُشارك منها. */
    ownerEntitlementId: uuid('owner_entitlement_id')
      .notNull()
      .references(() => entitlements.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    inviteEmail: varchar('invite_email', { length: 256 }).notNull(),
    memberUserId: uuid('member_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** صف الصلاحية الممنوح للفرد (null حتى يُفعَّل). */
    memberEntitlementId: uuid('member_entitlement_id').references(() => entitlements.id, {
      onDelete: 'set null',
    }),
    /** invited | active | removed */
    status: varchar('status', { length: 16 }).notNull().default('invited'),
    /** sha256 لرمز رابط القبول المرسل بالبريد (null بعد القبول/الإزالة). */
    tokenHash: varchar('token_hash', { length: 64 }),
    ...timestamps,
  },
  (t) => [
    index('plan_members_owner_idx').on(t.ownerEntitlementId),
    index('plan_members_email_idx').on(t.inviteEmail),
    uniqueIndex('plan_members_token_unique').on(t.tokenHash),
  ],
)

/**
 * E-mail download links (phase 1 table, used from phase 4). Only the SHA-256
 * of the token is stored; the link expires and has a use limit, both from
 * the `itinerarySales` settings, and a new link revokes the old one.
 */
export const downloadTokens = pgTable(
  'download_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique('download_tokens_hash_uq'),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    maxUses: integer('max_uses').notNull().default(5),
    uses: integer('uses').notNull().default(0),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [index('download_tokens_item_idx').on(t.orderItemId)],
)

/**
 * Phase 4 delivery log: one row per (order item, channel). The unique pair
 * makes delivery idempotent; `round` counts resends. See
 * src/lib/itineraries/delivery.ts.
 */
export const itineraryDeliveries = pgTable(
  'itinerary_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    /** 'email' | 'whatsapp' */
    channel: varchar('channel', { length: 16 }).notNull(),
    /** 'queued' | 'sending' | 'sent' | 'failed' | 'skipped' */
    status: varchar('status', { length: 16 }).notNull().default('queued'),
    recipient: varchar('recipient', { length: 320 }),
    round: integer('round').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    requestedById: uuid('requested_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [uniqueIndex('itinerary_deliveries_item_channel_uq').on(t.orderItemId, t.channel)],
)
