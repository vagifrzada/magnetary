import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chain } from '@board/shared';
import { fixedClock } from '../src/clock';
import type { PriceClient } from '../src/modules/crypto/prices';
import { priceId } from '../src/modules/crypto/prices';
import { createSyncQueue, refreshPrices, requeueInterruptedSyncs } from '../src/modules/crypto/sync';
import {
  MissingKeyError,
  ProviderError,
  type ChainProvider,
  type ChainTransfer,
  type Holding,
  type HistoryPage,
} from '../src/modules/crypto/types';
import { accounts, tokenMeta, tokenModes, walletChains, walletTokens, walletTransfers } from '../src/db/schema';
import { cryptoUsdMinor } from '../src/modules/crypto/service';
import { resetDb, testDeps } from './helpers';
import { ETH_ADDRESS, seedWallet, SOL_ADDRESS } from './wallet-fixtures';

const SOL = priceId('solana', 'native');
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDC = priceId('solana', USDC_MINT);
const ETH = priceId('ethereum', 'native');
const OTHER_ETH_ADDRESS = '0x1111111111111111111111111111111111111111';

const SYNC_ERROR = 'Couldn’t sync. Try again later.';

const sol = (amountRaw: string): Holding => ({
  token: 'native',
  symbol: 'SOL',
  name: 'Solana',
  decimals: 9,
  amountRaw,
});
const usdc = (amountRaw: string): Holding => ({
  token: USDC_MINT,
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  amountRaw,
});
const eth = (amountRaw: string): Holding => ({
  token: 'native',
  symbol: 'ETH',
  name: 'Ethereum',
  decimals: 18,
  amountRaw,
});

let counter = 0;
const transfer = (overrides: Partial<ChainTransfer> = {}): ChainTransfer => {
  counter += 1;
  return {
    txId: `tx${counter}`,
    seq: 'native',
    token: 'native',
    symbol: 'SOL',
    decimals: 9,
    direction: 'in',
    amountRaw: '1000000000',
    at: `2026-11-${String(10 + (counter % 10)).padStart(2, '0')}T10:00:00.000Z`,
    ...overrides,
  };
};

const onePage = (transfers: ChainTransfer[]): HistoryPage => ({ transfers, cursor: 'end', done: true });

/** A provider that answers with `holdings` and one finished page of `transfers`; a test changes that with `mockImplementation`. */
function fakeProvider({ holdings = [], transfers = [] }: { holdings?: Holding[]; transfers?: ChainTransfer[] } = {}) {
  return {
    holdings: vi.fn<ChainProvider['holdings']>(async () => holdings),
    historyPage: vi.fn<ChainProvider['historyPage']>(async () => onePage(transfers)),
  };
}

/** Prices from fixed maps. A historical price is looked up by `${id}@${at}`. */
function fakePrices(current: Record<string, number> = {}, historical: Record<string, number> = {}) {
  return {
    current: vi.fn<PriceClient['current']>(
      async (ids) => new Map(ids.flatMap((id) => (id in current ? [[id, current[id]!]] : []))),
    ),
    historical: vi.fn<PriceClient['historical']>(
      async (requests) =>
        new Map(
          requests.flatMap(({ id, at }) => {
            const key = `${id}@${at}`;
            return key in historical ? [[key, historical[key]!]] : [];
          }),
        ),
    ),
  };
}

const quiet = () => vi.fn<(message: string, error: unknown) => void>();

async function setup(
  options: {
    solana?: ReturnType<typeof fakeProvider>;
    evm?: ReturnType<typeof fakeProvider>;
    prices?: ReturnType<typeof fakePrices>;
  } = {},
) {
  const { db } = await testDeps();
  const solana = options.solana ?? fakeProvider();
  const evm = options.evm ?? fakeProvider();
  const prices = options.prices ?? fakePrices();
  const log = quiet();
  const clock = fixedClock('2026-12-08');
  const queue = createSyncQueue({ db, providers: { solana, evm }, prices, clock, log });
  return { db, solana, evm, prices, log, clock, queue };
}

/** A new wallet as the API leaves it: one `queued` chain row per chain, nothing synced. */
async function newWallet(
  db: Awaited<ReturnType<typeof setup>>['db'],
  family: 'solana' | 'evm' = 'solana',
  address?: string,
) {
  const id = await seedWallet(db, { family, address: address ?? (family === 'solana' ? SOL_ADDRESS : ETH_ADDRESS) });
  await db.update(walletChains).set({ status: 'queued' }).where(eq(walletChains.walletId, id));
  return id;
}

const chainRow = async (db: Awaited<ReturnType<typeof setup>>['db'], walletId: string, chain: Chain) =>
  (
    await db
      .select()
      .from(walletChains)
      .where(and(eq(walletChains.walletId, walletId), eq(walletChains.chain, chain)))
  )[0]!;

