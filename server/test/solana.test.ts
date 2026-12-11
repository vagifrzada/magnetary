import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createLimiter, type Limiter } from '../src/modules/crypto/http';
import { createSolanaProvider, heliusParse, solanaLedger } from '../src/modules/crypto/solana';
import { MissingKeyError, ProviderError } from '../src/modules/crypto/types';

const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JITOSOL = 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn';
const KEY = 'SECRET-helius-key';
const RPC_URL = 'https://helius.test';

const recorded = (name: string) => readFileSync(join(__dirname, 'fixtures/crypto', name), 'utf8');
const fixture = (name: string) => heliusParse(recorded(name)) as any;
const txOf = (page: string, signature: string) =>
  fixture(page).result.data.find((tx: any) => tx.transaction.signatures[0] === signature);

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

const providerFor = (
  fetchImpl: typeof fetch,
  extra: Partial<{ apiKey: string | null; dasLimiter: Limiter; rpcLimiter: Limiter }> = {},
) =>
  createSolanaProvider({
    fetchImpl,
    rpcUrl: RPC_URL,
    apiKey: KEY,
    dasLimiter: createLimiter(0),
    rpcLimiter: createLimiter(0),
    ...extra,
  });

/** The error a call rejects with; fails the test when it resolves. */
const failure = (call: Promise<unknown>) =>
  call.then(
    () => Promise.reject(new Error('Expected the call to reject.')),
    (e: unknown) => e as Error,
  );

const assetsReply = (items: unknown[], nativeBalance?: unknown) => ({
  jsonrpc: '2.0',
  id: 1,
  result: { total: items.length, limit: 1000, page: 1, items, ...(nativeBalance ? { nativeBalance } : {}) },
});

describe('heliusParse', () => {
  it('keeps every digit of balance, lamports, value and the balance arrays', () => {
    const text =
      '{"balance":9007199254740993,"nested":{"lamports":18014398509481985},"value":9007199254740995,' +
      '"preBalances":[9007199254740993,5],"postBalances":[7]}';
    expect(JSON.parse(text).balance).toBe(9007199254740992);
    expect(heliusParse(text)).toEqual({
      balance: '9007199254740993',
      nested: { lamports: '18014398509481985' },
      value: '9007199254740995',
      preBalances: ['9007199254740993', '5'],
      postBalances: ['7'],
    });
  });

  it('leaves decimals, other numbers and strings alone', () => {
    const text = '{"price_per_token":56.47943,"fee":5000,"note":"balance: 12","decimals":9}';
    expect(heliusParse(text)).toEqual({ price_per_token: 56.47943, fee: 5000, note: 'balance: 12', decimals: 9 });
  });
});

