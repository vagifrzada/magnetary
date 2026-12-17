import { SECRET_MESSAGE } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { accounts, fxRates, tokenModes, walletChains, walletTransfers, wallets } from '../src/db/schema';
import { cryptoUsdMinor } from '../src/modules/crypto/service';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules, testScope } from './helpers';
import { ETH_ADDRESS, seedWallet, SOL_ADDRESS } from './wallet-fixtures';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const EXISTS_MESSAGE = 'That wallet is already added.';

async function setup() {
  const enqueueSync = vi.fn<(walletId: string) => void>();
  const deps = await testDeps();
  const app = createApp(deps, testModules({ crypto: { queue: { enqueue: enqueueSync, enqueueAll: vi.fn() } } }));
  return { deps, app, agent: await loggedInAgent(app), enqueueSync, scope: await testScope() };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function transfer(
  ctx: Ctx,
  walletId: string,
  row: { txId: string; token: string; direction: 'in' | 'out'; usdMinor: number | null; chain?: 'solana' | 'ethereum' },
) {
  await ctx.deps.db.insert(walletTransfers).values({
    userId: ctx.scope.userId,
    walletId,
    chain: row.chain ?? 'solana',
    seq: '0',
    symbol: row.token,
    decimals: 6,
    amountRaw: '1000000',
    at: new Date('2026-12-02T10:00:00Z'),
    priceStatus: row.usdMinor === null ? 'missing' : 'priced',
    ...row,
  });
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await db.insert(fxRates).values({ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/crypto/wallets', () => {
  it('adds a Solana wallet with one queued chain, an account of its own and a sync request', async () => {
    const ctx = await setup();
    const res = await ctx.agent
      .post('/api/crypto/wallets')
      .send({ label: ' Phantom ', family: 'solana', address: SOL_ADDRESS });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      label: 'Phantom',
      family: 'solana',
      address: SOL_ADDRESS,
      archived: false,
      chains: [
        { chain: 'solana', status: 'queued', error: null, lastSyncedAt: null, historyDone: false, transfers: 0 },
      ],
      valueMinor: 0,
      roi: { inMinor: 0, netInMinor: 0, roiMinor: 0, roiPct: null },
      hiddenCount: 0,
    });
    const [account] = await ctx.deps.db.select().from(accounts).where(eq(accounts.id, res.body.id));
    expect(account).toMatchObject({
      name: 'Phantom',
      type: 'wallet',
      currency: 'USD',
      openingBalanceMinor: 0,
      openedOn: TEST_TODAY,
      archived: false,
    });
    expect(ctx.enqueueSync.mock.calls).toEqual([[res.body.id]]);
  });

  it('adds an Ethereum wallet under the lowercased address with a queued Ethereum chain', async () => {
    const ctx = await setup();
    const res = await ctx.agent
      .post('/api/crypto/wallets')
      .send({ label: 'Metamask', family: 'evm', address: ETH_ADDRESS.toUpperCase().replace('0X', '0x') });
    expect(res.status).toBe(201);
    expect(res.body.address).toBe(ETH_ADDRESS);
    expect(res.body.chains).toEqual([
      { chain: 'ethereum', status: 'queued', error: null, lastSyncedAt: null, historyDone: false, transfers: 0 },
    ]);
    expect(ctx.enqueueSync).toHaveBeenCalledWith(res.body.id);
  });

  it('adds a wallet with the inert queue the test registry uses', async () => {
    const agent = await loggedInAgent(createApp(await testDeps(), testModules()));
    const res = await agent.post('/api/crypto/wallets').send({ label: 'A', family: 'solana', address: SOL_ADDRESS });
    expect(res.status).toBe(201);
    expect(res.body.chains[0].status).toBe('queued');
  });

  it('answers 409 wallet_exists for the same address again, however its case is written', async () => {
    const ctx = await setup();
    const body = { label: 'Metamask', family: 'evm', address: ETH_ADDRESS };
    expect((await ctx.agent.post('/api/crypto/wallets').send(body)).status).toBe(201);
    const again = await ctx.agent
      .post('/api/crypto/wallets')
      .send({ ...body, label: 'Copy', address: `0x${ETH_ADDRESS.slice(2).toUpperCase()}` });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: 'wallet_exists', details: EXISTS_MESSAGE });
    expect(await ctx.deps.db.select().from(accounts)).toHaveLength(1);
    expect(ctx.enqueueSync).toHaveBeenCalledTimes(1);
  });

  it('takes a Solana address with spaces around it for the wallet that is already there', async () => {
    const ctx = await setup();
    await seedWallet(ctx.deps.db, { family: 'solana', address: SOL_ADDRESS });
    const res = await ctx.agent
      .post('/api/crypto/wallets')
      .send({ label: 'Again', family: 'solana', address: ` ${SOL_ADDRESS} ` });
    expect(res.status).toBe(409);
  });

  it('answers 400 validation for a bad address, a missing label and an extra field', async () => {
    const ctx = await setup();
    for (const body of [
      { label: 'x', family: 'evm', address: SOL_ADDRESS },
      { label: 'x', family: 'solana', address: ETH_ADDRESS },
      { family: 'solana', address: SOL_ADDRESS },
      { label: 'x', family: 'solana', address: SOL_ADDRESS, chains: ['solana'] },
      { label: 'x', family: 'bitcoin', address: SOL_ADDRESS },
    ]) {
      const res = await ctx.agent.post('/api/crypto/wallets').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation');
    }
    expect(await ctx.deps.db.select().from(accounts)).toHaveLength(0);
  });

  describe('a seed phrase typed into the label', () => {
    const PHRASE = 'cat dog fox cow ant bee eel elk emu hen owl pig';

    /** Fails when `secret` shows up in the answer, the headers or anything logged. */
    const expectNothingSeen = (secret: string, ...seenParts: unknown[]) => {
      const seen = JSON.stringify(seenParts);
      // Pairs of neighboring words, because a short word alone turns up in plain text such as "application".
      const words = secret.split(' ');
      for (const part of [secret, ...words.slice(1).map((word, i) => `${words[i]} ${word}`)])
        expect(seen).not.toContain(part);
    };

    it('refuses it on create with the fixed copy, storing, echoing and logging nothing', async () => {
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => {}),
      );
      const ctx = await setup();
      const res = await ctx.agent
        .post('/api/crypto/wallets')
        .send({ label: PHRASE, family: 'solana', address: SOL_ADDRESS });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'looks_like_secret', details: SECRET_MESSAGE });
      expectNothingSeen(
        PHRASE,
        res.body,
        res.text,
        res.headers,
        spies.map((spy) => spy.mock.calls),
      );
      expect(await ctx.deps.db.select().from(accounts)).toHaveLength(0);
      expect(ctx.enqueueSync).not.toHaveBeenCalled();
    });

    it('refuses it on rename with the fixed copy and leaves the name as it was', async () => {
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => {}),
      );
      const ctx = await setup();
      const id = await seedWallet(ctx.deps.db, { label: 'Old' });
      const res = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ label: PHRASE });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'looks_like_secret', details: SECRET_MESSAGE });
      expectNothingSeen(
        PHRASE,
        res.body,
        res.text,
        res.headers,
        spies.map((spy) => spy.mock.calls),
      );
      const [account] = await ctx.deps.db.select().from(accounts).where(eq(accounts.id, id));
      expect(account!.name).toBe('Old');
    });
  });

  describe('a private key or seed phrase', () => {
    const SEED = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
    const HEX_KEY = `0x${'ab12'.repeat(16)}`;
    const BASE58_KEY = '5'.repeat(88);
    const secrets: [string, Record<string, unknown>][] = [
      ['a seed phrase', { label: 'x', family: 'solana', address: SEED }],
      ['a hex key', { label: 'x', family: 'evm', address: HEX_KEY }],
      ['a base58 key', { label: 'x', family: 'solana', address: BASE58_KEY }],
      ['a seed phrase with an invalid family', { label: 'x', family: 'bitcoin', address: SEED }],
      ['an address with a seed phrase after it', { label: 'x', family: 'solana', address: `${SOL_ADDRESS} ${SEED}` }],
      [
        'an address with a hex key before it',
        { label: 'x', family: 'evm', address: `${HEX_KEY.slice(2)} ${ETH_ADDRESS}` },
      ],
      ['a seed phrase with no family and no label', { address: SEED }],
      [
        'a numbered seed phrase',
        {
          label: 'x',
          family: 'evm',
          address: SEED.split(' ')
            .map((w, i) => `${i + 1}. ${w}`)
            .join(' '),
        },
      ],
    ];

    it.each(secrets)(
      'refuses %s with the fixed copy only, storing, echoing and logging nothing',
      async (_name, body) => {
        const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
          vi.spyOn(console, method).mockImplementation(() => {}),
        );
        const ctx = await setup();
        const res = await ctx.agent.post('/api/crypto/wallets').send(body);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'looks_like_secret', details: SECRET_MESSAGE });

        const secret = String(body.address);
        const seen = JSON.stringify([res.body, res.text, res.headers, spies.map((spy) => spy.mock.calls)]);
        for (const part of [secret, ...secret.split(/[\s.]+/).filter((word) => word.length > 5)])
          expect(seen).not.toContain(part);
        expect(await ctx.deps.db.select().from(accounts)).toHaveLength(0);
        expect(await ctx.deps.db.select().from(wallets)).toHaveLength(0);
        expect(ctx.enqueueSync).not.toHaveBeenCalled();
      },
    );
  });
});

