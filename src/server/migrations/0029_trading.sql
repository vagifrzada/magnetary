CREATE TABLE "trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"symbol" text,
	"side" text,
	"pnl_minor" bigint NOT NULL,
	"fee_minor" bigint DEFAULT 0 NOT NULL,
	"margin_minor" bigint,
	"leverage" integer,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trades_id_user" UNIQUE("id","user_id"),
	CONSTRAINT "trades_side" CHECK ("trades"."side" in ('long', 'short')),
	CONSTRAINT "trades_whole_day" CHECK (("trades"."symbol" is null) = ("trades"."side" is null) and ("trades"."symbol" is not null or ("trades"."margin_minor" is null and "trades"."leverage" is null))),
	CONSTRAINT "trades_fee_not_negative" CHECK ("trades"."fee_minor" >= 0),
	CONSTRAINT "trades_margin_positive" CHECK ("trades"."margin_minor" > 0),
	CONSTRAINT "trades_leverage_positive" CHECK ("trades"."leverage" > 0)
);
--> statement-breakpoint
CREATE TABLE "trading_notes" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"body" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trading_notes_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "trading_plans" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"capital_minor" bigint,
	"month_target_minor" bigint,
	"day_loss_limit_minor" bigint
);
--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trading_notes" ADD CONSTRAINT "trading_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trading_plans" ADD CONSTRAINT "trading_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trades_user_date" ON "trades" USING btree ("user_id","date");
