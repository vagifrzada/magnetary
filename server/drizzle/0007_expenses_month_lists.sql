CREATE TABLE "month_bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"month" text NOT NULL,
	"bill_id" uuid,
	"name" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"category_id" uuid NOT NULL,
	"account_id" uuid,
	"due_date" date NOT NULL,
	"dropped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "month_bills_due_in_month" CHECK (to_char("month_bills"."due_date", 'YYYY-MM') = "month_bills"."month"),
	CONSTRAINT "month_bills_amount_positive" CHECK ("month_bills"."amount_minor" > 0),
	CONSTRAINT "month_bills_dropped_from_bill" CHECK ("month_bills"."dropped_at" is null or "month_bills"."bill_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "month_bill_id" uuid;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_bills" ADD CONSTRAINT "month_bills_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "month_bills_bill_month" ON "month_bills" USING btree ("bill_id","month");--> statement-breakpoint
CREATE INDEX "month_bills_month" ON "month_bills" USING btree ("month");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_month_bill_id_month_bills_id_fk" FOREIGN KEY ("month_bill_id") REFERENCES "public"."month_bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tx_month_bill" ON "transactions" USING btree ("month_bill_id");--> statement-breakpoint
INSERT INTO "month_bills" ("month", "bill_id", "name", "amount_minor", "currency", "category_id", "account_id", "due_date")
SELECT m."month", b."id", b."name", b."amount_minor", b."currency", b."category_id", b."account_id",
	make_date(
		substr(m."month", 1, 4)::int,
		substr(m."month", 6, 2)::int,
		least(b."due_day", extract(day FROM to_date(m."month" || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::int)
	)
FROM (SELECT DISTINCT "bill_month" AS "month" FROM "transactions" WHERE "bill_id" IS NOT NULL AND "bill_month" IS NOT NULL) m
JOIN "bills" b ON (
	(b."active_from" IS NOT NULL AND b."active_from" <= to_date(m."month" || '-01', 'YYYY-MM-DD') AND b."archived_at" IS NULL AND (b."cadence" = 'monthly' OR b."due_month" = substr(m."month", 6, 2)::int))
	OR EXISTS (SELECT 1 FROM "transactions" t WHERE t."bill_id" = b."id" AND t."bill_month" = m."month")
);--> statement-breakpoint
UPDATE "transactions" t SET "month_bill_id" = mb."id" FROM "month_bills" mb WHERE t."bill_id" = mb."bill_id" AND t."bill_month" = mb."month";
