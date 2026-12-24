// The way into the server under test. `createApp` answers a request listener for supertest that passes each request on to
// it with the test's clock, environment and fakes (src/test_hooks.rs reads them).
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { afterAll } from 'vitest';
import { testServerUrl } from '../global-setup';
import type { Clock } from './clock';
import type { Db } from './db';

export type AppDeps = {
  db: Db;
  clock: Clock;
  secureCookies: boolean;
  /** Answers the server's outbound calls. */
  fetchImpl: typeof fetch;
  /** Wins over the server's own environment while a request runs. */
  env: Record<string, string>;
};

export type Holding = {
  token: string;
  symbol: string;
  name: string;
  decimals: number;
  amountRaw: string;
  logo?: string;
};
export type ChainTransfer = {
  txId: string;
  seq: string;
  token: string;
  symbol: string;
  decimals: number;
  direction: 'in' | 'out';
  amountRaw: string;
  at: string;
};
export type HistoryPage = { transfers: ChainTransfer[]; cursor: string | null; done: boolean };
/** What reads a chain in `syncWallet`. A `ProviderError` it throws is shown on the wallet, any other error is not. */
export type ChainProvider = {
  holdings(address: string, chain: string): Promise<Holding[]>;
  historyPage(address: string, chain: string, cursor: string | null): Promise<HistoryPage>;
};
export class ProviderError extends Error {}

/** What stands in for the crypto module's sync queue and price client; without them a sync or a price does nothing. */
export type Fakes = {
  queue?: { enqueue(id: string): void };
  prices?: {
    current(ids: string[]): Promise<Map<string, number>>;
    historical(requests: { id: string; at: string }[]): Promise<Map<string, number>>;
  };
  chains?: { solana: ChainProvider; evm: ChainProvider };
};
type Entry = { deps: AppDeps; fakes: Fakes };

const target = new URL(testServerUrl());
const apps = new Map<string, Entry>();
const agent = new http.Agent({ keepAlive: true });

/** The fake price client's answer to `current` or `historical`, an error included. */
async function askPrices(call: string, ask: never, { prices }: Fakes): Promise<unknown> {
  try {
    const found = call === 'current' ? await prices?.current(ask) : await prices?.historical(ask);
    return Object.fromEntries(found ?? []);
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/** The fake provider's answer to `holdings` or `history`, an error included. */
async function askChain(call: string, body: string, { chains }: Fakes): Promise<unknown> {
  type Ask = { family: 'solana' | 'evm'; address: string; chain: string; cursor: string | null };
  const { family, address, chain, cursor } = JSON.parse(body) as Ask;
  try {
    const provider = chains![family];
    return await (call === 'holdings'
      ? provider.holdings(address, chain)
      : provider.historyPage(address, chain, cursor));
  } catch (error) {
    return { error: (error as Error).message, kind: error instanceof ProviderError ? 'provider' : 'other' };
  }
}

async function read(stream: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Answers the server's outbound calls from the test's `fetchImpl` and its fake price client. */
const upstream = http.createServer((req, res) => {
  void (async () => {
    const entry = apps.get(String(req.headers['x-test-app']))!;
    const url = String(req.headers['x-test-url']);
    const body = await read(req);
    try {
      if (url.startsWith('prices:')) {
        const ask = JSON.parse(body.toString()) as never;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(await askPrices(url.slice('prices:'.length), ask, entry.fakes)));
        return;
      }
      if (url.startsWith('chain:')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(await askChain(url.slice('chain:'.length), body.toString(), entry.fakes)));
        return;
      }
      const headers = Object.fromEntries(
        Object.entries(req.headers).filter(([name]) => !name.startsWith('x-test-') && name !== 'host'),
      ) as Record<string, string>;
      const file = /^image\//.test(headers['content-type'] ?? '');
      const sent = file ? new Uint8Array(body) : body.toString();
      const init = { method: req.method, headers, ...(body.length > 0 ? { body: sent } : {}) };
      const answer = await entry.deps.fetchImpl(url, init);
      res.statusCode = answer.status;
      answer.headers.forEach((value, name) => {
        if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(name)) res.setHeader(name, value);
      });
      res.end(Buffer.from(await answer.arrayBuffer()));
    } catch {
      // A fetch that rejects is a connection that breaks.
      req.socket.destroy();
    }
  })();
});
upstream.listen(0, '127.0.0.1');
upstream.unref();
afterAll(() => {
  upstream.closeAllConnections();
  upstream.close();
  agent.destroy();
});

