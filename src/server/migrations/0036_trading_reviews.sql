-- What the assistant made of a period's results and notes: the last review of each period. `basis` is a hash of what it
-- read, so the page can say that something changed since.
CREATE TABLE "trading_reviews" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"body" jsonb NOT NULL,
	"basis" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trading_reviews_user_id_kind_period_pk" PRIMARY KEY("user_id","kind","period"),
	CONSTRAINT "trading_reviews_kind" CHECK ("trading_reviews"."kind" in ('day', 'week', 'month', 'year'))
);
--> statement-breakpoint
ALTER TABLE "trading_reviews" ADD CONSTRAINT "trading_reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
