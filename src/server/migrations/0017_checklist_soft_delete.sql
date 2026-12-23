ALTER TABLE "checklist_template_items" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "checklist_templates" ADD COLUMN "deleted_at" timestamp with time zone;