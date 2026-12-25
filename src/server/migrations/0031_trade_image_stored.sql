ALTER TABLE "trade_images" ADD COLUMN "stored" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "trade_images" SET "stored" = true WHERE "trade_id" IS NOT NULL;
