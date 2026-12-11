import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CHAINS, looksLikeSecret, normalizeAddress, type Chain, type WalletFamily } from '@board/shared';
import { loadConfig, loadEnv } from '../src/config';
import { createEvmProvider } from '../src/crypto/evm';
import { createLimiter } from '../src/crypto/http';
import { createPriceClient, priceId } from '../src/crypto/prices';
import { createSolanaProvider } from '../src/crypto/solana';
import { MissingKeyError, ProviderError, type ChainTransfer } from '../src/crypto/types';
import { rawToDecimal, usdMinorOf } from '../src/crypto/units';
import type { Db } from '../src/db/client';

// `npm run crypto:probe -w server -- <solana|ethereum> <address> [--record <dir>]`
// Reads holdings and up to three history pages of one public address from the live providers, with the keys from .env,
// and prints them with USD values. With --record every raw response body is written to <dir>/<n>-<method>.json, with
// the keys removed, ready to be turned into test fixtures. It never writes to the database.

const HISTORY_PAGES = 3;
const USAGE = 'Usage: npm run crypto:probe -w server -- <solana|ethereum> <address> [--record <dir>]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
let recordDir: string | null = null;
const recordAt = args.indexOf('--record');
if (recordAt >= 0) {
  recordDir = args[recordAt + 1] ?? fail(USAGE);
  args.splice(recordAt, 2);
}
const [chainArg, rawAddress, ...extra] = args;
const chain = CHAINS.find((candidate) => candidate === chainArg);
if (!chain || !rawAddress || extra.length > 0) fail(USAGE);
// Never echo the argument: it could be a private key or a seed phrase pasted by mistake.
if (looksLikeSecret(rawAddress))
  fail('That looks like a private key or a seed phrase. Only a public address is accepted.');
const family: WalletFamily = chain === 'solana' ? 'solana' : 'evm';
const address = normalizeAddress(family, rawAddress) ?? fail(`That isn’t a valid ${chain} address.`);

loadEnv();
// The probe never connects to the database, so a missing DATABASE_URL is not an error here.
const config = loadConfig({ ...process.env, DATABASE_URL: process.env.DATABASE_URL || 'unused' });
const keys = [config.heliusApiKey, config.alchemyApiKey].filter((key): key is string => key !== null);
const redact = (text: string): string => keys.reduce((safe, key) => safe.split(key).join('<key>'), text);

/** What the traced calls did, for the checks printed at the end. */
const trace: { methods: string[]; failure: { status: number; body: string } | null } = { methods: [], failure: null };
let recorded = 0;
if (recordDir) mkdirSync(resolve(recordDir), { recursive: true });

/** The JSON-RPC method of a request, or the DefiLlama path for a GET. */
function methodOf(input: Parameters<typeof fetch>[0], init: RequestInit | undefined): string {
  try {
    const { method } = JSON.parse(String(init?.body)) as { method?: unknown };
    if (typeof method === 'string') return method;
  } catch {
    // A GET has no body.
  }
  const path = new URL(String(input)).pathname.split('/').filter(Boolean);
  return path.slice(0, path[0] === 'prices' ? 2 : 1).join('-') || 'request';
}

/** The real `fetch`, remembering which methods were called and writing each response body to the record folder. */
const tracingFetch: typeof fetch = async (input, init) => {
  const method = methodOf(input, init);
  const response = await fetch(input, init);
  const body = redact(await response.clone().text());
  trace.methods.push(method);
  trace.failure = response.ok ? trace.failure : { status: response.status, body: body.slice(0, 500) };
  if (recordDir) writeFileSync(join(resolve(recordDir), `${++recorded}-${method}.json`), body);
  return response;
};

/** Stands in for the database: the Ethereum provider caches token metadata there, and the probe writes nothing. */
const noDb = {
  select: () => ({ from: () => ({ where: async () => [] }) }),
  insert: () => ({ values: () => ({ onConflictDoNothing: async () => undefined }) }),
} as unknown as Db;

const provider =
  chain === 'solana'
    ? createSolanaProvider({
        fetchImpl: tracingFetch,
        rpcUrl: config.heliusRpcUrl,
        apiKey: config.heliusApiKey,
        dasLimiter: createLimiter(600),
        rpcLimiter: createLimiter(150),
      })
    : createEvmProvider({
        fetchImpl: tracingFetch,
        urlTemplate: config.alchemyUrlTemplate,
        apiKey: config.alchemyApiKey,
        db: noDb,
        transfersLimiter: createLimiter(450),
        rpcLimiter: createLimiter(100),
      });
