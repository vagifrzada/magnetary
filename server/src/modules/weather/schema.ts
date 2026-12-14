import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import type { WeatherReport } from './openMeteo';

/** The latest forecast for each place (`placeKey`, "latitude,longitude"), as Open-Meteo gave it and was reduced. */
export const weatherReports = pgTable('weather_reports', {
  placeKey: text('place_key').primaryKey(),
  report: jsonb('report').$type<WeatherReport>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});