describe('holdings', () => {
  it('lists SOL and the SPL tokens with every digit of a balance above 2^53', async () => {
    const { fetchImpl, calls } = serverFor(() => recorded('helius-search-assets.json'));
    const holdings = await providerFor(fetchImpl).holdings(WALLET, 'solana');
    expect(holdings).toEqual([
      { token: 'native', symbol: 'SOL', name: 'Solana', decimals: 9, amountRaw: '1500000000' },
      { token: JITOSOL, symbol: 'JitoSOL', name: 'Jito Staked SOL', decimals: 9, amountRaw: '9007199254740993' },
      { token: USDC, symbol: 'USDC', name: 'USD Coin', decimals: 6, amountRaw: '1234567' },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${RPC_URL}/?api-key=${KEY}`);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.body).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'searchAssets',
      params: {
        ownerAddress: WALLET,
        tokenType: 'fungible',
        page: 1,
        limit: 1000,
        options: { showNativeBalance: true },
      },
    });
  });

  it('asks for the next page while a page comes back full', async () => {
    const item = (n: number) => ({
      id: `mint${n}`,
      content: { metadata: { name: `Token ${n}`, symbol: `T${n}` } },
      token_info: { balance: 1, decimals: 0 },
    });
    const { fetchImpl, calls } = serverFor(({ body }) =>
      body.params.page === 1
        ? assetsReply(
            Array.from({ length: 1000 }, (_, n) => item(n)),
            { lamports: 0 },
          )
        : assetsReply([item(1000)]),
    );
    const holdings = await providerFor(fetchImpl).holdings(WALLET, 'solana');
    expect(calls.map((call) => call.body.params.page)).toEqual([1, 2]);
    expect(holdings).toHaveLength(1001);
    expect(holdings.at(-1)).toMatchObject({ token: 'mint1000', symbol: 'T1000', name: 'Token 1000' });
  });

  it('leaves SOL out when the native balance is zero', async () => {
    const { fetchImpl } = serverFor(() => assetsReply([], { lamports: 0 }));
    expect(await providerFor(fetchImpl).holdings(WALLET, 'solana')).toEqual([]);
  });

  it('skips an asset it cannot read and keeps the rest', async () => {
    const good = {
      id: 'good',
      content: { metadata: { symbol: 'GOOD', name: 'Good' } },
      token_info: { balance: 5, decimals: 2 },
    };
    const items = [
      { id: 'noInfo', content: { metadata: { symbol: 'NOINFO' } } },
      { id: 'nullInfo', token_info: null },
      { id: 'noBalance', token_info: { decimals: 6 } },
      { id: 'fractionBalance', token_info: { balance: 1.5, decimals: 6 } },
      { id: 'textBalance', token_info: { balance: 'lots', decimals: 6 } },
      { id: 'noDecimals', token_info: { balance: 10 } },
      { id: 'negativeDecimals', token_info: { balance: 10, decimals: -1 } },
      { id: 'hugeDecimals', token_info: { balance: 10, decimals: 4000 } },
      { token_info: { balance: 10, decimals: 6 } },
      null,
      good,
    ];
    const { fetchImpl } = serverFor(() => assetsReply(items, { lamports: 0 }));
    expect(await providerFor(fetchImpl).holdings(WALLET, 'solana')).toEqual([
      { token: 'good', symbol: 'GOOD', name: 'Good', decimals: 2, amountRaw: '5' },
    ]);
  });

  it('turns a reply with no items into a ProviderError', async () => {
    const { fetchImpl } = serverFor(() => ({
      jsonrpc: '2.0',
      id: 1,
      result: { total: 0, nativeBalance: { lamports: 1 } },
    }));
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'solana'));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).not.toContain(KEY);
  });

  it('turns a getBalance reply with no usable value into a ProviderError', async () => {
    const { fetchImpl } = serverFor(({ body }) =>
      body.method === 'searchAssets' ? assetsReply([]) : { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 } } },
    );
    expect(await failure(providerFor(fetchImpl).holdings(WALLET, 'solana'))).toBeInstanceOf(ProviderError);
  });

  it('asks getBalance for SOL when the reply carries no native balance, keeping every digit', async () => {
    const { fetchImpl, calls } = serverFor(({ body }) =>
      body.method === 'searchAssets'
        ? assetsReply([])
        : '{"jsonrpc":"2.0","id":1,"result":{"context":{"slot":1},"value":9007199254740993}}',
    );
    const dasLimiter = countingLimiter();
    const rpcLimiter = countingLimiter();
    const holdings = await providerFor(fetchImpl, { dasLimiter, rpcLimiter }).holdings(WALLET, 'solana');
    expect(holdings).toEqual([
      { token: 'native', symbol: 'SOL', name: 'Solana', decimals: 9, amountRaw: '9007199254740993' },
    ]);
    expect(calls[1]!.body).toMatchObject({ method: 'getBalance', params: [WALLET] });
    expect(dasLimiter.count).toBe(1);
    expect(rpcLimiter.count).toBe(1);
  });
});

describe('solanaLedger', () => {
  const NATIVE = { token: 'native', symbol: 'SOL', decimals: 9 };

  it('records an SPL transfer received into the token account as one in', () => {
    const tx = txOf('helius-txs-page1.json', 'sigReceivedUsdc');
    expect(solanaLedger(tx, WALLET)).toEqual([
      {
        txId: 'sigReceivedUsdc',
        seq: USDC,
        token: USDC,
        symbol: '',
        decimals: 6,
        direction: 'in',
        amountRaw: '2000000',
        at: '2025-01-06T10:30:20.000Z',
      },
    ]);
  });

  it('records a SOL transfer the wallet paid for as exactly the amount sent, without the fee', () => {
    const tx = txOf('helius-txs-page1.json', 'sigSentSol');
    expect(solanaLedger(tx, WALLET)).toEqual([
      {
        txId: 'sigSentSol',
        seq: 'native',
        ...NATIVE,
        direction: 'out',
        amountRaw: '1000000',
        at: '2025-01-06T10:31:00.000Z',
      },
    ]);
  });

  it('records a USDC to SOL swap as one out and one in', () => {
    const tx = txOf('helius-txs-page2.json', 'sigSwapUsdcToSol');
    expect(solanaLedger(tx, WALLET)).toEqual([
      {
        txId: 'sigSwapUsdcToSol',
        seq: 'native',
        ...NATIVE,
        direction: 'in',
        amountRaw: '2000000',
        at: '2025-01-06T10:33:20.000Z',
      },
      {
        txId: 'sigSwapUsdcToSol',
        seq: USDC,
        token: USDC,
        symbol: '',
        decimals: 6,
        direction: 'out',
        amountRaw: '3000000',
        at: '2025-01-06T10:33:20.000Z',
      },
    ]);
  });

  it('records nothing for a failed transaction', () => {
    expect(solanaLedger(txOf('helius-txs-page1.json', 'sigFailed'), WALLET)).toEqual([]);
  });

  it('records the full amount received when someone else paid the fee', () => {
    const tx = txOf('helius-txs-page2.json', 'sigReceivedSol');
    expect(solanaLedger(tx, WALLET)).toEqual([
      {
        txId: 'sigReceivedSol',
        seq: 'native',
        ...NATIVE,
        direction: 'in',
        amountRaw: '3000000',
        at: '2025-01-06T10:34:00.000Z',
      },
    ]);
  });

  it('skips a transaction without a block time', () => {
    const tx = { ...txOf('helius-txs-page1.json', 'sigSentSol'), blockTime: null };
    expect(solanaLedger(tx, WALLET)).toEqual([]);
  });

  it('skips a token balance entry it cannot read and still records the rest', () => {
    const tx = txOf('helius-txs-page1.json', 'sigReceivedUsdc');
    const broken = [
      { mint: JITOSOL, owner: WALLET },
      { mint: JITOSOL, owner: WALLET, uiTokenAmount: null },
      { mint: JITOSOL, owner: WALLET, uiTokenAmount: { decimals: 9 } },
      { mint: JITOSOL, owner: WALLET, uiTokenAmount: { amount: 'lots', decimals: 9 } },
      { mint: JITOSOL, owner: WALLET, uiTokenAmount: { amount: '5' } },
      null,
    ];
    const damaged = {
      ...tx,
      meta: { ...tx.meta, postTokenBalances: [...broken, ...tx.meta.postTokenBalances] },
    };
    expect(solanaLedger(damaged, WALLET)).toEqual(solanaLedger(tx, WALLET));
  });

  it('records no SOL movement when the balances or fee are not integers, and never throws', () => {
    const tx = txOf('helius-txs-page1.json', 'sigSentSol');
    for (const meta of [
      { ...tx.meta, postBalances: undefined },
      { ...tx.meta, preBalances: [null] },
      { ...tx.meta, postBalances: [] },
      { ...tx.meta, fee: undefined },
    ]) {
      expect(solanaLedger({ ...tx, meta }, WALLET).filter((entry) => entry.token === 'native')).toEqual([]);
    }
  });

  it('skips a transaction with no signature or no account keys', () => {
    const tx = txOf('helius-txs-page1.json', 'sigSentSol');
    expect(solanaLedger({ ...tx, transaction: { ...tx.transaction, signatures: [] } }, WALLET)).toEqual([]);
    expect(solanaLedger({ ...tx, transaction: { signatures: ['sig'] } }, WALLET)).toEqual([]);
    expect(solanaLedger({ ...tx, transaction: undefined }, WALLET)).toEqual([]);
  });

  it('does the fee add-back in exact integers above 2^53', () => {
    const tx = txOf('helius-txs-page1.json', 'sigSentSol');
    const sent = 2n ** 53n + 1n;
    const pre = 2n ** 54n;
    const post = pre - sent - 5000n;
    const big = { ...tx, meta: { ...tx.meta, preBalances: [String(pre)], postBalances: [String(post)] } };
    expect(solanaLedger(big, WALLET)).toMatchObject([{ direction: 'out', amountRaw: '9007199254740993' }]);
  });
});

describe('historyPage', () => {
  const pages: Record<string, string> = {
    first: recorded('helius-txs-page1.json'),
    second: recorded('helius-txs-page2.json'),
  };
  const server = () =>
    serverFor(({ body }) => {
      const config = body.params[1];
      if (config.filters.slot) return { jsonrpc: '2.0', id: 1, result: { data: [], paginationToken: null } };
      return config.paginationToken ? pages.second! : pages.first!;
    });

  it('walks from the start through the pages to done, then asks only for slots after the last one', async () => {
    const { fetchImpl, calls } = server();
    const provider = providerFor(fetchImpl);

    const first = await provider.historyPage(WALLET, 'solana', null);
    expect(first.done).toBe(false);
    expect(first.cursor).toBe('page:315073600:3');
    expect(first.transfers.map((t) => [t.txId, t.direction, t.amountRaw])).toEqual([
      ['sigReceivedUsdc', 'in', '2000000'],
      ['sigSentSol', 'out', '1000000'],
    ]);

    const second = await provider.historyPage(WALLET, 'solana', first.cursor);
    expect(second.done).toBe(true);
    expect(second.cursor).toBe('slot:315074000');
    expect(second.transfers.map((t) => [t.txId, t.seq, t.direction])).toEqual([
      ['sigSwapUsdcToSol', 'native', 'in'],
      ['sigSwapUsdcToSol', USDC, 'out'],
      ['sigReceivedSol', 'native', 'in'],
    ]);

    const third = await provider.historyPage(WALLET, 'solana', second.cursor);
    expect(third).toEqual({ transfers: [], cursor: 'slot:315074000', done: true });

    const filters = { status: 'any', tokenAccounts: 'balanceChanged' };
    const config = { transactionDetails: 'full', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 };
    expect(calls.map((call) => call.url)).toEqual(Array(3).fill(`${RPC_URL}/?api-key=${KEY}`));
    expect(calls.map((call) => call.body)).toEqual([
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'getTransactionsForAddress',
        params: [WALLET, { ...config, sortOrder: 'asc', limit: 100, filters }],
      },
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'getTransactionsForAddress',
        params: [WALLET, { ...config, sortOrder: 'asc', limit: 100, filters, paginationToken: '315073600:3' }],
      },
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'getTransactionsForAddress',
        params: [WALLET, { ...config, sortOrder: 'asc', limit: 100, filters: { ...filters, slot: { gt: 315074000 } } }],
      },
    ]);
  });

  it('answers a wallet with no history as done', async () => {
    const { fetchImpl } = serverFor(() => ({ jsonrpc: '2.0', id: 1, result: { data: [], paginationToken: null } }));
    expect(await providerFor(fetchImpl).historyPage(WALLET, 'solana', null)).toEqual({
      transfers: [],
      cursor: null,
      done: true,
    });
  });

  it('turns a reply with no data into a ProviderError', async () => {
    const { fetchImpl } = serverFor(() => ({ jsonrpc: '2.0', id: 1, result: { paginationToken: null } }));
    const error = await failure(providerFor(fetchImpl).historyPage(WALLET, 'solana', null));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).not.toContain(KEY);
  });

  it('skips an empty entry in the data and a last transaction with no slot', async () => {
    const { fetchImpl } = serverFor(() => ({
      jsonrpc: '2.0',
      id: 1,
      result: { data: [null, { transaction: {}, meta: null, blockTime: 1 }], paginationToken: null },
    }));
    expect(await providerFor(fetchImpl).historyPage(WALLET, 'solana', 'slot:7')).toEqual({
      transfers: [],
      cursor: 'slot:7',
      done: true,
    });
  });

  it('refuses a cursor it did not make', async () => {
    const { fetchImpl, calls } = server();
    const error = await failure(providerFor(fetchImpl).historyPage(WALLET, 'solana', 'eth:12'));
    expect(error).toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });

  it('sends history calls through the RPC limiter, not the DAS one', async () => {
    const { fetchImpl } = server();
    const dasLimiter = countingLimiter();
    const rpcLimiter = countingLimiter();
    await providerFor(fetchImpl, { dasLimiter, rpcLimiter }).historyPage(WALLET, 'solana', null);
    expect(dasLimiter.count).toBe(0);
    expect(rpcLimiter.count).toBe(1);
  });
});

describe('errors', () => {
  it('throws MissingKeyError from both methods when there is no key, without calling out', async () => {
    const { fetchImpl, calls } = serverFor(() => ({}));
    const provider = providerFor(fetchImpl, { apiKey: null });
    const message = 'Add HELIUS_API_KEY to .env to sync Solana wallets.';
    const holdings = await failure(provider.holdings(WALLET, 'solana'));
    const history = await failure(provider.historyPage(WALLET, 'solana', null));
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
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'solana'));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toBe('Helius refused the request: Invalid params for …');
    expect(error.message).not.toContain(KEY);
  });

  it('turns an HTTP failure into a ProviderError that has no key in it', async () => {
    const fetchImpl = vi.fn(async () => new Response('denied', { status: 401 })) as unknown as typeof fetch;
    const error = await failure(providerFor(fetchImpl).historyPage(WALLET, 'solana', null));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toContain('HTTP 401');
    expect(error.message).not.toContain(KEY);
  });

  it('turns a reply with no result into a ProviderError', async () => {
    const { fetchImpl } = serverFor(() => ({ jsonrpc: '2.0', id: 1 }));
    const error = await failure(providerFor(fetchImpl).holdings(WALLET, 'solana'));
    expect(error).toBeInstanceOf(ProviderError);
  });
});
