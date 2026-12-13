import { index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { orders } from './commerce'

/**
 * WhatsApp automation send log (migration 0033). One row per automatic
 * message: `dedupe_key` is UNIQUE, so the same event (e.g. «booking
 * confirmed» for one order item) can never be sent twice, however many times
 * its trigger runs. Studio → WhatsApp lists it and can retry failed rows.
 *
 * status: queued | sent | failed | skipped (no number / no consent / off)
 */
export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    automation: varchar('automation', { length: 40 }).notNull(),
    dedupeKey: varchar('dedupe_key', { length: 160 }).notNull().unique(),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    toPhone: varchar('to_phone', { length: 20 }),
    locale: varchar('locale', { length: 5 }).notNull().default('en'),
    /** Variables the text was rendered with (name, order number, link…). */
    vars: jsonb('vars').$type<Record<string, string>>().notNull().default({}),
    body: text('body'),
    status: varchar('status', { length: 12 }).notNull().default('queued'),
    provider: varchar('provider', { length: 16 }),
    providerMessageId: varchar('provider_message_id', { length: 120 }),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('whatsapp_messages_created_idx').on(t.createdAt),
    index('whatsapp_messages_status_idx').on(t.status, t.createdAt),
    index('whatsapp_messages_to_phone_idx').on(t.toPhone, t.createdAt),
  ],
)

/**
 * Studio → WhatsApp → Inbox (owner, Dec 2026, migration 0070): the live
 * conversation with each number. One row per message the customer sent us
 * (`in`, from the webhook) and per message the team typed in the inbox
 * (`out`). Automatic messages stay in `whatsapp_messages`; the inbox shows
 * both in one thread.
 *
 * `phone` = E.164 digits, no '+'. `provider_message_id` is UNIQUE, so a
 * webhook redelivery stores nothing twice.
 *
 * status: received (in) | queued | sent | delivered | read | failed (out)
 */
export const whatsappChats = pgTable(
  'whatsapp_chats',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phone: varchar('phone', { length: 20 }).notNull(),
    direction: varchar('direction', { length: 3 }).notNull(),
    /** text | image | video | audio | document | sticker | location | button | template | other */
    kind: varchar('kind', { length: 16 }).notNull().default('text'),
    body: text('body'),
    /** WhatsApp profile name sent with an incoming message. */
    contactName: varchar('contact_name', { length: 120 }),
    /** Meta media id (fetched through the Studio media route) … */
    mediaId: varchar('media_id', { length: 200 }),
    /** … or a direct link given by the provider (Mazbot). */
    mediaUrl: text('media_url'),
    mediaMime: varchar('media_mime', { length: 100 }),
    /** A file the team sent from the inbox, kept in private storage. */
    mediaKey: varchar('media_key', { length: 300 }),
    /** Its original file name (shown in the thread). */
    mediaName: varchar('media_name', { length: 255 }),
    /** Template sent from the inbox (outside the 24-hour window). */
    template: varchar('template', { length: 120 }),
    status: varchar('status', { length: 12 }).notNull().default('received'),
    provider: varchar('provider', { length: 16 }),
    providerMessageId: varchar('provider_message_id', { length: 120 }).unique(),
    error: text('error'),
    sentById: uuid('sent_by_id').references(() => users.id, { onDelete: 'set null' }),
    /** Incoming: when someone in the team opened the conversation. */
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('whatsapp_chats_phone_idx').on(t.phone, t.createdAt),
    index('whatsapp_chats_unread_idx').on(t.direction, t.readAt),
    index('whatsapp_chats_created_idx').on(t.createdAt),
  ],
)
