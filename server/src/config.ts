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
  /** False only for BOARD_JOBS=off. */
  jobsEnabled: boolean;
  heliusApiKey: string | null;
  alchemyApiKey: string | null;
  heliusRpcUrl: string;
  /** `{slug}` is replaced by the chain's Alchemy network name. */
  alchemyUrlTemplate: string;
  llamaUrl: string;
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
    passwordHash: env.BOARD_PASSWORD_HASH ?? '',
    appTz,
    port: Number(env.PORT || 4000),
    secureCookies: env.COOKIE_SECURE === 'true',
    jobsEnabled: env.BOARD_JOBS !== 'off',
    heliusApiKey: env.HELIUS_API_KEY || null,
    alchemyApiKey: env.ALCHEMY_API_KEY || null,
    heliusRpcUrl: env.HELIUS_RPC_URL || 'https://mainnet.helius-rpc.com',
    alchemyUrlTemplate: env.ALCHEMY_URL_TEMPLATE || 'https://{slug}.g.alchemy.com/v2',
    llamaUrl: env.LLAMA_URL || 'https://coins.llama.fi',
  };
}
