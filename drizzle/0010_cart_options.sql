ALTER TABLE "delivery_zones" ADD COLUMN "free_delivery_over_santim" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "replace_if_out" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_free_delivery_not_negative" CHECK ("delivery_zones"."free_delivery_over_santim" >= 0);