import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { cryptoDayPrices, fxRates, tokenModes, walletTransfers } from '../src/db/schema';
import { worthDays } from '../src/modules/crypto/insights';
import { loggedInAgent, resetDb, testDeps, testModules, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

const SOL_ID = 'solana:So11111111111111111111111111111111111111112';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const BONK = 'DezXAZ8z7PquXqy3zsBC1T5Y3W3tP6Jp5ZPg5wF3X8q';
const SPAM = 'SpamSpamSpamSpamSpamSpamSpamSpamSpamSpamSpam';

/** Prices DefiLlama would give, by `${id}@${day}`; a day it lacks gives none. */
function fakePrices(byDay: Record<string, number>) {
  const historical = vi.fn(async (requests: { id: string; at: string }[]) => {
    const found = new Map<string, number>();
    for (const { id, at } of requests) {
      const price = byDay[`${id}@${at.slice(0, 10)}`];
      if (price !== undefined) found.set(`${id}@${at}`, price);
    }
    return found;
  });
  return { current: async () => new Map<string, number>(), historical };
}

async function setup(byDay: Record<string, number> = {}) {
  const prices = fakePrices(byDay);
  const deps = await testDeps();
  const app = createApp(deps, testModules({ crypto: { prices } }));
  return { deps, prices, agent: await loggedInAgent(app), scope: await testScope() };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

let seq = 0;
async function transfer(
  ctx: Ctx,
  walletId: string,
  row: {
    token: string;
    direction: 'in' | 'out';
    amountRaw: string;
    decimals: number;
    usdMinor: number | null;
    at: string;
  },
) {
  seq += 1;
  await ctx.deps.db.insert(walletTransfers).values({
    userId: ctx.scope.userId,
    walletId,
    chain: 'solana',
    txId: `tx${seq}`,
    seq: '0',
    symbol: row.token === 'native' ? 'SOL' : row.token.slice(0, 4),
    priceStatus: row.usdMinor === null ? 'missing' : 'priced',
    ...row,
    at: new Date(row.at),
  });
}

/** SOL: 3 in at $50 on Dec 2, 1 out at $80 on Dec 5, 2 held at $100. JUP: bought for $10 and sold for $15. */
async function seedHistory(ctx: Ctx) {
  const id = await seedWallet(ctx.deps.db, {
    tokens: [
      { token: 'native', symbol: 'SOL', amountRaw: '2000000000', decimals: 9, priceUsd: 100, valueUsdMinor: 20000 },
      { token: SPAM, symbol: 'SPAM', amountRaw: '5000000', decimals: 6 },
      { token: BONK, symbol: 'BONK', amountRaw: '1000000', decimals: 6, priceUsd: 2, valueUsdMinor: 200 },
    ],
  });
  await transfer(ctx, id, {
    token: 'native',
    direction: 'in',
    amountRaw: '3000000000',
    decimals: 9,
    usdMinor: 15000,
    at: '2026-12-02T08:00:00Z',
  });
  await transfer(ctx, id, {
    token: 'native',
    direction: 'out',
    amountRaw: '1000000000',
    decimals: 9,
    usdMinor: 8000,
    at: '2026-12-05T08:00:00Z',
  });
  await transfer(ctx, id, {
    token: JUP,
    direction: 'in',
    amountRaw: '10000000',
    decimals: 6,
    usdMinor: 1000,
    at: '2026-11-03T08:00:00Z',
  });
  await transfer(ctx, id, {
    token: JUP,
    direction: 'out',
    amountRaw: '10000000',
    decimals: 6,
    usdMinor: 1500,
    at: '2026-11-20T08:00:00Z',
  });
  await transfer(ctx, id, {
    token: SPAM,
    direction: 'in',
    amountRaw: '5000000',
    decimals: 6,
    usdMinor: null,
    at: '2026-12-06T08:00:00Z',
  });
  // Hidden by hand: left out everywhere.
  await transfer(ctx, id, {
    token: BONK,
    direction: 'in',
    amountRaw: '1000000',
    decimals: 6,
    usdMinor: 300,
    at: '2026-12-03T08:00:00Z',
  });
  await ctx.deps.db
    .insert(tokenModes)
    .values({ userId: ctx.scope.userId, chain: 'solana', token: BONK, mode: 'hidden' });
  return id;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await db.insert(fxRates).values({ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 });
});

describe('GET /api/crypto/wallets/:id/insights', () => {
  it('gives each token’s result, a sold-out one too, adding up to the wallet’s gain', async () => {
    const ctx = await setup();
    const id = await seedHistory(ctx);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    expect(res.status).toBe(200);
    expect(res.body.tokens).toEqual([
      {
        chain: 'solana',
        token: 'native',
        symbol: 'SOL',
        amount: '2',
        avgInUsd: 50,
        inMinor: 15000,
        outMinor: 8000,
        valueMinor: 20000,
        gainMinor: 13000,
        gainPct: 13000 / 15000,
      },
      {
        chain: 'solana',
        token: JUP,
        symbol: 'JUPy',
        amount: '0',
        avgInUsd: 1,
        inMinor: 1000,
        outMinor: 1500,
        valueMinor: 0,
        gainMinor: 500,
        gainPct: 0.5,
      },
    ]);
    const wallet = await ctx.agent.get(`/api/crypto/wallets/${id}?currency=USD`);
    expect(wallet.body.wallet.roi.roiMinor).toBe(13500);
  });

  it('adds up money in and out for each of the last twelve months, in the asked currency', async () => {
    const ctx = await setup();
    const id = await seedHistory(ctx);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=AZN`);
    expect(res.body.months).toHaveLength(12);
    expect(res.body.months[0]).toEqual({ month: '2026-01', inMinor: 0, outMinor: 0 });
    expect(res.body.months.slice(-2)).toEqual([
      { month: '2026-11', inMinor: 1700, outMinor: 2550 },
      { month: '2026-12', inMinor: 25500, outMinor: 13600 },
    ]);
  });

  it('lists the latest transfers newest first with their worth then and now, leaving out unpriced and hidden tokens', async () => {
    const ctx = await setup();
    const id = await seedHistory(ctx);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    expect(res.body.transfers).toBe(4);
    expect(res.body.activity.map((row: { at: string }) => row.at.slice(0, 10))).toEqual([
      '2026-12-05',
      '2026-12-02',
      '2026-11-20',
      '2026-11-03',
    ]);
    expect(res.body.activity[0]).toEqual({
      chain: 'solana',
      txId: expect.any(String),
      at: '2026-12-05T08:00:00.000Z',
      direction: 'out',
      symbol: 'SOL',
      amount: '1',
      thenMinor: 8000,
      nowMinor: 10000,
    });
    // JUP has no price now, so what it would be worth today is unknown.
    expect(res.body.activity[2].nowMinor).toBeNull();
  });

  it('values each day at that day’s price and keeps the prices it looked up', async () => {
    const jupDays = Array.from({ length: 17 }, (_, i) => `2026-11-${String(3 + i).padStart(2, '0')}`);
    const ctx = await setup({
      ...Object.fromEntries(jupDays.map((day) => [`solana:${JUP}@${day}`, 1.2])),
      [`${SOL_ID}@2026-12-02`]: 60,
      [`${SOL_ID}@2026-12-05`]: 90,
      [`${SOL_ID}@2026-12-03`]: 70,
      [`${SOL_ID}@2026-12-04`]: 80,
      [`${SOL_ID}@2026-12-06`]: 95,
      [`${SOL_ID}@2026-12-07`]: 98,
    });
    const id = await seedHistory(ctx);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    const worth = res.body.worth as { day: string; worthMinor: number; netInMinor: number }[];
    expect(worth[0]).toEqual({ day: '2026-11-03', worthMinor: 1200, netInMinor: 1000 });
    const byDay = Object.fromEntries(worth.map((point) => [point.day, point]));
    // 3 SOL at $60 on the day they came in; 2 at $90 once one had gone.
    expect(byDay['2026-12-02']).toEqual({ day: '2026-12-02', worthMinor: 18000, netInMinor: 14500 });
    expect(byDay['2026-12-05']).toEqual({ day: '2026-12-05', worthMinor: 18000, netInMinor: 6500 });
    // Today is what the wallet holds now.
    expect(worth.at(-1)).toEqual({ day: '2026-12-08', worthMinor: 20000, netInMinor: 6500 });
    expect(res.body.worthEstimated).toBe(false);

    const asked = ctx.prices.historical.mock.calls.length;
    await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    expect(ctx.prices.historical.mock.calls.length).toBe(asked);
    expect(await ctx.deps.db.select().from(cryptoDayPrices).where(eq(cryptoDayPrices.priceId, SOL_ID))).toHaveLength(6);
  });

  it('falls back to the price at the nearest transfer for a day with no market price, and says so', async () => {
    const ctx = await setup();
    const id = await seedHistory(ctx);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    const byDay = Object.fromEntries(
      (res.body.worth as { day: string; worthMinor: number }[]).map((point) => [point.day, point.worthMinor]),
    );
    // 3 SOL at the $50 they came in at, then 2 at the $80 one left at.
    expect(byDay['2026-12-02']).toBe(15000);
    expect(byDay['2026-12-06']).toBe(16000);
    expect(res.body.worthEstimated).toBe(true);
  });

  it('still answers when the price lookup fails, and asks again next time', async () => {
    const ctx = await setup();
    ctx.prices.historical.mockRejectedValueOnce(new Error('down'));
    const id = await seedHistory(ctx);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    expect(res.status).toBe(200);
    expect(res.body.worthEstimated).toBe(true);
    expect(await ctx.deps.db.select().from(cryptoDayPrices)).toHaveLength(0);
  });

  it('has nothing to chart for a wallet with no transfers', async () => {
    const ctx = await setup();
    const id = await seedWallet(ctx.deps.db);
    const res = await ctx.agent.get(`/api/crypto/wallets/${id}/insights?currency=USD`);
    expect(res.body).toMatchObject({ tokens: [], worth: [], activity: [], transfers: 0, worthEstimated: false });
  });

  it('answers 404 for an unknown wallet and 401 without a session', async () => {
    const ctx = await setup();
    const missing = await ctx.agent.get('/api/crypto/wallets/00000000-0000-4000-8000-000000000000/insights');
    expect(missing.status).toBe(404);
    const deps = await testDeps();
    const anonymous = await request(createApp(deps, testModules())).get(
      '/api/crypto/wallets/00000000-0000-4000-8000-000000000000/insights',
    );
    expect(anonymous.status).toBe(401);
  });
});

describe('worthDays', () => {
  it('is every day for a short history', () => {
    expect(worthDays('2026-12-05', '2026-12-08')).toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']);
    expect(worthDays('2026-12-08', '2026-12-08')).toEqual(['2026-12-08']);
  });

  it('samples a long history on a grid that stays put from one day to the next', () => {
    const days = worthDays('2024-01-15', '2026-12-08');
    expect(days.length).toBeLessThanOrEqual(92);
    expect(days[0]).toBe('2024-01-15');
    expect(days.at(-1)).toBe('2026-12-08');
    const tomorrow = worthDays('2024-01-15', '2026-12-09');
    expect(tomorrow.slice(1, -2)).toEqual(days.slice(1, -2));
  });
});
