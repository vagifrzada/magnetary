import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../src/db/client';
import { tokenMeta } from '../src/db/schema';
import { ALCHEMY_SLUG, createEvmProvider, evmLedger, type AssetTransfer } from '../src/modules/crypto/evm';
import { createLimiter, type Limiter } from '../src/modules/crypto/http';
import { MissingKeyError, ProviderError } from '../src/modules/crypto/types';
import { resetDb, testDeps } from './helpers';

const WALLET = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';
const OTHER = '0x28c6c06298d514db089934071355e5743bf21d60';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';
const LINK = '0x514910771af9ca656af840dff83e8264ecf986ca';
const KEY = 'SECRET-alchemy-key';
const URL_TEMPLATE = 'https://{slug}.alchemy.test/v2';
const URL = `https://eth-mainnet.alchemy.test/v2/${KEY}`;

const HEAD = '0x1000000';
const AFTER_HEAD = '0x1000001';

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures/crypto', name), 'utf8'));
const rpc = (result: unknown) => ({ jsonrpc: '2.0', id: 1, result });
const reply = (body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });

type Call = { url: string; init: RequestInit; body: { method: string; params: any } };

/** A fetch that records every request and answers with `handler(call)`. */
const serverFor = (handler: (call: Call) => unknown) => {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), init: init!, body: JSON.parse(String(init!.body)) };
    calls.push(call);
    return reply(handler(call));
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
};

/** A limiter that counts how many calls go through it. */
const countingLimiter = () => {
  const limiter = createLimiter(0);
  const counted = Object.assign(((fn) => (counted.count++, limiter(fn))) as Limiter, { count: 0 });
  return counted;
};

let db: Db;

beforeAll(async () => {
  db = (await testDeps()).db;
});

beforeEach(async () => {
  await resetDb(db);
});

const providerFor = (
  fetchImpl: typeof fetch,
  extra: Partial<{ apiKey: string | null; transfersLimiter: Limiter; rpcLimiter: Limiter }> = {},
) =>
  createEvmProvider({
    fetchImpl,
    urlTemplate: URL_TEMPLATE,
    apiKey: KEY,
    db,
    transfersLimiter: createLimiter(0),
    rpcLimiter: createLimiter(0),
    ...extra,
  });

/** The error a call rejects with; fails the test when it resolves. */
const failure = (call: Promise<unknown>) =>
  call.then(
    () => Promise.reject(new Error('Expected the call to reject.')),
    (e: unknown) => e as Error,
  );

const ETH_HOLDING = {
  token: 'native',
  symbol: 'ETH',
  name: 'Ethereum',
  decimals: 18,
  amountRaw: '100000000000000000',
};
const USDC_HOLDING = {
  token: USDC,
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  amountRaw: '1000000',
  logo: 'https://static.alchemyapi.io/images/assets/3408.png',
};

/** What Alchemy answers for the holdings calls, from the recorded shapes. */
const holdingsServer = (overrides: Partial<Record<string, (call: Call) => unknown>> = {}) =>
  serverFor((call) => {
    const answer = overrides[call.body.method];
    if (answer) return answer(call);
    switch (call.body.method) {
      case 'eth_getBalance':
        return fixture('alchemy-balance.json');
      case 'alchemy_getTokenBalances':
        return fixture('alchemy-token-balances.json');
      case 'alchemy_getTokenMetadata':
        return fixture('alchemy-token-metadata.json');
      default:
        throw new Error(`Unexpected method ${call.body.method}`);
    }
  });

describe('ALCHEMY_SLUG', () => {
  it('names the Ethereum mainnet network', () => {
    expect(ALCHEMY_SLUG).toEqual({ ethereum: 'eth-mainnet' });
  });
});

