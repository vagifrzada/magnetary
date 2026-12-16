CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_id_user" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "extra_category_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tags_user_name" ON "tags" USING btree ("user_id",lower("name"));
--> statement-breakpoint
UPDATE "transactions" SET "extra_category_ids" = "tag_ids", "tag_ids" = '{}'::uuid[] WHERE cardinality("tag_ids") > 0;
