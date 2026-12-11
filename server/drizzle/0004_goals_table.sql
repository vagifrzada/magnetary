CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"title" text NOT NULL,
	"target_hundredths" bigint,
	"unit" text DEFAULT '' NOT NULL,
	"current_hundredths" bigint DEFAULT 0 NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"moved_from" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goals_kind" CHECK ("goals"."kind" in ('week', 'month', 'year')),
	CONSTRAINT "goals_target_positive" CHECK ("goals"."target_hundredths" is null or "goals"."target_hundredths" > 0),
	CONSTRAINT "goals_current_not_negative" CHECK ("goals"."current_hundredths" >= 0),
	CONSTRAINT "goals_unit_needs_target" CHECK ("goals"."unit" = '' or "goals"."target_hundredths" is not null)
);
--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_moved_from_goals_id_fk" FOREIGN KEY ("moved_from") REFERENCES "public"."goals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goals_moved_from_unique" ON "goals" USING btree ("moved_from");--> statement-breakpoint
CREATE INDEX "goals_period_idx" ON "goals" USING btree ("kind","period","position");