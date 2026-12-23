CREATE TABLE "weather_reports" (
	"place_key" text PRIMARY KEY NOT NULL,
	"report" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
