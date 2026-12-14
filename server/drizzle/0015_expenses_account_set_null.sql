ALTER TABLE "bills" DROP CONSTRAINT "bills_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "month_bills" DROP CONSTRAINT "month_bills_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;