describe('GET /api/crypto/wallets', () => {
  it('lists active wallets by label, then archived ones, with the value in the requested currency', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    await seedWallet(db, {
      label: 'Zed',
      address: SOL_ADDRESS,
      tokens: [{ token: 'native', symbol: 'SOL', priceUsd: 100, valueUsdMinor: 10000 }],
    });
    await seedWallet(db, { label: 'Old', family: 'evm', address: ETH_ADDRESS, archived: true });
    await seedWallet(db, { label: 'Alpha', address: 'So11111111111111111111111111111111111111112' });

    const usd = await ctx.agent.get('/api/crypto/wallets');
    expect(usd.status).toBe(200);
    expect(usd.body.wallets.map((w: { label: string }) => w.label)).toEqual(['Alpha', 'Zed', 'Old']);
    expect(usd.body.wallets.map((w: { valueMinor: number }) => w.valueMinor)).toEqual([0, 10000, 0]);
    const azn = await ctx.agent.get('/api/crypto/wallets?currency=AZN');
    expect(azn.body.wallets.map((w: { valueMinor: number }) => w.valueMinor)).toEqual([0, 17000, 0]);
  });

  it('gives the active wallets’ total as their summed USD converted once, as Home does', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    // Each 0.05 USD is 0.085 AZN, which rounds to 0.09; together they are 0.10 USD, which is 0.17 AZN.
    await seedWallet(db, { label: 'A', tokens: [{ token: 'native', symbol: 'SOL', valueUsdMinor: 5 }] });
    await seedWallet(db, {
      label: 'B',
      family: 'evm',
      address: ETH_ADDRESS,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 5 }],
    });
    await seedWallet(db, {
      label: 'Old',
      address: 'So11111111111111111111111111111111111111112',
      archived: true,
      tokens: [{ token: 'native', symbol: 'SOL', valueUsdMinor: 500 }],
    });

    const azn = await ctx.agent.get('/api/crypto/wallets?currency=AZN');
    expect(azn.body.wallets.map((w: { valueMinor: number }) => w.valueMinor)).toEqual([9, 9, 850]);
    expect(azn.body.totalMinor).toBe(17);
    expect((await ctx.agent.get('/api/crypto/wallets')).body.totalMinor).toBe(10);
  });

  it('needs a rate for AZN only once a wallet holds something', async () => {
    const ctx = await setup();
    await ctx.deps.db.delete(fxRates);
    const id = await seedWallet(ctx.deps.db);
    const empty = await ctx.agent.get('/api/crypto/wallets?currency=AZN');
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ wallets: [{ valueMinor: 0 }], totalMinor: 0 });

    await seedWallet(ctx.deps.db, {
      label: 'Funded',
      family: 'evm',
      address: ETH_ADDRESS,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 100 }],
    });
    const funded = await ctx.agent.get('/api/crypto/wallets?currency=AZN');
    expect(funded.status).toBe(503);
    expect(funded.body.error).toBe('rates_missing');
    expect((await ctx.agent.get(`/api/crypto/wallets/${id}?currency=AZN`)).status).toBe(200);
  });

  it('answers 400 for an unknown currency and 401 without a session', async () => {
    const ctx = await setup();
    expect((await ctx.agent.get('/api/crypto/wallets?currency=EUR')).status).toBe(400);
    expect((await request(ctx.app).get('/api/crypto/wallets')).status).toBe(401);
  });
});