const run = async (queue: Awaited<ReturnType<typeof setup>>['queue'], walletId: string) => {
  queue.enqueue(walletId);
  await queue.idle();
};

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
});

describe('syncing a wallet', () => {
  it('syncs holdings, history and prices for every chain', async () => {
    const at = '2026-11-03T10:00:00.000Z';
    const solTransfer = transfer({ at });
    const splTransfer = transfer({
      token: USDC_MINT,
      symbol: '',
      decimals: 6,
      direction: 'out',
      amountRaw: '2500000',
      at,
    });
    const solana = fakeProvider({
      holdings: [sol('2000000000'), usdc('5000000')],
      transfers: [solTransfer, splTransfer],
    });
    const ethTransfer = transfer({ symbol: 'ETH', decimals: 18, amountRaw: '500000000000000000', at });
    const evm = fakeProvider({ holdings: [eth('1000000000000000000')], transfers: [ethTransfer] });
    const prices = fakePrices(
      { [SOL]: 150, [USDC]: 1, [ETH]: 3000 },
      { [`${SOL}@${at}`]: 100, [`${USDC}@${at}`]: 1, [`${ETH}@${at}`]: 2000 },
    );
    const { db, queue, clock } = await setup({ solana, evm, prices });
    const solWallet = await newWallet(db, 'solana');
    const ethWallet = await newWallet(db, 'evm');

    queue.enqueue(solWallet);
    queue.enqueue(ethWallet);
    await queue.idle();

    const solTokens = await db.select().from(walletTokens).where(eq(walletTokens.walletId, solWallet));
    expect(
      solTokens.map(({ token, priceUsd, valueUsdMinor, amountRaw }) => ({ token, priceUsd, valueUsdMinor, amountRaw })),
    ).toEqual(
      expect.arrayContaining([
        { token: 'native', priceUsd: 150, valueUsdMinor: 30000, amountRaw: '2000000000' },
        { token: USDC_MINT, priceUsd: 1, valueUsdMinor: 500, amountRaw: '5000000' },
      ]),
    );
    expect(solTokens).toHaveLength(2);
    expect(
      await db
        .select({ valueUsdMinor: walletTokens.valueUsdMinor })
        .from(walletTokens)
        .where(eq(walletTokens.walletId, ethWallet)),
    ).toEqual([{ valueUsdMinor: 300000 }]);

    const solTransfers = await db.select().from(walletTransfers).where(eq(walletTransfers.walletId, solWallet));
    expect(
      solTransfers
        .map(({ txId, token, symbol, priceStatus, usdMinor, direction }) => ({
          txId,
          token,
          symbol,
          priceStatus,
          usdMinor,
          direction,
        }))
        .sort((a, b) => a.txId.localeCompare(b.txId)),
    ).toEqual([
      {
        txId: solTransfer.txId,
        token: 'native',
        symbol: 'SOL',
        priceStatus: 'priced',
        usdMinor: 10000,
        direction: 'in',
      },
      {
        txId: splTransfer.txId,
        token: USDC_MINT,
        symbol: 'USDC',
        priceStatus: 'priced',
        usdMinor: 250,
        direction: 'out',
      },
    ]);
    const [ethRow] = await db.select().from(walletTransfers).where(eq(walletTransfers.walletId, ethWallet));
    expect(ethRow).toMatchObject({ priceStatus: 'priced', usdMinor: 100000, at: new Date(at) });

    for (const [id, chain] of [
      [solWallet, 'solana'],
      [ethWallet, 'ethereum'],
    ] as const) {
      expect(await chainRow(db, id, chain)).toMatchObject({
        status: 'ok',
        error: null,
        historyDone: true,
        cursor: 'end',
        lastSyncedAt: clock.now(),
      });
    }
    expect(solana.holdings).toHaveBeenCalledWith(SOL_ADDRESS, 'solana');
    expect(evm.holdings).toHaveBeenCalledWith(ETH_ADDRESS, 'ethereum');
  });

  it('shows the chain as syncing while it runs, history included', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const solana = fakeProvider({ holdings: [sol('1')] });
    solana.historyPage.mockImplementation(async () => {
      await gate;
      return onePage([]);
    });
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);

    queue.enqueue(id);
    await vi.waitFor(() => expect(solana.historyPage).toHaveBeenCalled());
    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'syncing', historyDone: false });
    release();
    await queue.idle();
    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'ok', historyDone: true });
  });

  it("replaces the chain's tokens and drops the ones no longer held", async () => {
    const solana = fakeProvider({ holdings: [sol('2000000000'), usdc('5000000')] });
    const { db, queue } = await setup({ solana, prices: fakePrices({ [SOL]: 150, [USDC]: 1 }) });
    const id = await newWallet(db);
    await run(queue, id);

    solana.holdings.mockResolvedValue([sol('3000000000')]);
    await run(queue, id);

    expect(
      await db
        .select({
          token: walletTokens.token,
          amountRaw: walletTokens.amountRaw,
          valueUsdMinor: walletTokens.valueUsdMinor,
        })
        .from(walletTokens),
    ).toEqual([{ token: 'native', amountRaw: '3000000000', valueUsdMinor: 45000 }]);
  });

  it('stores a token with no price with null price and value', async () => {
    const { db, queue } = await setup({ solana: fakeProvider({ holdings: [usdc('5000000')] }) });
    const id = await newWallet(db);
    await run(queue, id);
    expect(
      await db
        .select({ priceUsd: walletTokens.priceUsd, valueUsdMinor: walletTokens.valueUsdMinor })
        .from(walletTokens),
    ).toEqual([{ priceUsd: null, valueUsdMinor: null }]);
  });

  it('stores a token whose value is beyond a believable size as unpriced instead of failing the chain', async () => {
    // 1e9 SOL at 1e12 USD each is 1e23 cents, past what a bigint column holds as a number.
    const { db, queue } = await setup({
      solana: fakeProvider({ holdings: [sol('1000000000000000000'), usdc('5000000')] }),
      prices: fakePrices({ [SOL]: 1e12, [USDC]: 1 }),
    });
    const id = await newWallet(db);
    await run(queue, id);

    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'ok', error: null });
    expect(
      (
        await db
          .select({
            token: walletTokens.token,
            priceUsd: walletTokens.priceUsd,
            valueUsdMinor: walletTokens.valueUsdMinor,
          })
          .from(walletTokens)
      ).sort((a, b) => a.token.localeCompare(b.token)),
    ).toEqual([
      { token: USDC_MINT, priceUsd: 1, valueUsdMinor: 500 },
      { token: 'native', priceUsd: null, valueUsdMinor: null },
    ]);
  });

  it('never writes token modes: a hand-set hidden or shown token keeps its mode through a sync', async () => {
    const { db, queue } = await setup({
      solana: fakeProvider({ holdings: [sol('1000000000'), usdc('5000000')] }),
      prices: fakePrices({ [SOL]: 150 }),
    });
    await db.insert(tokenModes).values([
      { chain: 'solana', token: USDC_MINT, mode: 'shown' },
      { chain: 'solana', token: 'native', mode: 'hidden' },
    ]);
    const id = await newWallet(db);
    await run(queue, id);
    await run(queue, id);
    expect((await db.select().from(tokenModes)).sort((a, b) => a.mode.localeCompare(b.mode))).toEqual([
      { chain: 'solana', token: 'native', mode: 'hidden' },
      { chain: 'solana', token: USDC_MINT, mode: 'shown' },
    ]);
  });
});

