ALTER TYPE "public"."account_type" ADD VALUE 'wallet';--> statement-breakpoint
CREATE TABLE "token_meta" (
	"chain" text NOT NULL,
	"token" text NOT NULL,
	"symbol" text NOT NULL,
	"name" text NOT NULL,
	"decimals" integer NOT NULL,
	CONSTRAINT "token_meta_chain_token_pk" PRIMARY KEY("chain","token")
);
--> statement-breakpoint
CREATE TABLE "token_modes" (
	"chain" text NOT NULL,
	"token" text NOT NULL,
	"mode" text NOT NULL,
	CONSTRAINT "token_modes_chain_token_pk" PRIMARY KEY("chain","token"),
	CONSTRAINT "token_modes_mode" CHECK ("token_modes"."mode" in ('hidden', 'shown'))
);
--> statement-breakpoint
CREATE TABLE "wallet_chains" (
	"wallet_id" uuid NOT NULL,
	"chain" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"last_synced_at" timestamp with time zone,
	"history_done" boolean DEFAULT false NOT NULL,
	"cursor" text,
	CONSTRAINT "wallet_chains_wallet_id_chain_pk" PRIMARY KEY("wallet_id","chain"),
	CONSTRAINT "wallet_chains_chain" CHECK ("wallet_chains"."chain" in ('solana', 'ethereum')),
	CONSTRAINT "wallet_chains_status" CHECK ("wallet_chains"."status" in ('queued', 'syncing', 'ok', 'error'))
);
--> statement-breakpoint
CREATE TABLE "wallet_tokens" (
	"wallet_id" uuid NOT NULL,
	"chain" text NOT NULL,
	"token" text NOT NULL,
	"symbol" text NOT NULL,
	"name" text NOT NULL,
	"decimals" integer NOT NULL,
	"amount_raw" numeric(78, 0) NOT NULL,
	"price_usd" double precision,
	"value_usd_minor" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_tokens_wallet_id_chain_token_pk" PRIMARY KEY("wallet_id","chain","token")
);
--> statement-breakpoint
CREATE TABLE "wallet_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wallet_id" uuid NOT NULL,
	"chain" text NOT NULL,
	"tx_id" text NOT NULL,
	"seq" text NOT NULL,
	"token" text NOT NULL,
	"symbol" text NOT NULL,
	"decimals" integer NOT NULL,
	"direction" text NOT NULL,
	"amount_raw" numeric(78, 0) NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"usd_minor" bigint,
	"price_status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "wallet_transfers_direction" CHECK ("wallet_transfers"."direction" in ('in', 'out')),
	CONSTRAINT "wallet_transfers_price_status" CHECK ("wallet_transfers"."price_status" in ('pending', 'priced', 'missing'))
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"family" text NOT NULL,
	"address" text NOT NULL,
	CONSTRAINT "wallets_family" CHECK ("wallets"."family" in ('solana', 'evm'))
);
--> statement-breakpoint
ALTER TABLE "wallet_chains" ADD CONSTRAINT "wallet_chains_wallet_id_wallets_account_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_tokens" ADD CONSTRAINT "wallet_tokens_wallet_id_wallets_account_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_transfers" ADD CONSTRAINT "wallet_transfers_wallet_id_wallets_account_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_transfers_unique" ON "wallet_transfers" USING btree ("wallet_id","chain","tx_id","seq");--> statement-breakpoint
CREATE INDEX "wallet_transfers_tx" ON "wallet_transfers" USING btree ("chain","tx_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_family_address" ON "wallets" USING btree ("family","address");