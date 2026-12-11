CREATE TABLE "checklist_template_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"text" text NOT NULL,
	"position" integer NOT NULL,
	"active_from" date NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checklist_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"schedule" jsonb NOT NULL,
	"active_from" date,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checklist_templates_schedule_kind" CHECK ("checklist_templates"."schedule"->>'kind' in ('daily', 'weekdays', 'weekends', 'days'))
);
--> statement-breakpoint
ALTER TABLE "day_items" ADD COLUMN "template_item_id" uuid;--> statement-breakpoint
ALTER TABLE "day_items" ADD COLUMN "dropped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "checklist_template_items" ADD CONSTRAINT "checklist_template_items_template_id_checklist_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."checklist_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checklist_template_items_template" ON "checklist_template_items" USING btree ("template_id");--> statement-breakpoint
ALTER TABLE "day_items" ADD CONSTRAINT "day_items_template_item_id_checklist_template_items_id_fk" FOREIGN KEY ("template_item_id") REFERENCES "public"."checklist_template_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "day_items_template_item_day" ON "day_items" USING btree ("template_item_id","created_for");--> statement-breakpoint
ALTER TABLE "day_items" ADD CONSTRAINT "day_items_dropped_from_template" CHECK ("day_items"."dropped_at" is null or "day_items"."template_item_id" is not null);