describe('GET /api/crypto/wallets/:id', () => {
  async function detailSetup() {
    const ctx = await setup();
    const { db } = ctx.deps;
    const id = await seedWallet(db, {
      tokens: [
        { token: 'spam', symbol: 'SPAM', valueUsdMinor: null },
        { token: 'usdc', symbol: 'USDC', amountRaw: '100000000', priceUsd: 1, valueUsdMinor: 10000 },
        { token: 'meme', symbol: 'MEME', priceUsd: 5, valueUsdMinor: 5000 },
        { token: 'rare', symbol: 'RARE', amountRaw: '1500000', valueUsdMinor: null },
      ],
    });
    await db.insert(tokenModes).values([
      { userId: ctx.scope.userId, chain: 'solana', token: 'meme', mode: 'hidden' },
      { userId: ctx.scope.userId, chain: 'solana', token: 'rare', mode: 'shown' },
    ]);
    await transfer(ctx, id, { txId: 'a', token: 'usdc', direction: 'in', usdMinor: 10000 });
    await transfer(ctx, id, { txId: 'b', token: 'usdc', direction: 'out', usdMinor: 2000 });
    await transfer(ctx, id, { txId: 'c', token: 'meme', direction: 'in', usdMinor: 900 });
    await transfer(ctx, id, { txId: 'd', token: 'spam', direction: 'in', usdMinor: null });
    return { ctx, id };
  }

  it('values only the visible tokens, counts the hidden ones and lists every token in order', async () => {
    const { ctx, id } = await detailSetup();
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.wallet).toMatchObject({ id, valueMinor: 10000, hiddenCount: 2 });
    expect(res.body.wallet.chains).toEqual([
      { chain: 'solana', status: 'ok', error: null, lastSyncedAt: null, historyDone: false, transfers: 4 },
    ]);
    expect(res.body.tokens).toEqual([
      {
        chain: 'solana',
        token: 'usdc',
        symbol: 'USDC',
        name: 'USDC',
        amount: '100',
        priceUsd: 1,
        valueMinor: 10000,
        mode: 'auto',
        visible: true,
      },
      {
        chain: 'solana',
        token: 'rare',
        symbol: 'RARE',
        name: 'RARE',
        amount: '1.5',
        priceUsd: null,
        valueMinor: null,
        mode: 'shown',
        visible: true,
      },
      {
        chain: 'solana',
        token: 'meme',
        symbol: 'MEME',
        name: 'MEME',
        amount: '1',
        priceUsd: 5,
        valueMinor: 5000,
        mode: 'hidden',
        visible: false,
      },
      {
        chain: 'solana',
        token: 'spam',
        symbol: 'SPAM',
        name: 'SPAM',
        amount: '1',
        priceUsd: null,
        valueMinor: null,
        mode: 'auto',
        visible: false,
      },
    ]);
  });

  it('works out the ROI from priced transfers of tokens that are not hidden by hand', async () => {
    const { ctx, id } = await detailSetup();
    const { body } = await ctx.agent.get(`/api/crypto/wallets/${id}`);
    // $100 in, $20 out, now worth $100: netIn $80, ROI $20 on $100 in.
    expect(body.wallet.roi).toEqual({ inMinor: 10000, netInMinor: 8000, roiMinor: 2000, roiPct: 0.2 });
  });

  it('converts the value, the tokens and the ROI money to AZN at 1.7', async () => {
    const { ctx, id } = await detailSetup();
    const { body } = await ctx.agent.get(`/api/crypto/wallets/${id}?currency=AZN`);
    expect(body.wallet.valueMinor).toBe(17000);
    expect(body.wallet.roi).toEqual({ inMinor: 17000, netInMinor: 13600, roiMinor: 3400, roiPct: 0.2 });
    expect(body.tokens.map((t: { valueMinor: number | null }) => t.valueMinor)).toEqual([17000, null, 8500, null]);
  });

  it('has no ROI percentage and no tokens for a wallet nothing has arrived in', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db);
    const { body } = await ctx.agent.get(`/api/crypto/wallets/${id}`);
    expect(body.wallet.roi).toEqual({ inMinor: 0, netInMinor: 0, roiMinor: 0, roiPct: null });
    expect(body.tokens).toEqual([]);
  });

  it('answers 404 for an unknown wallet and for an account that is not a wallet', async () => {
    const ctx = await setup();
    expect((await ctx.agent.get(`/api/crypto/wallets/${MISSING_ID}`)).status).toBe(404);
    const [bank] = await ctx.deps.db
      .insert(accounts)
      .values({
        userId: ctx.scope.userId,
        name: 'Bank',
        type: 'bank',
        currency: 'AZN',
        openingBalanceMinor: 0,
        openedOn: TEST_TODAY,
      })
      .returning();
    expect((await ctx.agent.get(`/api/crypto/wallets/${bank!.id}`)).status).toBe(404);
    expect((await ctx.agent.get('/api/crypto/wallets/not-a-uuid')).status).toBe(400);
  });
});

