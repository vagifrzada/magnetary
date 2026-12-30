import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The server under test: built by `npm test` with the `test-hooks` feature (src/test_hooks.rs). */
export const SERVER_BIN =
  process.env.SERVER_BIN ?? fileURLToPath(new URL('../../target/debug/magnetary-server', import.meta.url));

/** The settings a server under test gets. The empty ones keep the root .env from filling them in. */
export function serverEnv(databaseUrl: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: process.env.PATH ?? '',
    DATABASE_URL: databaseUrl,
    APP_TZ: 'Asia/Baku',
    MAGNETARY_JOBS: 'off',
    COOKIE_SECURE: '',
    MAGNETARY_OWNER_EMAIL: '',
    MAGNETARY_OWNER_NAME: '',
    MAGNETARY_PASSWORD_HASH: '',
    ALCHEMY_API_KEY: '',
    WEATHER_PLACE: '',
    WEATHER_LATITUDE: '',
    WEATHER_LONGITUDE: '',
    LLM_PROVIDER: '',
    // A bucket only a test's `fetchImpl` answers for.
    S3_ENDPOINT: 'http://storage.test',
    S3_BUCKET: 'files',
    S3_ACCESS_KEY_ID: 'test',
    S3_SECRET_ACCESS_KEY: 'test-secret',
    ...extra,
  };
}

/** Runs one of the server's commands (`migrate`, `seed`, …) on a database and answers what it printed. */
export function runServer(databaseUrl: string, args: string[], extra: Record<string, string> = {}): string {
  const done = spawnSync(SERVER_BIN, args, { env: serverEnv(databaseUrl, extra), encoding: 'utf8' });
  if (done.error) throw new Error(`${SERVER_BIN} did not run: ${done.error.message}. Build it with npm test.`);
  if (done.status !== 0) throw new Error(done.stderr.trim());
  return done.stdout;
}
