-- Accounts phase 1: users, sessions per user, one-time links, per-user settings, and user_id on every personal
-- table. Every existing row goes to one admin row, which bootstrapOwner completes from the env at boot.;--> statement-breakpoint
CREATE TABLE "auth_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "auth_links_kind" CHECK ("auth_links"."kind" in ('invite', 'reset'))
);--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text DEFAULT '' NOT NULL,
	"role" text NOT NULL,
	"disabled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_role" CHECK ("users"."role" in ('admin', 'member'))
);--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
INSERT INTO "users" ("email", "name", "password_hash", "role") VALUES ('owner@magnetary.local', 'Owner', '', 'admin');--> statement-breakpoint
INSERT INTO "user_settings" ("user_id") SELECT "id" FROM "users";--> statement-breakpoint
-- Sessions belonged to nobody: end them, the owner logs in once more.
DELETE FROM "sessions";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "user_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_links" ADD CONSTRAINT "auth_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_links" ADD CONSTRAINT "auth_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" DROP CONSTRAINT "categories_name_unique";--> statement-breakpoint
ALTER TABLE "checklist_template_items" DROP CONSTRAINT "checklist_template_items_template_id_checklist_templates_id_fk";--> statement-breakpoint
ALTER TABLE "day_items" DROP CONSTRAINT "day_items_template_item_id_checklist_template_items_id_fk";--> statement-breakpoint
ALTER TABLE "wallet_chains" DROP CONSTRAINT "wallet_chains_wallet_id_wallets_account_id_fk";--> statement-breakpoint
ALTER TABLE "wallet_tokens" DROP CONSTRAINT "wallet_tokens_wallet_id_wallets_account_id_fk";--> statement-breakpoint
ALTER TABLE "wallet_transfers" DROP CONSTRAINT "wallet_transfers_wallet_id_wallets_account_id_fk";--> statement-breakpoint
ALTER TABLE "wallets" DROP CONSTRAINT "wallets_account_id_accounts_id_fk";--> statement-breakpoint
ALTER TABLE "bills" DROP CONSTRAINT "bills_category_id_categories_id_fk";--> statement-breakpoint
ALTER TABLE "bills" DROP CONSTRAINT "bills_account_id_accounts_id_fk";--> statement-breakpoint
ALTER TABLE "month_bills" DROP CONSTRAINT "month_bills_bill_id_bills_id_fk";--> statement-breakpoint
ALTER TABLE "month_bills" DROP CONSTRAINT "month_bills_category_id_categories_id_fk";--> statement-breakpoint
ALTER TABLE "month_bills" DROP CONSTRAINT "month_bills_account_id_accounts_id_fk";--> statement-breakpoint
ALTER TABLE "goals" DROP CONSTRAINT "goals_moved_from_goals_id_fk";--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_account_id_accounts_id_fk";--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_category_id_categories_id_fk";--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_bill_id_bills_id_fk";--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_month_bill_id_month_bills_id_fk";--> statement-breakpoint
DROP INDEX "wallets_family_address";--> statement-breakpoint
DROP INDEX "month_bills_month";--> statement-breakpoint
DROP INDEX "goals_period_idx";--> statement-breakpoint
ALTER TABLE "token_modes" DROP CONSTRAINT "token_modes_chain_token_pk";--> statement-breakpoint
ALTER TABLE "day_notes" DROP CONSTRAINT "day_notes_pkey";--> statement-breakpoint
ALTER TABLE "month_notes" DROP CONSTRAINT "month_notes_pkey";--> statement-breakpoint
ALTER TABLE "networth_snapshots" DROP CONSTRAINT "networth_snapshots_pkey";--> statement-breakpoint
ALTER TABLE "checklist_template_items" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "checklist_template_items" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "checklist_template_items" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "checklist_templates" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "checklist_templates" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "checklist_templates" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "day_items" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "day_items" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "day_items" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "day_notes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "day_notes" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "day_notes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "token_modes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "token_modes" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "token_modes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_chains" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "wallet_chains" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "wallet_chains" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_tokens" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "wallet_tokens" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "wallet_tokens" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_transfers" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "wallet_transfers" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "wallet_transfers" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "wallets" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "wallets" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "bills" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "bills" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "month_bills" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "month_bills" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "month_bills" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "month_notes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "month_notes" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "month_notes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "goals" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "goals" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "accounts" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "categories" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "networth_snapshots" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "networth_snapshots" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "networth_snapshots" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "transactions" SET "user_id" = (SELECT "id" FROM "users");--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "day_notes" ADD CONSTRAINT "day_notes_user_id_date_pk" PRIMARY KEY("user_id","date");--> statement-breakpoint
ALTER TABLE "token_modes" ADD CONSTRAINT "token_modes_user_id_chain_token_pk" PRIMARY KEY("user_id","chain","token");--> statement-breakpoint
ALTER TABLE "month_notes" ADD CONSTRAINT "month_notes_user_id_month_pk" PRIMARY KEY("user_id","month");--> statement-breakpoint
ALTER TABLE "networth_snapshots" ADD CONSTRAINT "networth_snapshots_user_id_date_pk" PRIMARY KEY("user_id","date");--> statement-breakpoint
ALTER TABLE "checklist_template_items" ADD CONSTRAINT "checklist_template_items_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "checklist_templates" ADD CONSTRAINT "checklist_templates_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_account_user" UNIQUE("account_id","user_id");--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_name" UNIQUE("user_id","name");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "checklist_template_items" ADD CONSTRAINT "checklist_template_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklist_template_items" ADD CONSTRAINT "checklist_template_items_template_fk" FOREIGN KEY ("template_id","user_id") REFERENCES "public"."checklist_templates"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklist_templates" ADD CONSTRAINT "checklist_templates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_items" ADD CONSTRAINT "day_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_items" ADD CONSTRAINT "day_items_template_item_fk" FOREIGN KEY ("template_item_id","user_id") REFERENCES "public"."checklist_template_items"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_notes" ADD CONSTRAINT "day_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token_modes" ADD CONSTRAINT "token_modes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_chains" ADD CONSTRAINT "wallet_chains_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_chains" ADD CONSTRAINT "wallet_chains_wallet_fk" FOREIGN KEY ("wallet_id","user_id") REFERENCES "public"."wallets"("account_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_tokens" ADD CONSTRAINT "wallet_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_tokens" ADD CONSTRAINT "wallet_tokens_wallet_fk" FOREIGN KEY ("wallet_id","user_id") REFERENCES "public"."wallets"("account_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_transfers" ADD CONSTRAINT "wallet_transfers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_transfers" ADD CONSTRAINT "wallet_transfers_wallet_fk" FOREIGN KEY ("wallet_id","user_id") REFERENCES "public"."wallets"("account_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_account_fk" FOREIGN KEY ("account_id","user_id") REFERENCES "public"."accounts"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_category_fk" FOREIGN KEY ("category_id","user_id") REFERENCES "public"."categories"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_account_fk" FOREIGN KEY ("account_id","user_id") REFERENCES "public"."accounts"("id","user_id") ON DELETE SET NULL ("account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_bill_fk" FOREIGN KEY ("bill_id","user_id") REFERENCES "public"."bills"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_category_fk" FOREIGN KEY ("category_id","user_id") REFERENCES "public"."categories"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_account_fk" FOREIGN KEY ("account_id","user_id") REFERENCES "public"."accounts"("id","user_id") ON DELETE SET NULL ("account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_notes" ADD CONSTRAINT "month_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_moved_from_fk" FOREIGN KEY ("moved_from","user_id") REFERENCES "public"."goals"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "networth_snapshots" ADD CONSTRAINT "networth_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_fk" FOREIGN KEY ("account_id","user_id") REFERENCES "public"."accounts"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_fk" FOREIGN KEY ("category_id","user_id") REFERENCES "public"."categories"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_bill_fk" FOREIGN KEY ("bill_id","user_id") REFERENCES "public"."bills"("id","user_id") ON DELETE SET NULL ("bill_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_month_bill_fk" FOREIGN KEY ("month_bill_id","user_id") REFERENCES "public"."month_bills"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_user" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "checklist_templates_user" ON "checklist_templates" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "day_items_user_day" ON "day_items" USING btree ("user_id","created_for");--> statement-breakpoint
CREATE INDEX "transactions_user_date" ON "transactions" USING btree ("user_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_family_address" ON "wallets" USING btree ("user_id","family","address");--> statement-breakpoint
CREATE INDEX "month_bills_month" ON "month_bills" USING btree ("user_id","month");--> statement-breakpoint
CREATE INDEX "goals_period_idx" ON "goals" USING btree ("user_id","kind","period","position");