describe('PUT /api/crypto/token-modes', () => {
  it('applies to every wallet that holds the token on the chain', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const tokens = [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 }];
    const first = await seedWallet(db, { label: 'One', tokens });
    const second = await seedWallet(db, {
      label: 'Two',
      address: 'So11111111111111111111111111111111111111112',
      tokens,
    });

    const hide = await ctx.agent
      .put('/api/crypto/token-modes')
      .send({ chain: 'solana', token: 'usdc', mode: 'hidden' });
    expect(hide.status).toBe(204);
    for (const id of [first, second]) {
      const { body } = await ctx.agent.get(`/api/crypto/wallets/${id}`);
      expect(body.wallet).toMatchObject({ valueMinor: 0, hiddenCount: 1 });
      expect(body.tokens[0]).toMatchObject({ mode: 'hidden', visible: false });
    }
  });

  it('replaces a mode that is already set and removes it for auto', async () => {
    const ctx = await setup();
    const put = (mode: string) =>
      ctx.agent.put('/api/crypto/token-modes').send({ chain: 'ethereum', token: '0xabc', mode });
    await put('hidden');
    await put('shown');
    expect(await ctx.deps.db.select().from(tokenModes)).toEqual([
      { userId: ctx.scope.userId, chain: 'ethereum', token: '0xabc', mode: 'shown' },
    ]);
    expect((await put('auto')).status).toBe(204);
    expect(await ctx.deps.db.select().from(tokenModes)).toEqual([]);
    expect((await put('auto')).status).toBe(204);
  });

  it('answers 400 for an unknown mode or chain', async () => {
    const ctx = await setup();
    expect(
      (await ctx.agent.put('/api/crypto/token-modes').send({ chain: 'solana', token: 'x', mode: 'pinned' })).status,
    ).toBe(400);
    expect(
      (await ctx.agent.put('/api/crypto/token-modes').send({ chain: 'bitcoin', token: 'x', mode: 'hidden' })).status,
    ).toBe(400);
  });
});

