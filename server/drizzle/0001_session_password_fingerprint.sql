-- Sessions made before this migration carry no password fingerprint, so end them: the owner logs in again.
DELETE FROM "sessions";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "password_fingerprint" text NOT NULL;
