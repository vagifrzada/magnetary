-- The most to lose in a day as a share of the balance, in hundredths of a percent; while it is set there is no fixed amount.
ALTER TABLE "trading_plans" ADD COLUMN "day_risk_bp" integer;
--> statement-breakpoint
-- The fixed amount was typed as a share of the capital, so it becomes that share.
UPDATE "trading_plans" SET "day_risk_bp" = round("day_loss_limit_minor" * 10000.0 / "capital_minor"), "day_loss_limit_minor" = NULL
WHERE "capital_minor" > 0 AND "day_loss_limit_minor" <= "capital_minor" AND round("day_loss_limit_minor" * 10000.0 / "capital_minor") > 0;