describe('PATCH /api/crypto/wallets/:id', () => {
  it('renames the wallet and its account together', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db, { label: 'Old' });
    const res = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ label: ' Hot wallet ' });
    expect(res.status).toBe(200);
    expect(res.body.label).toBe('Hot wallet');
    const [account] = await ctx.deps.db.select().from(accounts).where(eq(accounts.id, id));
    expect(account!.name).toBe('Hot wallet');
  });

  it('archives and unarchives, and an archived wallet leaves the crypto total', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const id = await seedWallet(db, { tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 }] });
    await seedWallet(db, {
      label: 'Other',
      address: ETH_ADDRESS,
      family: 'evm',
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 2500 }],
    });
    expect(await cryptoUsdMinor(await testScope())).toBe(12500);

    const archived = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ archived: true });
    expect(archived.body).toMatchObject({ archived: true, valueMinor: 10000 });
    expect(await cryptoUsdMinor(await testScope())).toBe(2500);
    expect((await db.select().from(accounts).where(eq(accounts.id, id)))[0]!.archived).toBe(true);

    await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ archived: false });
    expect(await cryptoUsdMinor(await testScope())).toBe(12500);
  });

  it('unarchiving queues every chain that is not syncing and asks for a sync', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const id = await seedWallet(db, { archived: true, family: 'evm', address: ETH_ADDRESS });
    await db
      .update(walletChains)
      .set({ status: 'error', error: 'Alchemy refused' })
      .where(eq(walletChains.walletId, id));
    await db
      .insert(walletChains)
      .values({ userId: ctx.scope.userId, walletId: id, chain: 'solana', status: 'syncing' });

    const res = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ archived: false });

    expect(res.status).toBe(200);
    expect(res.body.archived).toBe(false);
    expect(res.body.chains.map(({ chain, status }: { chain: string; status: string }) => [chain, status])).toEqual([
      ['solana', 'syncing'],
      ['ethereum', 'queued'],
    ]);
    expect(ctx.enqueueSync.mock.calls).toEqual([[id]]);
  });

  it('archiving, or archived false on an active wallet, asks for no sync', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const id = await seedWallet(db);

    const unchanged = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ archived: false });
    expect(unchanged.body.chains[0].status).toBe('ok');
    const archived = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({ archived: true });
    expect(archived.body).toMatchObject({ archived: true });
    expect(archived.body.chains[0].status).toBe('ok');

    expect(ctx.enqueueSync).not.toHaveBeenCalled();
  });

  it('leaves everything as it is for an empty patch', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db, { label: 'Same' });
    const res = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.label).toBe('Same');
  });

  it('answers 400 for a patch that names chains or anything else, and 404 for an unknown wallet', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db);
    for (const body of [{ chains: ['solana'] }, { address: ETH_ADDRESS }, { label: '' }, { archived: 'yes' }]) {
      const res = await ctx.agent.patch(`/api/crypto/wallets/${id}`).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation');
    }
    expect((await ctx.agent.patch(`/api/crypto/wallets/${MISSING_ID}`).send({ label: 'x' })).status).toBe(404);
  });
});

