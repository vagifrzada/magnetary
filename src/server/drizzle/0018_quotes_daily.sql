CREATE TABLE "daily_quotes" (
	"day" date PRIMARY KEY NOT NULL,
	"text" text NOT NULL,
	"author" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