describe('history', () => {
  /** Three pages, linked by cursor; the second page repeats the last transfer of the first, as the providers do. */
  function threePages() {
    const [a, b, c, d, e] = [transfer(), transfer(), transfer(), transfer(), transfer()] as [
      ChainTransfer,
      ChainTransfer,
      ChainTransfer,
      ChainTransfer,
      ChainTransfer,
    ];
    const pages = new Map<string | null, HistoryPage>([
      [null, { transfers: [a, b], cursor: 'c1', done: false }],
      ['c1', { transfers: [b, c], cursor: 'c2', done: false }],
      ['c2', { transfers: [d, e], cursor: 'c3', done: true }],
    ]);
    return { pages, total: 5 };
  }

  it('resumes after an interrupted page without duplicates', async () => {
    const { pages, total } = threePages();
    let failOnce = true;
    const solana = fakeProvider();
    solana.historyPage.mockImplementation(async (_address, _chain, cursor) => {
      if (cursor === 'c1' && failOnce) throw new ProviderError('Helius is busy.');
      return pages.get(cursor)!;
    });
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);

    await run(queue, id);
    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'error',
      error: 'Helius is busy.',
      cursor: 'c1',
      historyDone: false,
    });
    expect(await db.select().from(walletTransfers)).toHaveLength(2);

    failOnce = false;
    await run(queue, id);
    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'ok',
      error: null,
      cursor: 'c3',
      historyDone: true,
    });
    expect(await db.select().from(walletTransfers)).toHaveLength(total);
    expect(solana.historyPage.mock.calls.map((call) => call[2])).toEqual([null, 'c1', 'c1', 'c2']);
  });

  it('reads at most 50 pages in a run and carries on from its cursor in the next run', async () => {
    let calls = 0;
    const solana = fakeProvider();
    solana.historyPage.mockImplementation(async () => ({
      transfers: [transfer()],
      cursor: `p${++calls}`,
      done: calls === 51,
    }));
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);

    await run(queue, id);

    expect(solana.historyPage.mock.calls.map((call) => call[2])).toEqual([
      null,
      ...Array.from({ length: 50 }, (_, i) => `p${i + 1}`),
    ]);
    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'ok',
      error: null,
      cursor: 'p51',
      historyDone: true,
    });
    expect(await db.select().from(walletTransfers)).toHaveLength(51);
  });

  it('leaves a chain that hit the page limit queued, behind the wallets that wait, until its history is done', async () => {
    const other = 'So11111111111111111111111111111111111111112';
    const order: string[] = [];
    let bigRuns = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const solana = fakeProvider();
    // The big wallet's first run never reports done, but its cursor moves on every page; its second run finishes.
    let pages = 0;
    solana.historyPage.mockImplementation(async (address) =>
      address === SOL_ADDRESS && bigRuns < 2 ? { transfers: [], cursor: `more${++pages}`, done: false } : onePage([]),
    );
    solana.holdings.mockImplementation(async (address) => {
      order.push(address === other ? 'small' : `big${++bigRuns}`);
      if (address === other) await gate;
      return [];
    });
    const { db, queue } = await setup({ solana });
    const big = await newWallet(db, 'solana', SOL_ADDRESS);
    const small = await newWallet(db, 'solana', other);

    queue.enqueue(big);
    await vi.waitFor(() => expect(order).toEqual(['big1']));
    queue.enqueue(small);
    await vi.waitFor(() => expect(order).toEqual(['big1', 'small']));
    // The big wallet waits its turn: not ok, not an error, still loading its history.
    expect(await chainRow(db, big, 'solana')).toMatchObject({
      status: 'queued',
      error: null,
      cursor: 'more50',
      historyDone: false,
    });
    release();
    await queue.idle();

    expect(order).toEqual(['big1', 'small', 'big2']);
    expect(await chainRow(db, big, 'solana')).toMatchObject({ status: 'ok', historyDone: true });
    expect(await chainRow(db, small, 'solana')).toMatchObject({ status: 'ok', historyDone: true });
  });

  it('ends the chain in error, without queuing it again, when a page is not done and returns the cursor it was given', async () => {
    const solana = fakeProvider();
    solana.historyPage.mockImplementation(async () => ({ transfers: [], cursor: 'stuck', done: false }));
    const { db, queue, log } = await setup({ solana });
    const id = await newWallet(db);

    await run(queue, id);

    // The first page moves the cursor from null to 'stuck'; the second gets 'stuck' back and stops the run.
    expect(solana.historyPage.mock.calls.map((call) => call[2])).toEqual([null, 'stuck']);
    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'error',
      error: 'The provider’s history stopped moving forward. Try again later.',
      historyDone: false,
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('ends the chain in error when a page is not done and has no cursor to continue from', async () => {
    const solana = fakeProvider();
    solana.historyPage.mockImplementation(async () => ({ transfers: [], cursor: null, done: false }));
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);
    await db.update(walletChains).set({ cursor: 'saved' }).where(eq(walletChains.walletId, id));

    await run(queue, id);

    expect(solana.historyPage).toHaveBeenCalledTimes(1);
    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'error',
      cursor: 'saved',
      error: 'The provider’s history stopped moving forward. Try again later.',
    });
  });

  it('ends a run that reaches done within the page limit ok', async () => {
    const solana = fakeProvider();
    let page = 0;
    solana.historyPage.mockImplementation(async () => {
      page += 1;
      return { transfers: [], cursor: `p${page}`, done: page === 50 };
    });
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);
    await run(queue, id);
    expect(solana.historyPage).toHaveBeenCalledTimes(50);
    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'ok', historyDone: true, error: null });
  });

  it('keeps asking from the stored cursor on later runs once history is done', async () => {
    const solana = fakeProvider({ transfers: [transfer()] });
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);
    await run(queue, id);
    await run(queue, id);
    expect(solana.historyPage.mock.calls.map((call) => call[2])).toEqual([null, 'end']);
    expect(await chainRow(db, id, 'solana')).toMatchObject({ historyDone: true });
  });

  it("fills a blank transfer symbol from the wallet's holdings, then the token cache, else keeps it blank", async () => {
    const cachedMint = 'CachedMint1111111111111111111111111111111111';
    const unknownMint = 'UnknownMint111111111111111111111111111111111';
    const blank = (token: string) => transfer({ token, symbol: '', seq: token, decimals: 6 });
    const transfers = [blank(USDC_MINT), blank(cachedMint), blank(unknownMint)];
    const { db, queue } = await setup({ solana: fakeProvider({ holdings: [usdc('5000000')], transfers }) });
    await db
      .insert(tokenMeta)
      .values({ chain: 'solana', token: cachedMint, symbol: 'CACHE', name: 'Cached', decimals: 6 });
    const id = await newWallet(db);
    await run(queue, id);

    const rows = await db
      .select({ token: walletTransfers.token, symbol: walletTransfers.symbol })
      .from(walletTransfers);
    expect(Object.fromEntries(rows.map((row) => [row.token, row.symbol]))).toEqual({
      [USDC_MINT]: 'USDC',
      [cachedMint]: 'CACHE',
      [unknownMint]: '',
    });
  });
});

