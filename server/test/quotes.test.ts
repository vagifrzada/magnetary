import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS } from '@magnetary/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixedClock } from '../src/clock';
import { dailyQuotes } from '../src/db/schema';
import { quotesModule, quoteTodayTile } from '../src/modules/quotes';
import { moduleDepsOf } from '../src/modules/runtime';
import { resetDb, testDeps } from './helpers';
import type { Scope } from '../src/modules/scope';

/** This tile reads shared data only, so no user's scope is needed. */
const SHARED_SCOPE = { userId: 'nobody' } as Scope;

const todayReply = readFileSync(new URL('./fixtures/zenquotes/today.json', import.meta.url), 'utf8');
const rateLimited = readFileSync(new URL('./fixtures/zenquotes/rate-limited.json', import.meta.url), 'utf8');

const fakeFetch = (body = todayReply) => vi.fn<typeof fetch>(async () => new Response(body));

async function depsOn(today: string, fetchImpl: typeof fetch = fakeFetch()) {
  return moduleDepsOf(await testDeps({ clock: fixedClock(today), fetchImpl }), [quotesModule]);
}

const job = (name: string) => quotesModule.jobs!.find((candidate) => candidate.name === name)!;

beforeEach(async () => {
  await resetDb((await testDeps()).db);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the quote jobs', () => {
  it('fetch today’s quote once at start and store it under today’s date', async () => {
    const fetchImpl = fakeFetch();
    const deps = await depsOn('2026-12-08', fetchImpl);
    await job('quote fetch').atStart!(deps);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await deps.db.select().from(dailyQuotes)).toEqual([
      expect.objectContaining({ day: '2026-12-08', text: 'What we think, we become.', author: 'Buddha' }),
    ]);
  });

  it('call ZenQuotes at start and in the retry only while today has no row', async () => {
    const fetchImpl = fakeFetch();
    const deps = await depsOn('2026-12-08', fetchImpl);
    await deps.db.insert(dailyQuotes).values({ day: '2026-12-08', text: 'Kept.', author: 'Me' });
    await job('quote fetch').atStart!(deps);
    await job('quote retry').run(deps);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await deps.db.select().from(dailyQuotes)).toHaveLength(1);
  });

  it('treat another day’s quote as no quote for today', async () => {
    const fetchImpl = fakeFetch();
    const deps = await depsOn('2026-12-08', fetchImpl);
    await deps.db.insert(dailyQuotes).values({ day: '2026-12-07', text: 'Yesterday’s.', author: 'Me' });
    await job('quote retry').run(deps);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((await deps.db.select().from(dailyQuotes)).map((row) => row.day).sort()).toEqual([
      '2026-12-07',
      '2026-12-08',
    ]);
  });

  it('keep the first quote of a day when the midnight fetch runs again', async () => {
    const deps = await depsOn('2026-12-08');
    await job('quote fetch').run(deps);
    const second = await depsOn('2026-12-08', fakeFetch(JSON.stringify([{ q: 'Another.', a: 'Someone' }])));
    await job('quote fetch').run(second);
    expect(await deps.db.select().from(dailyQuotes)).toEqual([
      expect.objectContaining({ text: 'What we think, we become.', author: 'Buddha' }),
    ]);
  });

  it('store nothing and fail when ZenQuotes answers with a rate-limit notice', async () => {
    const deps = await depsOn('2026-12-08', fakeFetch(rateLimited));
    await expect(job('quote retry').run(deps)).rejects.toThrow('a notice, not a quote');
    expect(await deps.db.select().from(dailyQuotes)).toEqual([]);
  });

  it('are scheduled at 00:05 and every 30 minutes', () => {
    expect(quotesModule.jobs!.map((spec) => [spec.name, spec.cron])).toEqual([
      ['quote fetch', '5 0 * * *'],
      ['quote retry', '*/30 * * * *'],
    ]);
  });
});

describe('the quote of the day tile', () => {
  async function tile(today: string) {
    const fetchImpl = vi.fn<typeof fetch>();
    const deps = await depsOn(today, fetchImpl);
    const data = await quoteTodayTile.load(deps, {
      today,
      currency: 'USD',
      scope: SHARED_SCOPE,
      settings: DEFAULT_SETTINGS,
      timeZone: 'Asia/Baku',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    return data;
  }

  it('answers none while no quote is stored', async () => {
    expect(await tile('2026-12-08')).toEqual({ quote: null });
  });

  it('answers today’s quote', async () => {
    const { db } = await testDeps();
    await db.insert(dailyQuotes).values([
      { day: '2026-12-07', text: 'Yesterday’s.', author: 'A' },
      { day: '2026-12-08', text: 'Today’s.', author: 'B' },
    ]);
    expect(await tile('2026-12-08')).toEqual({ quote: { text: 'Today’s.', author: 'B' } });
  });

  it('answers the most recent earlier quote while today’s is on its way', async () => {
    const { db } = await testDeps();
    await db.insert(dailyQuotes).values([
      { day: '2026-12-05', text: 'Older.', author: 'A' },
      { day: '2026-12-07', text: 'Newest before today.', author: 'B' },
    ]);
    expect(await tile('2026-12-08')).toEqual({ quote: { text: 'Newest before today.', author: 'B' } });
  });

  it('never answers a quote dated after today', async () => {
    const { db } = await testDeps();
    await db.insert(dailyQuotes).values({ day: '2026-12-09', text: 'Tomorrow’s.', author: 'A' });
    expect(await tile('2026-12-08')).toEqual({ quote: null });
  });
});
