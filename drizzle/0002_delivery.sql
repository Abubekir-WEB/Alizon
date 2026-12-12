ALTER TYPE "public"."order_status" ADD VALUE 'expired';--> statement-breakpoint
CREATE TABLE "delivery_slot_template_zones" (
	"template_id" integer NOT NULL,
	"zone_id" integer NOT NULL,
	CONSTRAINT "delivery_slot_template_zones_template_id_zone_id_pk" PRIMARY KEY("template_id","zone_id")
);
--> statement-breakpoint
CREATE TABLE "delivery_slot_templates" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "delivery_slot_templates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"weekday" smallint NOT NULL,
	"start_minute" smallint NOT NULL,
	"end_minute" smallint NOT NULL,
	"capacity" integer NOT NULL,
	"cutoff_minutes" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_slot_templates_time_unique" UNIQUE("weekday","start_minute","end_minute"),
	CONSTRAINT "delivery_slot_templates_weekday_range" CHECK ("delivery_slot_templates"."weekday" BETWEEN 1 AND 7),
	CONSTRAINT "delivery_slot_templates_time_range" CHECK (0 <= "delivery_slot_templates"."start_minute" AND "delivery_slot_templates"."start_minute" < "delivery_slot_templates"."end_minute" AND "delivery_slot_templates"."end_minute" <= 1440),
	CONSTRAINT "delivery_slot_templates_capacity_positive" CHECK ("delivery_slot_templates"."capacity" > 0),
	CONSTRAINT "delivery_slot_templates_cutoff_not_negative" CHECK ("delivery_slot_templates"."cutoff_minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "delivery_slot_zones" (
	"slot_id" integer NOT NULL,
	"zone_id" integer NOT NULL,
	CONSTRAINT "delivery_slot_zones_slot_id_zone_id_pk" PRIMARY KEY("slot_id","zone_id")
);
--> statement-breakpoint
CREATE TABLE "delivery_slots" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "delivery_slots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"capacity" integer NOT NULL,
	"cutoff_minutes" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"template_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_slots_template_starts_at_unique" UNIQUE("template_id","starts_at"),
	CONSTRAINT "delivery_slots_ends_after_start" CHECK ("delivery_slots"."ends_at" > "delivery_slots"."starts_at"),
	CONSTRAINT "delivery_slots_capacity_not_negative" CHECK ("delivery_slots"."capacity" >= 0),
	CONSTRAINT "delivery_slots_cutoff_not_negative" CHECK ("delivery_slots"."cutoff_minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "delivery_zone_translations" (
	"zone_id" integer NOT NULL,
	"locale" "locale" NOT NULL,
	"name" text NOT NULL,
	"neighborhoods" text DEFAULT '' NOT NULL,
	"needs_review" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_zone_translations_zone_id_locale_pk" PRIMARY KEY("zone_id","locale"),
	CONSTRAINT "delivery_zone_translations_name_not_blank" CHECK (length(trim("delivery_zone_translations"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "delivery_zones" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "delivery_zones_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"fee_santim" integer NOT NULL,
	"minimum_order_santim" integer NOT NULL,
	"search_aliases" text DEFAULT '' NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"notes" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_zones_slug_unique" UNIQUE("slug"),
	CONSTRAINT "delivery_zones_slug_format" CHECK ("delivery_zones"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "delivery_zones_fee_not_negative" CHECK ("delivery_zones"."fee_santim" >= 0),
	CONSTRAINT "delivery_zones_minimum_not_negative" CHECK ("delivery_zones"."minimum_order_santim" >= 0)
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "taken_from_stock" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_zone_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_slot_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_zone_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_zone_name_en" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "delivery_slot_template_zones" ADD CONSTRAINT "delivery_slot_template_zones_template_id_delivery_slot_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."delivery_slot_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_slot_template_zones" ADD CONSTRAINT "delivery_slot_template_zones_zone_id_delivery_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_slot_zones" ADD CONSTRAINT "delivery_slot_zones_slot_id_delivery_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."delivery_slots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_slot_zones" ADD CONSTRAINT "delivery_slot_zones_zone_id_delivery_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_slots" ADD CONSTRAINT "delivery_slots_template_id_delivery_slot_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."delivery_slot_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zone_translations" ADD CONSTRAINT "delivery_zone_translations_zone_id_delivery_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_slot_template_zones_zone_id_idx" ON "delivery_slot_template_zones" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "delivery_slot_zones_zone_id_idx" ON "delivery_slot_zones" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "delivery_slots_starts_at_idx" ON "delivery_slots" USING btree ("starts_at");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_zone_id_delivery_zones_id_fk" FOREIGN KEY ("delivery_zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_slot_id_delivery_slots_id_fk" FOREIGN KEY ("delivery_slot_id") REFERENCES "public"."delivery_slots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_delivery_slot_idx" ON "orders" USING btree ("delivery_slot_id","status");--> statement-breakpoint
CREATE INDEX "orders_expires_at_idx" ON "orders" USING btree ("expires_at") WHERE "orders"."status" = 'pending_payment' AND "orders"."expires_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_all_or_none" CHECK (num_nulls("orders"."delivery_zone_id", "orders"."delivery_slot_id", "orders"."delivery_zone_name", "orders"."delivery_zone_name_en", "orders"."delivery_starts_at", "orders"."delivery_ends_at") IN (0, 6));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_ends_after_start" CHECK ("orders"."delivery_ends_at" IS NULL OR "orders"."delivery_ends_at" > "orders"."delivery_starts_at");