describe('failures', () => {
  it('keeps the last value when a sync fails', async () => {
    const solana = fakeProvider({ holdings: [sol('2000000000')], transfers: [transfer()] });
    const { db, queue } = await setup({ solana, prices: fakePrices({ [SOL]: 150 }) });
    const id = await newWallet(db);
    await run(queue, id);
    const before = await cryptoUsdMinor(db);
    expect(before).toBe(30000);

    solana.holdings.mockRejectedValue(new ProviderError('Helius answered with HTTP 500.'));
    await run(queue, id);

    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'error',
      error: 'Helius answered with HTTP 500.',
    });
    expect(await cryptoUsdMinor(db)).toBe(before);
    expect(await db.select().from(walletTransfers)).toHaveLength(1);
  });

  it('keeps the stored tokens when pricing fails after the holdings were read', async () => {
    const prices = fakePrices({ [SOL]: 150 });
    const { db, queue } = await setup({ solana: fakeProvider({ holdings: [sol('2000000000')] }), prices });
    const id = await newWallet(db);
    await run(queue, id);

    prices.current.mockRejectedValue(
      new ProviderError('The provider at https://coins.llama.fi/prices/current answered with HTTP 500.'),
    );
    await run(queue, id);

    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'error' });
    expect(await cryptoUsdMinor(db)).toBe(30000);
  });

  it('shows a generic message for an unexpected error and logs the real one', async () => {
    const cause = new Error('connection reset by peer');
    const solana = fakeProvider({ holdings: [sol('1')] });
    solana.holdings.mockRejectedValue(cause);
    const { db, queue, log } = await setup({ solana });
    const id = await newWallet(db);
    await run(queue, id);

    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'error', error: SYNC_ERROR });
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`wallet ${id} solana`), cause);
  });

  it('marks a missing key as an error on that family only', async () => {
    const solana = fakeProvider();
    solana.holdings.mockRejectedValue(new MissingKeyError('Add HELIUS_API_KEY to .env to sync Solana wallets.'));
    const evm = fakeProvider({ holdings: [eth('1000000000000000000')] });
    const { db, queue, log } = await setup({ solana, evm, prices: fakePrices({ [ETH]: 3000 }) });
    const solWallet = await newWallet(db, 'solana');
    const ethWallet = await newWallet(db, 'evm');
    queue.enqueue(solWallet);
    queue.enqueue(ethWallet);
    await queue.idle();

    expect(await chainRow(db, solWallet, 'solana')).toMatchObject({
      status: 'error',
      error: 'Add HELIUS_API_KEY to .env to sync Solana wallets.',
    });
    expect(await chainRow(db, ethWallet, 'ethereum')).toMatchObject({ status: 'ok', error: null });
    expect(log).not.toHaveBeenCalled();
  });

  it('carries on with the next chain after one fails', async () => {
    const evm = fakeProvider();
    evm.holdings.mockImplementation(async (_address, chain) => {
      if (chain === 'solana') throw new ProviderError('No such chain.');
      return [eth('1000000000000000000')];
    });
    const { db, queue } = await setup({ evm, prices: fakePrices({ [ETH]: 3000 }) });
    const id = await newWallet(db, 'evm');
    // Only Ethereum exists for EVM wallets today; a second chain row stands in for a chain added later.
    await db.insert(walletChains).values({ walletId: id, chain: 'solana' });
    await run(queue, id);

    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'error', error: 'No such chain.' });
    expect(await chainRow(db, id, 'ethereum')).toMatchObject({ status: 'ok' });
  });
});