describe('POST /api/crypto/wallets/:id/refresh', () => {
  it('queues every chain that is not syncing, asks for a sync and answers 202', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const id = await seedWallet(db);
    await db
      .update(walletChains)
      .set({ status: 'error', error: 'Helius refused the request' })
      .where(eq(walletChains.walletId, id));
    const res = await ctx.agent.post(`/api/crypto/wallets/${id}/refresh`);
    expect(res.status).toBe(202);
    expect(res.body.chains[0]).toMatchObject({ chain: 'solana', status: 'queued' });
    expect(ctx.enqueueSync.mock.calls).toEqual([[id]]);
  });

  it('leaves a chain that is syncing alone', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const id = await seedWallet(db);
    await db.update(walletChains).set({ status: 'syncing' }).where(eq(walletChains.walletId, id));
    const res = await ctx.agent.post(`/api/crypto/wallets/${id}/refresh`);
    expect(res.status).toBe(202);
    expect(res.body.chains[0].status).toBe('syncing');
  });

  it('answers 409 wallet_archived for an archived wallet and 404 for an unknown one', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db, { archived: true });
    const archived = await ctx.agent.post(`/api/crypto/wallets/${id}/refresh`);
    expect(archived.status).toBe(409);
    expect(archived.body.error).toBe('wallet_archived');
    expect(ctx.enqueueSync).not.toHaveBeenCalled();
    expect((await ctx.agent.post(`/api/crypto/wallets/${MISSING_ID}/refresh`)).status).toBe(404);
  });
});