function upstreamUrl(): string {
  const address = upstream.address();
  if (!address || typeof address === 'string') throw new Error('The upstream is not listening yet.');
  return `http://127.0.0.1:${address.port}/`;
}

function contextHeaders(id: string, deps: AppDeps): Record<string, string> {
  return {
    'x-test-app': id,
    'x-test-now': deps.clock.now().toISOString(),
    'x-test-env': JSON.stringify(deps.env),
    'x-test-upstream': upstreamUrl(),
    ...(deps.secureCookies ? { 'x-test-secure': '1' } : {}),
  };
}

function register(deps: AppDeps, fakes: Fakes): string {
  const id = randomUUID();
  apps.set(id, { deps, fakes });
  return id;
}

/** The wallets a request handed to the sync queue, which is asleep in a test. */
function reportEnqueued(header: unknown, fakes: Fakes): void {
  for (const wallet of String(header ?? '')
    .split(',')
    .filter(Boolean))
    fakes.queue?.enqueue(wallet);
}

/** Each app has its own login counters and caches. */
export function createApp(deps: AppDeps, fakes: Fakes = {}): http.RequestListener {
  const id = register(deps, fakes);
  return (req, res) => {
    const forward = http.request(
      {
        agent,
        host: target.hostname,
        port: target.port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, ...contextHeaders(id, deps) },
      },
      (answer) => {
        reportEnqueued(answer.headers['x-test-enqueued'], fakes);
        res.writeHead(answer.statusCode ?? 500, answer.rawHeaders);
        answer.pipe(res);
      },
    );
    forward.on('error', (error) => res.destroy(error));
    req.pipe(forward);
  };
}

/** `POST /__test/<op>` on the server with a test's clock, environment and fetch. */
export async function hook(
  op: string,
  body: string,
  deps: AppDeps,
  fakes: Fakes = {},
): Promise<Record<string, unknown>> {
  const res = await fetch(new URL(`/__test/${op}`, target), {
    method: 'POST',
    body,
    headers: { 'content-type': 'text/plain', ...contextHeaders(register(deps, fakes), deps) },
  });
  if (!res.ok) throw new Error(`/__test/${op} answered ${res.status}: ${await res.text()}`);
  reportEnqueued(res.headers.get('x-test-enqueued'), fakes);
  return (await res.json()) as Record<string, unknown>;
}

/** Every module's per-user defaults (the categories) for one user, as when they join. */
export async function seedUser(deps: AppDeps, userId: string): Promise<void> {
  await hook('seed-user', userId, deps);
}

/** What every module does when the server starts, before any job; `jobsEnabled` is `MAGNETARY_JOBS`. */
export async function boot(deps: AppDeps, jobsEnabled: boolean): Promise<void> {
  await hook('boot', jobsEnabled ? 'on' : 'off', deps);
}

/** One run of a module's job, or of what it does when the server starts. Rejects with the error it ended with. */
export async function runJob(
  deps: AppDeps,
  module: string,
  name: string,
  options: { start?: boolean; fakes?: Fakes } = {},
): Promise<void> {
  const body = JSON.stringify({ module, name, start: options.start ?? false });
  const { error } = await hook('job', body, deps, options.fakes);
  if (error !== null) throw new Error(String(error));
}

/** One run of a wallet's sync against the fake chains and prices. True when it stopped with history left. */
export async function syncWallet(deps: AppDeps, walletId: string, fakes: Fakes): Promise<boolean> {
  return (await hook('sync', walletId, deps, fakes)).more as boolean;
}