describe('holdings', () => {
  it('lists ETH and the tokens with a balance, skipping a zero balance and an entry that failed', async () => {
    const { fetchImpl, calls } = holdingsServer();
    const holdings = await providerFor(fetchImpl).holdings(WALLET, 'ethereum');
    expect(holdings).toEqual([ETH_HOLDING, USDC_HOLDING]);
    expect(calls.map((call) => call.url)).toEqual(Array(3).fill(URL));
    expect(calls.map((call) => call.init.method)).toEqual(Array(3).fill('POST'));
    expect(calls.map((call) => call.body)).toEqual([
      { jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [WALLET, 'latest'] },
      { jsonrpc: '2.0', id: 1, method: 'alchemy_getTokenBalances', params: [WALLET, 'erc20', { maxCount: 100 }] },
      { jsonrpc: '2.0', id: 1, method: 'alchemy_getTokenMetadata', params: [USDC] },
    ]);
  });

  it('leaves ETH out when the balance is zero', async () => {
    const { fetchImpl } = holdingsServer({
      eth_getBalance: () => rpc('0x0'),
      alchemy_getTokenBalances: () => rpc({ address: WALLET, tokenBalances: [] }),
    });
    expect(await providerFor(fetchImpl).holdings(WALLET, 'ethereum')).toEqual([]);
  });

  it('looks a contract up once: the second call reads token_meta and sends no metadata request', async () => {
    const { fetchImpl, calls } = holdingsServer();
    const provider = providerFor(fetchImpl);
    await provider.holdings(WALLET, 'ethereum');
    const again = await provider.holdings(WALLET, 'ethereum');
    expect(again).toEqual([ETH_HOLDING, USDC_HOLDING]);
    expect(calls.filter((call) => call.body.method === 'alchemy_getTokenMetadata')).toHaveLength(1);
    expect(await db.select().from(tokenMeta)).toEqual([
      { chain: 'ethereum', token: USDC, symbol: 'USDC', name: 'USD Coin', decimals: 6, logo: USDC_HOLDING.logo },
    ]);
  });

  it('uses a stored token_meta row without asking Alchemy', async () => {
    await db
      .insert(tokenMeta)
      .values({
        chain: 'ethereum',
        token: USDC,
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
        logo: USDC_HOLDING.logo,
      });
    const { fetchImpl, calls } = holdingsServer();
    expect(await providerFor(fetchImpl).holdings(WALLET, 'ethereum')).toEqual([ETH_HOLDING, USDC_HOLDING]);
    expect(calls.map((call) => call.body.method)).toEqual(['eth_getBalance', 'alchemy_getTokenBalances']);
  });

  it('follows the page key and keeps every digit of a balance above 2^53', async () => {
    const { fetchImpl, calls } = holdingsServer({
      alchemy_getTokenBalances: ({ body }) =>
        body.params[2].pageKey
          ? rpc({ address: WALLET, tokenBalances: [{ contractAddress: USDC, tokenBalance: '0x0f4240' }] })
          : rpc({
              address: WALLET,
              pageKey: 'next-page',
              tokenBalances: [
                { contractAddress: LINK.toUpperCase().replace('0X', '0x'), tokenBalance: '0x20000000000001' },
              ],
            }),
      alchemy_getTokenMetadata: ({ body }) =>
        body.params[0] === LINK
          ? rpc({ name: 'ChainLink Token', symbol: 'LINK', decimals: 18, logo: null })
          : fixture('alchemy-token-metadata.json'),
    });
    const holdings = await providerFor(fetchImpl).holdings(WALLET, 'ethereum');
    expect(holdings).toEqual([
      ETH_HOLDING,
      { token: LINK, symbol: 'LINK', name: 'ChainLink Token', decimals: 18, amountRaw: '9007199254740993' },
      USDC_HOLDING,
    ]);
    const balanceCalls = calls.filter((call) => call.body.method === 'alchemy_getTokenBalances');
    expect(balanceCalls.map((call) => call.body.params[2])).toEqual([
      { maxCount: 100 },
      { maxCount: 100, pageKey: 'next-page' },
    ]);
  });

  it('reads an empty hex balance as zero', async () => {
    const { fetchImpl } = holdingsServer({
      alchemy_getTokenBalances: () =>
        rpc({ address: WALLET, tokenBalances: [{ contractAddress: USDC, tokenBalance: '0x' }] }),
    });
    expect(await providerFor(fetchImpl).holdings(WALLET, 'ethereum')).toEqual([ETH_HOLDING]);
  });

  it('skips a token whose metadata has no decimals, and does not store it', async () => {
    const { fetchImpl } = holdingsServer({
      alchemy_getTokenBalances: () =>
        rpc({
          address: WALLET,
          tokenBalances: [
            { contractAddress: DAI, tokenBalance: '0x01' },
            { contractAddress: USDC, tokenBalance: '0x0f4240' },
          ],
        }),
      alchemy_getTokenMetadata: ({ body }) =>
        body.params[0] === DAI
          ? rpc({ name: 'Spam', symbol: 'SPAM', decimals: null, logo: null })
          : fixture('alchemy-token-metadata.json'),
    });
    expect(await providerFor(fetchImpl).holdings(WALLET, 'ethereum')).toEqual([ETH_HOLDING, USDC_HOLDING]);
    expect(await db.select().from(tokenMeta).where(eq(tokenMeta.token, DAI))).toEqual([]);
  });

  it('strips a NUL character from a token name and symbol before storing it, and still lists the token', async () => {
    const { fetchImpl } = holdingsServer({
      alchemy_getTokenMetadata: () => rpc({ name: 'US\u0000D Coin', symbol: 'SP\u0000AM\u0000', decimals: 6 }),
    });
    expect(await providerFor(fetchImpl).holdings(WALLET, 'ethereum')).toEqual([
      ETH_HOLDING,
      { ...USDC_HOLDING, symbol: 'SPAM', name: 'USD Coin', logo: undefined },
    ]);
    expect(await db.select().from(tokenMeta).where(eq(tokenMeta.token, USDC))).toEqual([
      { chain: 'ethereum', token: USDC, symbol: 'SPAM', name: 'USD Coin', decimals: 6, logo: null },
    ]);
  });

  it('leaves out a token whose metadata Alchemy refuses or answers with null, and lists the others', async () => {
    for (const refusal of [
      { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Contract not supported' } },
      { jsonrpc: '2.0', id: 1, result: null },
    ]) {
      const { fetchImpl } = holdingsServer({
        alchemy_getTokenBalances: () =>
          rpc({
            address: WALLET,
            tokenBalances: [
              { contractAddress: DAI, tokenBalance: '0x01' },
              { contractAddress: USDC, tokenBalance: '0x0f4240' },
            ],
          }),
        alchemy_getTokenMetadata: ({ body }) =>
          body.params[0] === DAI ? refusal : fixture('alchemy-token-metadata.json'),
      });
      expect(await providerFor(fetchImpl).holdings(WALLET, 'ethereum')).toEqual([ETH_HOLDING, USDC_HOLDING]);
      expect(await db.select().from(tokenMeta).where(eq(tokenMeta.token, DAI))).toEqual([]);
    }
  });

  it('still fails the call when the metadata request itself fails over HTTP', async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const { method } = JSON.parse(String(init!.body));
      if (method === 'alchemy_getTokenMetadata') return new Response('denied', { status: 401 });
      return reply(
        method === 'eth_getBalance' ? fixture('alchemy-balance.json') : fixture('alchemy-token-balances.json'),
      );
    }) as unknown as typeof fetch;
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'ethereum'));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toContain('HTTP 401');
  });

  it('sends every holdings call through the RPC limiter, not the transfers one', async () => {
    const { fetchImpl } = holdingsServer();
    const transfersLimiter = countingLimiter();
    const rpcLimiter = countingLimiter();
    await providerFor(fetchImpl, { transfersLimiter, rpcLimiter }).holdings(WALLET, 'ethereum');
    expect(transfersLimiter.count).toBe(0);
    expect(rpcLimiter.count).toBe(3);
  });
});

