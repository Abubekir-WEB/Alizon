CREATE TYPE "public"."payment_review_reason" AS ENUM('amount_mismatch', 'currency_mismatch', 'reference_mismatch', 'order_cancelled', 'order_expired', 'slot_full', 'duplicate_payment', 'unexpected_status');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('created', 'pending', 'paid', 'failed', 'cancelled', 'expired', 'needs_review', 'resolved', 'initiation_failed');--> statement-breakpoint
ALTER TYPE "public"."order_status" ADD VALUE 'awaiting_delivery_payment';--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'cash_on_delivery';--> statement-breakpoint
CREATE TABLE "payment_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"bank_name" text DEFAULT '' NOT NULL,
	"bank_account_name" text DEFAULT '' NOT NULL,
	"bank_account_number" text DEFAULT '' NOT NULL,
	"bank_note" text DEFAULT '' NOT NULL,
	"cod_enabled" boolean DEFAULT false NOT NULL,
	"cod_max_santim" bigint DEFAULT 500000 NOT NULL,
	"cod_new_customer_confirmation" boolean DEFAULT true NOT NULL,
	"chapa_window_minutes" integer DEFAULT 60 NOT NULL,
	"bank_window_minutes" integer DEFAULT 1440 NOT NULL,
	"cod_confirm_window_minutes" integer DEFAULT 1440 NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_settings_single_row" CHECK ("payment_settings"."id" = 1),
	CONSTRAINT "payment_settings_cod_max_positive" CHECK ("payment_settings"."cod_max_santim" > 0),
	CONSTRAINT "payment_settings_windows" CHECK ("payment_settings"."chapa_window_minutes" BETWEEN 10 AND 10080 AND "payment_settings"."bank_window_minutes" BETWEEN 10 AND 10080 AND "payment_settings"."cod_confirm_window_minutes" BETWEEN 10 AND 10080)
);
--> statement-breakpoint
CREATE TABLE "payment_verifications" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payment_verifications_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"payment_id" bigint NOT NULL,
	"source" text NOT NULL,
	"http_status" integer,
	"provider_status" text,
	"outcome" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payment_webhook_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"body_hash" text NOT NULL,
	"mode" text NOT NULL,
	"event" text,
	"merchant_reference" text,
	"chapa_reference" text,
	"outcome" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" bigint NOT NULL,
	"method" "payment_method" NOT NULL,
	"status" "payment_status" NOT NULL,
	"amount_santim" bigint NOT NULL,
	"currency" text DEFAULT 'ETB' NOT NULL,
	"merchant_reference" text,
	"provider_reference" text,
	"idempotency_key" text,
	"checkout_url" text,
	"checkout_expires_at" timestamp with time zone,
	"provider_status" text,
	"verification" jsonb,
	"last_verified_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"review_reason" "payment_review_reason",
	"reviewed_by" integer,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"cod_needs_confirmation" boolean DEFAULT false NOT NULL,
	"cod_confirmed_by" integer,
	"cod_confirmed_at" timestamp with time zone,
	"cod_collected_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_merchant_reference_unique" UNIQUE("merchant_reference"),
	CONSTRAINT "payments_provider_reference_unique" UNIQUE("provider_reference"),
	CONSTRAINT "payments_amount_positive" CHECK ("payments"."amount_santim" > 0),
	CONSTRAINT "payments_currency_etb" CHECK ("payments"."currency" = 'ETB'),
	CONSTRAINT "payments_merchant_reference_format" CHECK ("payments"."merchant_reference" IS NULL OR "payments"."merchant_reference" ~ '^[A-Z0-9]{8,20}$'),
	CONSTRAINT "payments_review_note_length" CHECK ("payments"."review_note" IS NULL OR char_length("payments"."review_note") <= 500)
);
--> statement-breakpoint
DROP INDEX "orders_expires_at_idx";--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_updated_by_admin_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_verifications" ADD CONSTRAINT "payment_verifications_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_reviewed_by_admin_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_cod_confirmed_by_admin_users_id_fk" FOREIGN KEY ("cod_confirmed_by") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_cod_collected_by_admin_users_id_fk" FOREIGN KEY ("cod_collected_by") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_verifications_payment_idx" ON "payment_verifications" USING btree ("payment_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_webhook_events_body_unique" ON "payment_webhook_events" USING btree ("mode","body_hash");--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_paid_per_order" ON "payments" USING btree ("order_id") WHERE "payments"."status" = 'paid';--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_offline_per_order" ON "payments" USING btree ("order_id") WHERE "payments"."method" <> 'chapa';--> statement-breakpoint
CREATE INDEX "payments_needs_review_idx" ON "payments" USING btree ("created_at") WHERE "payments"."status" = 'needs_review';--> statement-breakpoint
CREATE INDEX "payments_pending_chapa_idx" ON "payments" USING btree ("created_at") WHERE "payments"."status" IN ('created', 'pending') AND "payments"."merchant_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_expires_at_idx" ON "orders" USING btree ("expires_at") WHERE "orders"."expires_at" IS NOT NULL;;--> statement-breakpoint
-- The shop's one settings row (bank details empty: the owner fills them in).
INSERT INTO "payment_settings" ("id") VALUES (1) ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Every earlier order was a bank transfer: give it its payment row.
INSERT INTO "payments" ("order_id", "method", "status", "amount_santim", "paid_at", "created_at", "updated_at")
SELECT o."id", 'bank_transfer',
  (CASE
    WHEN b."order_id" IS NOT NULL THEN 'paid'
    WHEN o."status" = 'cancelled' THEN 'cancelled'
    WHEN o."status" = 'expired' THEN 'expired'
    ELSE 'pending'
  END)::"payment_status",
  o."total_santim", b."confirmed_at", o."created_at", o."updated_at"
FROM "orders" o
LEFT JOIN "bank_transfer_payments" b ON b."order_id" = o."id"
WHERE o."payment_method" = 'bank_transfer';
