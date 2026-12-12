CREATE TABLE "crypto_day_prices" (
	"price_id" text NOT NULL,
	"day" date NOT NULL,
	"price_usd" double precision,
	CONSTRAINT "crypto_day_prices_price_id_day_pk" PRIMARY KEY("price_id","day")
);
