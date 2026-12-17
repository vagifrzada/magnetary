CREATE TYPE "public"."account_type" AS ENUM('bank', 'cash');--> statement-breakpoint
CREATE TYPE "public"."bill_cadence" AS ENUM('monthly', 'yearly');--> statement-breakpoint
CREATE TYPE "public"."category_kind" AS ENUM('expense', 'income', 'system');--> statement-breakpoint
CREATE TYPE "public"."tx_kind" AS ENUM('expense', 'income', 'transfer', 'correction', 'from_crypto', 'to_crypto');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"type" "account_type" NOT NULL,
	"currency" text NOT NULL,
	"opening_balance_minor" bigint NOT NULL,
	"opened_on" date NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"category_id" uuid NOT NULL,
	"account_id" uuid,
	"cadence" "bill_cadence" NOT NULL,
	"due_day" integer NOT NULL,
	"due_month" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bills_yearly_month" CHECK (("bills"."cadence" = 'yearly') = ("bills"."due_month" is not null)),
	CONSTRAINT "bills_due_day_range" CHECK ("bills"."due_day" between 1 and 31),
	CONSTRAINT "bills_due_month_range" CHECK ("bills"."due_month" between 1 and 12)
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" "category_kind" NOT NULL,
	"limit_minor" bigint,
	"limit_currency" text,
	"position" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	CONSTRAINT "categories_name_unique" UNIQUE("name"),
	CONSTRAINT "categories_limit_pair" CHECK (("categories"."limit_minor" is null) = ("categories"."limit_currency" is null)),
	CONSTRAINT "categories_limit_currency" CHECK ("categories"."limit_currency" in ('USD', 'AZN'))
);
--> statement-breakpoint
CREATE TABLE "day_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_for" date NOT NULL,
	"text" text NOT NULL,
	"completed_on" date,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "day_notes" (
	"date" date PRIMARY KEY NOT NULL,
	"body" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fx_rates" (
	"date" date NOT NULL,
	"code" text NOT NULL,
	"azn_per_unit" numeric(18, 8) NOT NULL,
	CONSTRAINT "fx_rates_date_code_pk" PRIMARY KEY("date","code")
);
--> statement-breakpoint
CREATE TABLE "networth_snapshots" (
	"date" date PRIMARY KEY NOT NULL,
	"total_usd_minor" bigint NOT NULL,
	"banks_usd_minor" bigint NOT NULL,
	"crypto_usd_minor" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" "tx_kind" NOT NULL,
	"amount_minor" bigint NOT NULL,
	"original_amount_minor" bigint,
	"original_currency" text,
	"category_id" uuid,
	"date" date NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"transfer_group_id" uuid,
	"bill_id" uuid,
	"bill_month" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_original_pair" CHECK (("transactions"."original_amount_minor" is null) = ("transactions"."original_currency" is null))
);
--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tx_bill_month" ON "transactions" USING btree ("bill_id","bill_month");