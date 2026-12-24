CREATE TABLE "trade_images" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trade_id" uuid,
	"content_type" text NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trade_images" ADD CONSTRAINT "trade_images_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_images" ADD CONSTRAINT "trade_images_trade_fk" FOREIGN KEY ("trade_id","user_id") REFERENCES "public"."trades"("id","user_id") ON DELETE SET NULL ("trade_id");--> statement-breakpoint
CREATE INDEX "trade_images_trade" ON "trade_images" USING btree ("trade_id");--> statement-breakpoint
CREATE INDEX "trade_images_unused" ON "trade_images" USING btree ("user_id") WHERE "trade_id" is null;
