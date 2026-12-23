import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
import { assertTestDatabase } from './db-guard';
import { runServer, SERVER_BIN, serverEnv } from './support/server';

const DEFAULT_TEST_DATABASE_URL = 'postgres://magnetary:magnetary@localhost:5433/magnetary_test';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));

function baseDatabaseUrl(): string {
  // Variables already in the shell win over the root .env.
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
  return process.env.TEST_DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
}

/** Each test worker empties and fills its own database (magnetary_test_1, …) behind its own server. */
function workerDatabaseUrl(worker: number): string {
  const url = new URL(baseDatabaseUrl());
  url.pathname += `_${worker}`;
  return url.toString();
}

const worker = () => Number(process.env.VITEST_POOL_ID ?? 1);

export const testDatabaseUrl = (): string => workerDatabaseUrl(worker());

/** Where this worker's server listens. */
export const testServerUrl = (): string => (JSON.parse(process.env.TEST_SERVER_URLS ?? '[]') as string[])[worker() - 1]!;

/** Creates the database named in `url` when it does not exist yet. */
export async function ensureDatabase(url: string): Promise<void> {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  const client = new Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) {
      await client.query(`create database "${name.replaceAll('"', '""')}"`);
    }
  } catch (error) {
    // Another run may have created it between the check and the create.
    if ((error as { code?: string }).code !== '42P04') throw error;
  } finally {
    await client.end();
  }
}

/** Any fixed number: the advisory lock one server test run holds while it runs. */
const TEST_RUN_LOCK = 7_243_100_001;

/**
 * Holds the test databases for this run until the returned release is called. Every file empties and refills the same
 * tables, so a second run at the same time (another terminal, a background run) corrupts both: it waits here instead.
 * The lock lives on its own connection, so a killed run frees it when that connection drops.
 */
export async function lockTestDatabase(url: string): Promise<() => Promise<void>> {
  const client = new Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query<{ locked: boolean }>('select pg_try_advisory_lock($1) as locked', [
    TEST_RUN_LOCK,
  ]);
  if (!rows[0]?.locked) {
    console.log('Another server test run is using the test database; waiting for it to finish…');
    await client.query('select pg_advisory_lock($1)', [TEST_RUN_LOCK]);
  }
  return async () => {
    await client.query('select pg_advisory_unlock($1)', [TEST_RUN_LOCK]);
    await client.end();
  };
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/** Migrates a worker's database and starts a server under test on it; answers its address. */
async function startServer(databaseUrl: string, running: ChildProcess[]): Promise<string> {
  await ensureDatabase(databaseUrl);
  runServer(databaseUrl, ['migrate']);
  const port = await freePort();
  const server = spawn(SERVER_BIN, [], {
    // The owner is only read while the admin row has no password, as in an empty database.
    env: serverEnv(databaseUrl, {
      PORT: String(port),
      MAGNETARY_OWNER_EMAIL: 'boot@test.local',
      MAGNETARY_PASSWORD_HASH: 'none',
    }),
    stdio: ['ignore', 'ignore', process.env.TEST_SERVER_LOG ? 'inherit' : 'ignore'],
  });
  running.push(server);
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15_000;
  const isUp = () => fetch(`${url}/api/health`).then((res) => res.ok, () => false); // prettier-ignore
  while (!(await isUp())) {
    if (Date.now() > deadline || server.exitCode !== null)
      throw new Error('The server under test did not start. Run with TEST_SERVER_LOG=1 to see why.');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return url;
}

export default async function setup({ config }: TestProject): Promise<() => Promise<void>> {
  const base = baseDatabaseUrl();
  assertTestDatabase(base);
  await ensureDatabase(base);
  const release = await lockTestDatabase(base);
  const running: ChildProcess[] = [];
  const stop = async () => {
    for (const server of running) server.kill();
    await release();
  };
  try {
    const urls: string[] = [];
    for (let id = 1; id <= config.maxWorkers; id++) urls.push(await startServer(workerDatabaseUrl(id), running));
    process.env.TEST_SERVER_URLS = JSON.stringify(urls);
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