describe('evmLedger', () => {
  const [outEth, outUsdc] = fixture('alchemy-transfers-from-page1.json').result.transfers as AssetTransfer[];
  const [inUsdc, inInternal] = fixture('alchemy-transfers-to.json').result.transfers as AssetTransfer[];

  it('records an incoming USDC transfer with its 6 decimals', () => {
    expect(evmLedger([inUsdc!], WALLET, 'ethereum')).toEqual([
      {
        txId: `0x${'d'.repeat(64)}`,
        seq: `0x${'d'.repeat(64)}:log:2`,
        token: USDC,
        symbol: 'USDC',
        decimals: 6,
        direction: 'in',
        amountRaw: '25000000',
        at: '2026-08-06T12:34:56.000Z',
      },
    ]);
  });

  it('records an outgoing ETH transfer as native', () => {
    expect(evmLedger([outEth!], WALLET, 'ethereum')).toEqual([
      {
        txId: `0x${'a'.repeat(64)}`,
        seq: `0x${'a'.repeat(64)}:external`,
        token: 'native',
        symbol: 'ETH',
        decimals: 18,
        direction: 'out',
        amountRaw: '500000000000000000',
        at: '2026-08-06T12:34:56.000Z',
      },
    ]);
  });

  it('records an internal ETH receipt as an incoming native transfer', () => {
    expect(evmLedger([inInternal!], WALLET, 'ethereum')).toEqual([
      {
        txId: `0x${'e'.repeat(64)}`,
        seq: `0x${'e'.repeat(64)}:internal:0`,
        token: 'native',
        symbol: 'ETH',
        decimals: 18,
        direction: 'in',
        amountRaw: '1000000000000000000',
        at: '2026-08-06T12:34:56.000Z',
      },
    ]);
  });

  it('records nothing for a zero-value contract call', () => {
    const call = { ...outEth!, rawContract: { ...outEth!.rawContract, value: '0x0' } };
    expect(evmLedger([call], WALLET, 'ethereum')).toEqual([]);
  });

  it('records nothing for a transfer to the wallet itself', () => {
    expect(evmLedger([{ ...outEth!, to: WALLET.toUpperCase().replace('0X', '0x') }], WALLET, 'ethereum')).toEqual([]);
  });

  it('records nothing for a transfer between two other addresses', () => {
    expect(evmLedger([{ ...outEth!, from: OTHER, to: LINK }], WALLET, 'ethereum')).toEqual([]);
  });

  it('keeps every digit of an amount above 2^53', () => {
    const big = { ...outUsdc!, rawContract: { ...outUsdc!.rawContract, value: '0x20000000000001' } };
    expect(evmLedger([big], WALLET, 'ethereum')).toMatchObject([{ direction: 'out', amountRaw: '9007199254740993' }]);
  });

  it('takes the decimals of an ERC-20 row that has none from the supplied map, and skips it without one', () => {
    const bare = { ...inUsdc!, rawContract: { ...inUsdc!.rawContract, decimal: null } };
    expect(evmLedger([bare], WALLET, 'ethereum', new Map([[USDC, 6]]))).toMatchObject([{ decimals: 6 }]);
    expect(evmLedger([bare], WALLET, 'ethereum')).toEqual([]);
  });

  it('strips a NUL character from the asset symbol', () => {
    const spam = { ...inUsdc!, asset: 'SP\u0000AM' };
    expect(evmLedger([spam], WALLET, 'ethereum')).toMatchObject([{ symbol: 'SPAM' }]);
  });

  it('treats a decimals value outside 0 to 255, or not hex, as unknown', () => {
    for (const decimal of ['0x100', `0x${'f'.repeat(40)}`, 'spam']) {
      const spam = { ...inUsdc!, rawContract: { ...inUsdc!.rawContract, decimal } };
      expect(evmLedger([spam], WALLET, 'ethereum')).toEqual([]);
      expect(evmLedger([spam], WALLET, 'ethereum', new Map([[USDC, 6]]))).toMatchObject([{ decimals: 6 }]);
    }
    const edge = { ...inUsdc!, rawContract: { ...inUsdc!.rawContract, decimal: '0xff' } };
    expect(evmLedger([edge], WALLET, 'ethereum')).toMatchObject([{ decimals: 255 }]);
  });

  it('skips a row with no block time and a row of another category', () => {
    const untimed = { ...outEth!, metadata: {} };
    const nft = { ...outEth!, category: 'erc721' };
    expect(evmLedger([untimed, nft], WALLET, 'ethereum')).toEqual([]);
  });

  it('refuses an amount that is not hex', () => {
    const broken = { ...outEth!, rawContract: { ...outEth!.rawContract, value: '12' } };
    expect(() => evmLedger([broken], WALLET, 'ethereum')).toThrow(ProviderError);
  });
});