const prices = createPriceClient(tracingFetch, config.llamaUrl, createLimiter(300));

const usd = (cents: number): string => {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}$${Math.trunc(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
};

/** A message that is safe to print: never a key, and a failed HTTP reply's body when there is one. */
function readable(error: unknown): string {
  const message = redact(error instanceof Error ? error.message : String(error));
  const reply = trace.failure && error instanceof ProviderError ? ` The server said: ${trace.failure.body}` : '';
  return message + reply;
}

async function printHoldings(chain: Chain) {
  const holdings = await provider.holdings(address, chain);
  const quotes = await prices.current(holdings.map((h) => priceId(chain, h.token)));
  console.log(`\nHoldings (${holdings.length})`);
  for (const h of holdings) {
    const price = quotes.get(priceId(chain, h.token));
    const minor = price === undefined ? null : usdMinorOf(h.amountRaw, h.decimals, price);
    const value = minor === null ? 'no price' : `${usd(minor)} at $${price}`;
    console.log(`  ${h.symbol || '(no symbol)'}  ${rawToDecimal(h.amountRaw, h.decimals)}  ${value}  ${h.token}`);
  }
}

async function printHistory(chain: Chain) {
  const transfers: ChainTransfer[] = [];
  let cursor: string | null = null;
  for (let page = 1; page <= HISTORY_PAGES; page++) {
    const result = await provider.historyPage(address, chain, cursor);
    console.log(`  page ${page}: ${result.transfers.length} transfers, ${result.done ? 'caught up' : 'more to read'}`);
    transfers.push(...result.transfers);
    cursor = result.cursor;
    if (result.done) break;
  }
  const requests = transfers.map((t) => ({ id: priceId(chain, t.token), at: t.at }));
  const quotes = await prices.historical(requests);
  console.log(`\nLedger (${transfers.length} transfers)`);
  for (const t of transfers) {
    const price = quotes.get(`${priceId(chain, t.token)}@${t.at}`);
    const minor = price === undefined ? null : usdMinorOf(t.amountRaw, t.decimals, price);
    const value = minor === null ? 'no price' : usd(minor);
    console.log(
      `  ${t.at}  ${t.direction.padEnd(3)}  ${rawToDecimal(t.amountRaw, t.decimals)} ${t.symbol || t.token}  ${value}`,
    );
  }
}

/** What the history call did: not tried (the holdings failed first), answered, or failed with an error. */
type HistoryOutcome = { tried: false } | { tried: true; error: unknown };

/** Facts the research could not confirm, so the owner sees whether they hold for this key and plan. */
function printSolanaChecks(holdingsOk: boolean, history: HistoryOutcome) {
  console.log('\nChecks for Helius');
  if (!holdingsOk) console.log('  searchAssets nativeBalance: not checked, the holdings call failed.');
  else if (trace.methods.includes('getBalance'))
    console.log('  searchAssets nativeBalance: NOT returned, so the getBalance fallback was needed.');
  else console.log('  searchAssets nativeBalance: returned, no fallback needed.');

  if (!history.tried) {
    console.log('  getTransactionsForAddress: not checked, the holdings call failed first.');
    console.log('  maxSupportedTransactionVersion 0: not checked.');
  } else if (history.error === null) {
    console.log('  getTransactionsForAddress: answered on this plan.');
    console.log('  maxSupportedTransactionVersion 0: accepted.');
  } else {
    const message = readable(history.error);
    console.log(`  getTransactionsForAddress: NOT answered. ${message}`);
    console.log(
      /maxSupportedTransactionVersion|transaction version/i.test(message)
        ? '  maxSupportedTransactionVersion 0: REFUSED. The history call has to send another value.'
        : '  maxSupportedTransactionVersion 0: not decided, the call failed for another reason.',
    );
  }
}

console.log(`Probing ${chain} address ${address}${recordDir ? `, recording to ${resolve(recordDir)}` : ''}`);
let holdingsOk = false;
let history: HistoryOutcome = { tried: false };
try {
  await printHoldings(chain);
  holdingsOk = true;
  console.log('\nHistory');
  history = { tried: true, error: null };
  try {
    await printHistory(chain);
  } catch (error) {
    if (error instanceof MissingKeyError) throw error;
    history = { tried: true, error };
    console.log(`  History failed. ${readable(error)}`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(readable(error));
  process.exitCode = 1;
}
if (chain === 'solana' && trace.methods.length > 0) printSolanaChecks(holdingsOk, history);
if (recordDir) console.log(`\nRecorded ${recorded} responses.`);
