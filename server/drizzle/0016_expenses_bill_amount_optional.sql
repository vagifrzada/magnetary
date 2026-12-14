ALTER TABLE "bills" ALTER COLUMN "amount_minor" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "month_bills" ALTER COLUMN "amount_minor" DROP NOT NULL;