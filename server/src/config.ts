import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnvFile = fileURLToPath(new URL('../../.env', import.meta.url));

/** Loads the repo's root .env when it exists. Variables already set in the environment win. */
export function loadEnv(): void {
  if (existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);
}

export type Config = {
  databaseUrl: string;
  passwordHash: string;
  appTz: string;
  port: number;
  secureCookies: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  loadEnv();
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.');
  return {
    databaseUrl: env.DATABASE_URL,
    passwordHash: env.BOARD_PASSWORD_HASH ?? '',
    appTz: env.APP_TZ || 'Asia/Baku',
    port: Number(env.PORT || 4000),
    secureCookies: env.COOKIE_SECURE === 'true',
  };
}