describe('POST /api/crypto/wallets/refresh', () => {
  it('queues every active wallet, leaves archived ones and syncing chains alone, and answers the list', async () => {
    const ctx = await setup();
    const { db } = ctx.deps;
    const first = await seedWallet(db);
    const second = await seedWallet(db, { label: 'Ledger', address: ETH_ADDRESS, family: 'evm' });
    const gone = await seedWallet(db, {
      label: 'Gone',
      address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
      archived: true,
    });
    await db.update(walletChains).set({ status: 'error', error: 'refused' }).where(eq(walletChains.walletId, first));
    await db.update(walletChains).set({ status: 'syncing' }).where(eq(walletChains.walletId, second));

    const res = await ctx.agent.post('/api/crypto/wallets/refresh');

    expect(res.status).toBe(202);
    expect(ctx.enqueueSync.mock.calls.map(([id]) => id).sort()).toEqual([first, second].sort());
    const statuses = Object.fromEntries(
      res.body.wallets.map((wallet: { id: string; chains: { status: string }[] }) => [
        wallet.id,
        wallet.chains.map((chain) => chain.status),
      ]),
    );
    expect(statuses[first]).toEqual(['queued']);
    expect(statuses[second].every((status: string) => status === 'syncing')).toBe(true);
    expect(statuses[gone]).not.toContain('queued');
    expect(typeof res.body.totalMinor).toBe('number');
  });

  it('answers 202 with nothing queued when there are no wallets', async () => {
    const ctx = await setup();
    const res = await ctx.agent.post('/api/crypto/wallets/refresh');
    expect(res.status).toBe(202);
    expect(res.body.wallets).toEqual([]);
    expect(ctx.enqueueSync).not.toHaveBeenCalled();
  });
});

describe('cryptoUsdMinor', () => {
  it('adds up the visible tokens of every active wallet', async () => {
    const { db } = await testDeps();
    await seedWallet(db, {
      tokens: [
        { token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 },
        { token: 'spam', symbol: 'SPAM', valueUsdMinor: null },
      ],
    });
    await seedWallet(db, {
      label: 'Gone',
      address: ETH_ADDRESS,
      family: 'evm',
      archived: true,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 99999 }],
    });
    expect(await cryptoUsdMinor(await testScope())).toBe(10000);
  });

  it('is 0 with no wallets', async () => {
    expect(await cryptoUsdMinor(await testScope())).toBe(0);
  });
});

describe('the old wallet paths', () => {
  it('no longer answers /api/wallets or /api/token-modes', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db);
    for (const [method, path] of [
      ['get', '/api/wallets'],
      ['post', '/api/wallets'],
      ['get', `/api/wallets/${id}`],
      ['patch', `/api/wallets/${id}`],
      ['post', `/api/wallets/${id}/refresh`],
      ['put', '/api/token-modes'],
    ] as const) {
      const res = await ctx.agent[method](path).send({});
      expect([method, path, res.status, res.body]).toEqual([method, path, 404, { error: 'not_found' }]);
    }
  });
});

describe('DELETE /api/crypto/wallets/:id', () => {
  it('deletes the wallet with its chains, tokens, transfers and account', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db, { tokens: [{ token: 'SOL', symbol: 'SOL' }] });
    await transfer(ctx, id, { txId: 'tx1', token: 'SOL', direction: 'in', usdMinor: 100 });
    expect((await ctx.agent.delete(`/api/crypto/wallets/${id}`)).status).toBe(204);
    expect(await ctx.deps.db.select().from(wallets)).toEqual([]);
    expect(await ctx.deps.db.select().from(walletChains)).toEqual([]);
    expect(await ctx.deps.db.select().from(walletTransfers)).toEqual([]);
    expect(await ctx.deps.db.select().from(accounts).where(eq(accounts.id, id))).toEqual([]);
    expect((await ctx.agent.get(`/api/crypto/wallets/${id}`)).status).toBe(404);
  });

  it('answers 404 for a missing wallet and for a bank account', async () => {
    const ctx = await setup();
    expect((await ctx.agent.delete(`/api/crypto/wallets/${MISSING_ID}`)).status).toBe(404);
    const [bank] = await ctx.deps.db
      .insert(accounts)
      .values({
        userId: ctx.scope.userId,
        name: 'Bank',
        type: 'bank',
        currency: 'AZN',
        openingBalanceMinor: 0,
        openedOn: TEST_TODAY,
      })
      .returning({ id: accounts.id });
    expect((await ctx.agent.delete(`/api/crypto/wallets/${bank!.id}`)).status).toBe(404);
  });
});