describe('the queue', () => {
  it('runs one wallet at a time and ignores duplicate enqueues', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const seen: string[] = [];
    const solana = fakeProvider();
    solana.holdings.mockImplementation(async (address) => {
      seen.push(address);
      if (seen.length === 1) await gate;
      return [];
    });
    const { db, queue } = await setup({ solana });
    const a = await newWallet(db, 'solana', SOL_ADDRESS);
    const b = await newWallet(db, 'solana', 'So11111111111111111111111111111111111111112');

    queue.enqueue(a);
    queue.enqueue(a);
    queue.enqueue(b);
    await vi.waitFor(() => expect(seen).toEqual([SOL_ADDRESS]));
    queue.enqueue(a);
    expect(await chainRow(db, b, 'solana')).toMatchObject({ status: 'queued' });
    expect(seen).toEqual([SOL_ADDRESS]);

    release();
    await queue.idle();
    expect(seen).toEqual([SOL_ADDRESS, 'So11111111111111111111111111111111111111112']);
    expect(await chainRow(db, a, 'solana')).toMatchObject({ status: 'ok' });
    expect(await chainRow(db, b, 'solana')).toMatchObject({ status: 'ok' });
  });

  it('syncs a wallet again when it is enqueued after its run ended', async () => {
    const solana = fakeProvider({ holdings: [sol('1')] });
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);
    await run(queue, id);
    await run(queue, id);
    expect(solana.holdings).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a wallet fails in an unexpected way', async () => {
    const solana = fakeProvider({ holdings: [sol('1')] });
    const { db, queue, log } = await setup({ solana });
    const first = await newWallet(db, 'solana', SOL_ADDRESS);
    const second = await newWallet(db, 'solana', 'So11111111111111111111111111111111111111112');
    // The database fails on the first wallet's first write, which is neither a provider error nor a missing key.
    const broken = new Error('database is down');
    const spy = vi.spyOn(db, 'update').mockImplementationOnce(() => {
      throw broken;
    });
    queue.enqueue(first);
    queue.enqueue(second);
    await queue.idle();
    spy.mockRestore();

    expect(log).toHaveBeenCalledWith(expect.any(String), broken);
    expect(await chainRow(db, second, 'solana')).toMatchObject({ status: 'ok' });
  });

  it('enqueueAll queues every wallet that is not archived', async () => {
    const solana = fakeProvider({ holdings: [sol('1')] });
    const { db, queue } = await setup({ solana });
    const live = await newWallet(db, 'solana', SOL_ADDRESS);
    const archived = await seedWallet(db, {
      label: 'Old',
      family: 'solana',
      address: 'So11111111111111111111111111111111111111112',
      archived: true,
    });
    queue.enqueueAll();
    await queue.idle();

    expect(solana.holdings).toHaveBeenCalledTimes(1);
    expect(solana.holdings).toHaveBeenCalledWith(SOL_ADDRESS, 'solana');
    expect(await chainRow(db, live, 'solana')).toMatchObject({ status: 'ok' });
    expect(await chainRow(db, archived, 'solana')).toMatchObject({ status: 'ok', lastSyncedAt: null });
  });

  it('does nothing for a wallet that was queued and then archived', async () => {
    const solana = fakeProvider({ holdings: [sol('1')] });
    const { db, queue } = await setup({ solana });
    const id = await newWallet(db);
    await db.update(accounts).set({ archived: true }).where(eq(accounts.id, id));

    await run(queue, id);

    expect(solana.holdings).not.toHaveBeenCalled();
    expect(solana.historyPage).not.toHaveBeenCalled();
    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'queued', lastSyncedAt: null, cursor: null });
    expect(await db.select().from(walletTokens)).toHaveLength(0);
  });

  it("uses the provider of the wallet's family", async () => {
    const { db, queue, solana, evm } = await setup({ evm: fakeProvider({ holdings: [] }) });
    const id = await newWallet(db, 'evm', OTHER_ETH_ADDRESS);
    await run(queue, id);
    expect(solana.holdings).not.toHaveBeenCalled();
    expect(evm.holdings).toHaveBeenCalledWith(OTHER_ETH_ADDRESS, 'ethereum');
  });
});

