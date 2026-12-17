CREATE TYPE "public"."banner_occasion" AS ENUM('enkutatash', 'meskel', 'genna', 'fasika', 'eid_al_fitr', 'eid_al_adha', 'mawlid', 'ramadan', 'irreecha', 'fasting_season', 'custom');--> statement-breakpoint
CREATE TYPE "public"."banner_override" AS ENUM('none', 'force_on', 'force_off');--> statement-breakpoint
CREATE TYPE "public"."banner_placement" AS ENUM('home_hero', 'category_top', 'cart', 'checkout_side');--> statement-breakpoint
CREATE TYPE "public"."banner_status" AS ENUM('draft', 'scheduled', 'archived');--> statement-breakpoint
CREATE TYPE "public"."banner_theme" AS ENUM('coffee', 'indigo', 'teff', 'sky');--> statement-breakpoint
CREATE TABLE "banner_translations" (
	"banner_id" integer NOT NULL,
	"locale" "locale" NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"button_text" text,
	"image_alt" text,
	"needs_review" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "banner_translations_banner_id_locale_pk" PRIMARY KEY("banner_id","locale"),
	CONSTRAINT "banner_translations_title_length" CHECK (char_length(trim("banner_translations"."title")) BETWEEN 1 AND 60),
	CONSTRAINT "banner_translations_subtitle_length" CHECK (char_length("banner_translations"."subtitle") <= 120),
	CONSTRAINT "banner_translations_button_length" CHECK (char_length("banner_translations"."button_text") <= 24),
	CONSTRAINT "banner_translations_alt_length" CHECK (char_length("banner_translations"."image_alt") <= 120)
);
--> statement-breakpoint
CREATE TABLE "banners" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "banners_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"occasion" "banner_occasion" NOT NULL,
	"status" "banner_status" DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"override" "banner_override" DEFAULT 'none' NOT NULL,
	"placement" "banner_placement" NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"theme" "banner_theme" NOT NULL,
	"link_category_id" integer,
	"link_product_id" integer,
	"link_query" text,
	"image_key" text,
	"deliver_by" date,
	"review_note" text,
	"created_by" integer NOT NULL,
	"updated_by" integer NOT NULL,
	"approved_by" integer,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "banners_ends_after_start" CHECK ("banners"."ends_at" > "banners"."starts_at"),
	CONSTRAINT "banners_priority_range" CHECK ("banners"."priority" BETWEEN 0 AND 100),
	CONSTRAINT "banners_one_link" CHECK (num_nonnulls("banners"."link_category_id", "banners"."link_product_id", "banners"."link_query") <= 1),
	CONSTRAINT "banners_scheduled_is_approved" CHECK ("banners"."status" <> 'scheduled' OR ("banners"."approved_by" IS NOT NULL AND "banners"."approved_at" IS NOT NULL)),
	CONSTRAINT "banners_review_note_length" CHECK (char_length("banners"."review_note") <= 300)
);
--> statement-breakpoint
ALTER TABLE "banner_translations" ADD CONSTRAINT "banner_translations_banner_id_banners_id_fk" FOREIGN KEY ("banner_id") REFERENCES "public"."banners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_link_category_id_categories_id_fk" FOREIGN KEY ("link_category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_link_product_id_products_id_fk" FOREIGN KEY ("link_product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_created_by_admin_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_updated_by_admin_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_approved_by_admin_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "banners_placement_status_idx" ON "banners" USING btree ("placement","status");