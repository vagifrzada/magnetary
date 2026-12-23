ALTER TABLE "bills" ADD COLUMN "group_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "month_bills" ADD COLUMN "group_name" text DEFAULT '' NOT NULL;