describe('transfer prices', () => {
  const insertPending = async (db: Awaited<ReturnType<typeof setup>>['db'], walletId: string, count: number) => {
    await db.insert(walletTransfers).values(
      Array.from({ length: count }, (_, i) => ({
        walletId,
        chain: 'solana' as const,
        txId: `old${i}`,
        seq: 'native',
        token: 'native',
        symbol: 'SOL',
        decimals: 9,
        direction: 'in' as const,
        amountRaw: '1000000000',
        at: new Date(Date.UTC(2026, 0, 1, 0, i)),
      })),
    );
  };

  it('marks unpriceable transfers missing and never asks again', async () => {
    const at = '2026-11-03T10:00:00.000Z';
    const priced = transfer({ at });
    const unknownMint = 'UnknownMint111111111111111111111111111111111';
    const unpriceable = transfer({ token: unknownMint, symbol: 'JUNK', decimals: 6, at });
    const prices = fakePrices({}, { [`${SOL}@${at}`]: 100 });
    const { db, queue } = await setup({ solana: fakeProvider({ transfers: [priced, unpriceable] }), prices });
    const id = await newWallet(db);
    await run(queue, id);

    const rows = await db
      .select({
        token: walletTransfers.token,
        priceStatus: walletTransfers.priceStatus,
        usdMinor: walletTransfers.usdMinor,
      })
      .from(walletTransfers);
    expect(rows.sort((a, b) => a.token.localeCompare(b.token))).toEqual([
      { token: 'native', priceStatus: 'priced', usdMinor: 10000 },
      { token: unknownMint, priceStatus: 'missing', usdMinor: null },
    ]);
    expect(prices.historical).toHaveBeenCalledTimes(1);

    await run(queue, id);
    expect(prices.historical).toHaveBeenCalledTimes(1);
    expect((await db.select().from(walletTransfers)).filter((row) => row.priceStatus === 'pending')).toEqual([]);
  });

  it('marks a transfer worth more than a believable amount missing instead of failing the chain', async () => {
    const at = '2026-11-03T10:00:00.000Z';
    const absurd = transfer({ at, amountRaw: '1000000000000000000' });
    const prices = fakePrices({}, { [`${SOL}@${at}`]: 1e12 });
    const { db, queue } = await setup({ solana: fakeProvider({ transfers: [absurd] }), prices });
    const id = await newWallet(db);
    await run(queue, id);

    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'ok', error: null });
    expect(
      await db
        .select({ priceStatus: walletTransfers.priceStatus, usdMinor: walletTransfers.usdMinor })
        .from(walletTransfers),
    ).toEqual([{ priceStatus: 'missing', usdMinor: null }]);
  });

  it('prices pending transfers 100 at a time', async () => {
    const prices = fakePrices();
    const { db, queue } = await setup({ prices });
    const id = await newWallet(db);
    await insertPending(db, id, 250);
    await run(queue, id);

    expect(prices.historical.mock.calls.map(([requests]) => requests.length)).toEqual([100, 100, 50]);
    expect((await db.select().from(walletTransfers)).every((row) => row.priceStatus === 'missing')).toBe(true);
  });

  it('leaves transfers pending, and asks again next run, when the price service fails', async () => {
    const prices = fakePrices();
    prices.historical.mockRejectedValueOnce(new ProviderError('DefiLlama answered with HTTP 500.'));
    const { db, queue } = await setup({ prices });
    const id = await newWallet(db);
    await insertPending(db, id, 3);

    await run(queue, id);
    expect(await chainRow(db, id, 'solana')).toMatchObject({
      status: 'error',
      error: 'DefiLlama answered with HTTP 500.',
    });
    expect((await db.select().from(walletTransfers)).every((row) => row.priceStatus === 'pending')).toBe(true);

    await run(queue, id);
    expect(await chainRow(db, id, 'solana')).toMatchObject({ status: 'ok' });
    expect((await db.select().from(walletTransfers)).every((row) => row.priceStatus === 'missing')).toBe(true);
  });
});