describe('historyPage', () => {
  const server = (headReply: () => unknown = () => fixture('alchemy-block-number.json')) =>
    serverFor(({ body }) => {
      if (body.method === 'eth_blockNumber') return headReply();
      const params = body.params[0];
      if (params.toAddress) return fixture('alchemy-transfers-to.json');
      return params.fromBlock === '0x0'
        ? fixture('alchemy-transfers-from-page1.json')
        : fixture('alchemy-transfers-from-page2.json');
    });

  const cursor = (head: string, out: string, inn: string) => JSON.stringify({ head, out, in: inn });
  const rows = (page: { transfers: { seq: string; direction: string; amountRaw: string }[] }) =>
    page.transfers.map((t) => [t.seq.slice(0, 4) + t.seq.slice(66), t.direction, t.amountRaw]);

  it('walks two fromAddress pages, then the toAddress stream, then is done, and a new head starts a new run', async () => {
    const { fetchImpl, calls } = server();
    const provider = providerFor(fetchImpl);

    const first = await provider.historyPage(WALLET, 'ethereum', null);
    expect(first.done).toBe(false);
    expect(first.cursor).toBe(cursor(HEAD, '0x200', '0x0'));
    expect(rows(first)).toEqual([
      ['0xaa:external', 'out', '500000000000000000'],
      ['0xbb:log:5', 'out', '10000000'],
    ]);

    const second = await provider.historyPage(WALLET, 'ethereum', first.cursor);
    expect(second.done).toBe(false);
    expect(second.cursor).toBe(cursor(HEAD, AFTER_HEAD, '0x0'));
    // The block the first page ended on comes again; storing drops it as a duplicate.
    expect(rows(second)).toEqual([
      ['0xbb:log:5', 'out', '10000000'],
      ['0xcc:external', 'out', '250000000000000000'],
    ]);

    const third = await provider.historyPage(WALLET, 'ethereum', second.cursor);
    expect(third.done).toBe(true);
    expect(third.cursor).toBe(cursor(HEAD, AFTER_HEAD, AFTER_HEAD));
    expect(rows(third)).toEqual([
      ['0xdd:log:2', 'in', '25000000'],
      ['0xee:internal:0', 'in', '1000000000000000000'],
    ]);

    const fourth = await provider.historyPage(WALLET, 'ethereum', third.cursor);
    expect(fourth).toEqual({ transfers: [], cursor: third.cursor, done: true });

    const stream = {
      category: ['external', 'internal', 'erc20'],
      excludeZeroValue: true,
      withMetadata: true,
      order: 'asc',
    };
    const transfersCalls = calls.filter((call) => call.body.method === 'alchemy_getAssetTransfers');
    expect(calls.map((call) => call.url)).toEqual(Array(calls.length).fill(URL));
    expect(calls.map((call) => call.body.method)).toEqual([
      'eth_blockNumber',
      'alchemy_getAssetTransfers',
      'alchemy_getAssetTransfers',
      'alchemy_getAssetTransfers',
      'eth_blockNumber',
    ]);
    expect(transfersCalls.map((call) => call.body.params)).toEqual([
      [{ ...stream, fromAddress: WALLET, fromBlock: '0x0', toBlock: HEAD, maxCount: '0x3e8' }],
      [{ ...stream, fromAddress: WALLET, fromBlock: '0x200', toBlock: HEAD, maxCount: '0x3e8' }],
      [{ ...stream, toAddress: WALLET, fromBlock: '0x0', toBlock: HEAD, maxCount: '0x3e8' }],
    ]);
  });

  it('starts a new run from the block after the last head when the chain has moved on', async () => {
    const { fetchImpl, calls } = server(() => rpc('0x1000010'));
    const page = await providerFor(fetchImpl).historyPage(WALLET, 'ethereum', cursor(HEAD, AFTER_HEAD, AFTER_HEAD));
    expect(calls.map((call) => call.body.method)).toEqual(['eth_blockNumber', 'alchemy_getAssetTransfers']);
    expect(calls[1]!.body.params[0]).toMatchObject({
      fromAddress: WALLET,
      fromBlock: AFTER_HEAD,
      toBlock: '0x1000010',
    });
    expect(page.done).toBe(false);
    expect(page.cursor).toBe(cursor('0x1000010', '0x1000011', AFTER_HEAD));
  });

  it('answers a wallet with no history as done after both streams', async () => {
    const { fetchImpl } = serverFor(({ body }) =>
      body.method === 'eth_blockNumber' ? rpc('0x10') : rpc({ transfers: [] }),
    );
    const provider = providerFor(fetchImpl);
    const first = await provider.historyPage(WALLET, 'ethereum', null);
    expect(first).toEqual({ transfers: [], cursor: cursor('0x10', '0x11', '0x0'), done: false });
    expect(await provider.historyPage(WALLET, 'ethereum', first.cursor)).toEqual({
      transfers: [],
      cursor: cursor('0x10', '0x11', '0x11'),
      done: true,
    });
  });

  it('asks for the metadata of an ERC-20 row that carries no decimals, once', async () => {
    const bare = fixture('alchemy-transfers-to.json').result.transfers[0];
    bare.rawContract.decimal = null;
    const { fetchImpl, calls } = serverFor(({ body }) => {
      if (body.method === 'alchemy_getTokenMetadata') return fixture('alchemy-token-metadata.json');
      return rpc({ transfers: [bare] });
    });
    const provider = providerFor(fetchImpl);
    const page = await provider.historyPage(WALLET, 'ethereum', cursor(HEAD, AFTER_HEAD, '0x0'));
    expect(page.transfers).toMatchObject([{ token: USDC, decimals: 6, amountRaw: '25000000' }]);
    await provider.historyPage(WALLET, 'ethereum', cursor(HEAD, AFTER_HEAD, '0x0'));
    expect(calls.filter((call) => call.body.method === 'alchemy_getTokenMetadata')).toHaveLength(1);
  });

  it('keeps going past an ERC-20 row whose token metadata has a NUL, is refused, or reports no decimals', async () => {
    const [template] = fixture('alchemy-transfers-to.json').result.transfers;
    const row = (token: string, uniqueId: string) => ({
      ...template,
      uniqueId,
      rawContract: { ...template.rawContract, address: token, decimal: null },
    });
    const { fetchImpl } = serverFor(({ body }) => {
      if (body.method !== 'alchemy_getTokenMetadata')
        return rpc({ transfers: [row(USDC, 'a'), row(DAI, 'b'), row(LINK, 'c')] });
      if (body.params[0] === USDC) return rpc({ name: 'US\u0000D', symbol: 'US\u0000DC', decimals: 6 });
      if (body.params[0] === DAI) return { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Unsupported' } };
      return rpc({ name: 'Spam', symbol: 'SPAM', decimals: null });
    });
    const page = await providerFor(fetchImpl).historyPage(WALLET, 'ethereum', cursor(HEAD, AFTER_HEAD, '0x0'));
    expect(page.transfers).toMatchObject([{ seq: 'a', token: USDC, decimals: 6 }]);
    expect(page.cursor).toBe(cursor(HEAD, AFTER_HEAD, AFTER_HEAD));
  });

  it('asks for the metadata of an ERC-20 row whose decimals are out of range', async () => {
    const row = fixture('alchemy-transfers-to.json').result.transfers[0];
    row.rawContract.decimal = '0x1000';
    const { fetchImpl, calls } = serverFor(({ body }) => {
      if (body.method === 'alchemy_getTokenMetadata') return fixture('alchemy-token-metadata.json');
      return rpc({ transfers: [row] });
    });
    const page = await providerFor(fetchImpl).historyPage(WALLET, 'ethereum', cursor(HEAD, AFTER_HEAD, '0x0'));
    expect(page.transfers).toMatchObject([{ token: USDC, decimals: 6 }]);
    expect(calls.filter((call) => call.body.method === 'alchemy_getTokenMetadata')).toHaveLength(1);
  });

  it('refuses a cursor it did not make, without calling out', async () => {
    const { fetchImpl, calls } = server();
    for (const bad of ['page:1', '{"head":"0x1"}', '{"head":"0x1","out":"x","in":"0x0"}', 'null']) {
      const error = await failure(providerFor(fetchImpl).historyPage(WALLET, 'ethereum', bad));
      expect(error).toBeInstanceOf(ProviderError);
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses a full page that does not move past the block it started from', async () => {
    const stuck = fixture('alchemy-transfers-from-page1.json');
    stuck.result.transfers = [stuck.result.transfers[0]];
    stuck.result.transfers[0].blockNum = '0x0';
    const { fetchImpl } = serverFor(({ body }) => (body.method === 'eth_blockNumber' ? rpc(HEAD) : stuck));
    const error = await failure(providerFor(fetchImpl).historyPage(WALLET, 'ethereum', null));
    expect(error).toBeInstanceOf(ProviderError);
  });

  it('sends transfer calls through the transfers limiter and the head read through the RPC one', async () => {
    const { fetchImpl } = server();
    const transfersLimiter = countingLimiter();
    const rpcLimiter = countingLimiter();
    await providerFor(fetchImpl, { transfersLimiter, rpcLimiter }).historyPage(WALLET, 'ethereum', null);
    expect(transfersLimiter.count).toBe(1);
    expect(rpcLimiter.count).toBe(1);
  });
});

describe('errors', () => {
  it('throws MissingKeyError from both methods when there is no key, without calling out', async () => {
    const { fetchImpl, calls } = serverFor(() => ({}));
    const provider = providerFor(fetchImpl, { apiKey: null });
    const message = 'Add ALCHEMY_API_KEY to .env to sync Ethereum wallets.';
    const holdings = await failure(provider.holdings(WALLET, 'ethereum'));
    const history = await failure(provider.historyPage(WALLET, 'ethereum', null));
    expect(holdings).toBeInstanceOf(MissingKeyError);
    expect(holdings.message).toBe(message);
    expect(history).toBeInstanceOf(MissingKeyError);
    expect(history.message).toBe(message);
    expect(calls).toHaveLength(0);
  });

  it('turns a JSON-RPC error into a ProviderError that has no key in it', async () => {
    const { fetchImpl } = serverFor(() => ({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32602, message: `Invalid params for ${KEY}` },
    }));
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'ethereum'));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toBe('Alchemy refused the request: Invalid params for …');
    expect(error.message).not.toContain(KEY);
  });

  it('turns an HTTP failure into a ProviderError that has no key in it', async () => {
    const fetchImpl = vi.fn(async () => new Response('denied', { status: 401 })) as unknown as typeof fetch;
    const error = await failure(providerFor(fetchImpl).historyPage(WALLET, 'ethereum', null));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toContain('HTTP 401');
    expect(error.message).not.toContain(KEY);
  });

  it('turns a reply with no result into a ProviderError', async () => {
    const { fetchImpl } = serverFor(() => ({ jsonrpc: '2.0', id: 1 }));
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'ethereum'));
    expect(error).toBeInstanceOf(ProviderError);
  });

  it('turns a result of the wrong shape into a ProviderError, not a TypeError', async () => {
    const noBalances = holdingsServer({ alchemy_getTokenBalances: () => rpc({ address: WALLET }) });
    expect(await failure(providerFor(noBalances.fetchImpl).holdings(WALLET, 'ethereum'))).toBeInstanceOf(ProviderError);

    const notHex = holdingsServer({ eth_getBalance: () => rpc({ value: 1 }) });
    expect(await failure(providerFor(notHex.fetchImpl).holdings(WALLET, 'ethereum'))).toBeInstanceOf(ProviderError);

    const noTransfers = serverFor(({ body }) =>
      body.method === 'eth_blockNumber' ? rpc(HEAD) : rpc({ pageKey: null }),
    );
    expect(await failure(providerFor(noTransfers.fetchImpl).historyPage(WALLET, 'ethereum', null))).toBeInstanceOf(
      ProviderError,
    );

    const noRawContract = serverFor(({ body }) =>
      body.method === 'eth_blockNumber'
        ? rpc(HEAD)
        : rpc({ transfers: [{ hash: '0x1', uniqueId: '0x1:external', from: WALLET, blockNum: '0x1' }] }),
    );
    expect(await failure(providerFor(noRawContract.fetchImpl).historyPage(WALLET, 'ethereum', null))).toBeInstanceOf(
      ProviderError,
    );
  });

  it('refuses a chain that is not an Ethereum one', async () => {
    const { fetchImpl, calls } = serverFor(() => ({}));
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'solana'));
    expect(error).toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });
});
