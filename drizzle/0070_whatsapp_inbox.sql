-- WhatsApp inbox (owner, Dec 2026): incoming messages and the team's replies
-- typed in Studio. Additive and guarded; running it twice changes nothing.
CREATE TABLE IF NOT EXISTS "whatsapp_chats" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "phone" varchar(20) NOT NULL,
  "direction" varchar(3) NOT NULL,
  "kind" varchar(16) DEFAULT 'text' NOT NULL,
  "body" text,
  "contact_name" varchar(120),
  "media_id" varchar(200),
  "media_url" text,
  "media_mime" varchar(100),
  "media_key" varchar(300),
  "media_name" varchar(255),
  "template" varchar(120),
  "status" varchar(12) DEFAULT 'received' NOT NULL,
  "provider" varchar(16),
  "provider_message_id" varchar(120),
  "error" text,
  "sent_by_id" uuid,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "whatsapp_chats_provider_message_id_unique" UNIQUE("provider_message_id")
);--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'whatsapp_chats_sent_by_id_users_id_fk') THEN
    ALTER TABLE "whatsapp_chats" ADD CONSTRAINT "whatsapp_chats_sent_by_id_users_id_fk"
      FOREIGN KEY ("sent_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_chats_phone_idx" ON "whatsapp_chats" USING btree ("phone","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_chats_unread_idx" ON "whatsapp_chats" USING btree ("direction","read_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_chats_created_idx" ON "whatsapp_chats" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_messages_to_phone_idx" ON "whatsapp_messages" USING btree ("to_phone","created_at");
