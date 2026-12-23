ALTER TABLE "bills" ADD COLUMN "active_from" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
UPDATE "bills" SET "active_from" = date_trunc('month', "created_at")::date WHERE "active";
