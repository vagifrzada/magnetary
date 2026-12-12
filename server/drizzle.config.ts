import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit runs from server/, so the root .env is one level up.
if (existsSync('../.env')) process.loadEnvFile('../.env');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://magnetary:magnetary@localhost:5433/magnetary' },
});
