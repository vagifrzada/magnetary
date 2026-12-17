import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnvFile = fileURLToPath(new URL('../../../.env', import.meta.url));

/** Loads the repo's root .env when it exists. Variables already set in the environment win. */
export function loadEnv(): void {
  if (existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);
}

export type Config = {
  databaseUrl: string;
  /** Only read to finish setting up the owner account (see bootstrapOwner). */
  passwordHash: string;
  ownerEmail: string;
  ownerName: string;
  appTz: string;
  port: number;
  secureCookies: boolean;
  /** False only for MAGNETARY_JOBS=off. */
  jobsEnabled: boolean;
};

/** Throws when `timeZone` is not an IANA zone the runtime knows. */
function assertTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    throw new Error(`APP_TZ "${timeZone}" is not a valid time zone.`);
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  loadEnv();
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.');
  const appTz = env.APP_TZ || 'Asia/Baku';
  assertTimeZone(appTz);
  return {
    databaseUrl: env.DATABASE_URL,
    passwordHash: env.MAGNETARY_PASSWORD_HASH ?? '',
    ownerEmail: env.MAGNETARY_OWNER_EMAIL ?? '',
    ownerName: env.MAGNETARY_OWNER_NAME || 'Owner',
    appTz,
    port: Number(env.PORT || 4000),
    secureCookies: env.COOKIE_SECURE === 'true',
    jobsEnabled: env.MAGNETARY_JOBS !== 'off',
  };
}