describe('refreshPrices', () => {
  it('refreshes prices hourly for all holdings', async () => {
    const { db } = await setup();
    const solWallet = await seedWallet(db, {
      family: 'solana',
      address: SOL_ADDRESS,
      tokens: [
        { token: 'native', symbol: 'SOL', decimals: 9, amountRaw: '2000000000', priceUsd: 100, valueUsdMinor: 20000 },
        { token: USDC_MINT, symbol: 'USDC', decimals: 6, amountRaw: '5000000', priceUsd: 1, valueUsdMinor: 500 },
      ],
    });
    const ethWallet = await seedWallet(db, {
      label: 'Eth',
      family: 'evm',
      address: ETH_ADDRESS,
      tokens: [
        {
          token: 'native',
          symbol: 'ETH',
          decimals: 18,
          amountRaw: '1000000000000000000',
          priceUsd: 2000,
          valueUsdMinor: 200000,
        },
      ],
    });
    const prices = fakePrices({ [SOL]: 150, [ETH]: 3000 });

    await refreshPrices(db, prices);

    expect(prices.current).toHaveBeenCalledTimes(1);
    const value = async (walletId: string, token: string) =>
      (
        await db
          .select({ priceUsd: walletTokens.priceUsd, valueUsdMinor: walletTokens.valueUsdMinor })
          .from(walletTokens)
          .where(and(eq(walletTokens.walletId, walletId), eq(walletTokens.token, token)))
      )[0];
    expect(await value(solWallet, 'native')).toEqual({ priceUsd: 150, valueUsdMinor: 30000 });
    expect(await value(ethWallet, 'native')).toEqual({ priceUsd: 3000, valueUsdMinor: 300000 });
    // No quote this hour: the stored price and value stay; only a full sync may clear them.
    expect(await value(solWallet, USDC_MINT)).toEqual({ priceUsd: 1, valueUsdMinor: 500 });
  });

  it('clears the price and value of a token whose new value is beyond a believable size, and refreshes the rest', async () => {
    const { db } = await setup();
    const id = await seedWallet(db, {
      family: 'solana',
      address: SOL_ADDRESS,
      tokens: [
        {
          token: 'native',
          symbol: 'SOL',
          decimals: 9,
          amountRaw: '1000000000000000000',
          priceUsd: 100,
          valueUsdMinor: 10000000000000000,
        },
        { token: USDC_MINT, symbol: 'USDC', decimals: 6, amountRaw: '5000000', priceUsd: 0.5, valueUsdMinor: 250 },
      ],
    });

    await refreshPrices(db, fakePrices({ [SOL]: 1e12, [USDC]: 1 }));

    const rows = await db
      .select({
        token: walletTokens.token,
        priceUsd: walletTokens.priceUsd,
        valueUsdMinor: walletTokens.valueUsdMinor,
      })
      .from(walletTokens)
      .where(eq(walletTokens.walletId, id));
    expect(rows.sort((a, b) => a.token.localeCompare(b.token))).toEqual([
      { token: USDC_MINT, priceUsd: 1, valueUsdMinor: 500 },
      { token: 'native', priceUsd: null, valueUsdMinor: null },
    ]);
  });

  it('leaves every row unchanged when the price call fails', async () => {
    const { db } = await setup();
    await seedWallet(db, {
      family: 'solana',
      address: SOL_ADDRESS,
      tokens: [
        { token: 'native', symbol: 'SOL', decimals: 9, amountRaw: '2000000000', priceUsd: 100, valueUsdMinor: 20000 },
      ],
    });
    const prices = fakePrices();
    prices.current.mockRejectedValue(new ProviderError('DefiLlama answered with HTTP 500.'));

    await expect(refreshPrices(db, prices)).rejects.toThrow('DefiLlama answered with HTTP 500.');

    expect(
      await db
        .select({ priceUsd: walletTokens.priceUsd, valueUsdMinor: walletTokens.valueUsdMinor })
        .from(walletTokens),
    ).toEqual([{ priceUsd: 100, valueUsdMinor: 20000 }]);
  });

  it('leaves a row alone when its amount changed while the prices were fetched', async () => {
    const { db } = await setup();
    const id = await seedWallet(db, {
      family: 'solana',
      address: SOL_ADDRESS,
      tokens: [
        { token: 'native', symbol: 'SOL', decimals: 9, amountRaw: '2000000000', priceUsd: 100, valueUsdMinor: 20000 },
        { token: USDC_MINT, symbol: 'USDC', decimals: 6, amountRaw: '5000000', priceUsd: 1, valueUsdMinor: 500 },
      ],
    });
    const prices = fakePrices({ [SOL]: 150, [USDC]: 1 });
    // A sync commits a new SOL amount (with its own value) while the price call is in flight.
    prices.current.mockImplementation(async (ids) => {
      await db
        .update(walletTokens)
        .set({ amountRaw: '4000000000', valueUsdMinor: 40000 })
        .where(and(eq(walletTokens.walletId, id), eq(walletTokens.token, 'native')));
      return new Map(ids.map((tokenId) => [tokenId, tokenId === SOL ? 150 : 1]));
    });

    await refreshPrices(db, prices);

    const rows = await db.select().from(walletTokens).where(eq(walletTokens.walletId, id));
    const byToken = Object.fromEntries(rows.map((row) => [row.token, row]));
    expect(byToken['native']).toMatchObject({ amountRaw: '4000000000', priceUsd: 100, valueUsdMinor: 40000 });
    expect(byToken[USDC_MINT]).toMatchObject({ priceUsd: 1, valueUsdMinor: 500 });
  });

  it('asks for 100 ids per call and the same token held twice once', async () => {
    const { db } = await setup();
    const tokens = Array.from({ length: 149 }, (_, i) => ({ token: `Mint${i}`, symbol: `T${i}` }));
    await seedWallet(db, { family: 'solana', address: SOL_ADDRESS, tokens });
    await seedWallet(db, {
      label: 'Two',
      family: 'solana',
      address: 'So11111111111111111111111111111111111111112',
      tokens: [
        { token: 'Mint0', symbol: 'T0' },
        { token: 'Mint1', symbol: 'T1' },
      ],
    });
    const prices = fakePrices({ [priceId('solana', 'Mint5')]: 2 });

    await refreshPrices(db, prices);

    expect(prices.current.mock.calls.map(([ids]) => ids.length)).toEqual([100, 49]);
    expect(
      await db
        .select({ valueUsdMinor: walletTokens.valueUsdMinor })
        .from(walletTokens)
        .where(eq(walletTokens.token, 'Mint5')),
    ).toEqual([{ valueUsdMinor: 200 }]);
  });

  it('does nothing when nothing is held', async () => {
    const { db } = await setup();
    const prices = fakePrices();
    await refreshPrices(db, prices);
    expect(prices.current).not.toHaveBeenCalled();
  });
});

describe('requeueInterruptedSyncs', () => {
  it('turns every chain left syncing by a crash back into queued and touches nothing else', async () => {
    const { db } = await setup();
    const crashed = await seedWallet(db, { label: 'Crashed', family: 'evm', address: ETH_ADDRESS });
    await db.update(walletChains).set({ status: 'syncing', cursor: 'c7' }).where(eq(walletChains.walletId, crashed));
    const failed = await seedWallet(db, { label: 'Failed', address: SOL_ADDRESS });
    await db
      .update(walletChains)
      .set({ status: 'error', error: 'Helius is busy.' })
      .where(eq(walletChains.walletId, failed));
    const fine = await seedWallet(db, { label: 'Fine', address: OTHER_ETH_ADDRESS, family: 'evm' });

    await requeueInterruptedSyncs(db);

    expect(await chainRow(db, crashed, 'ethereum')).toMatchObject({ status: 'queued', cursor: 'c7' });
    expect(await chainRow(db, failed, 'solana')).toMatchObject({ status: 'error', error: 'Helius is busy.' });
    expect(await chainRow(db, fine, 'ethereum')).toMatchObject({ status: 'ok' });
  });
});
