import { readFileSync } from 'node:fs';
import type { HomeView, UserSettings, WeatherPlace } from '@magnetary/shared';
import { DEFAULT_SETTINGS } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addTemplate, MORNING, storedRows as storedDay } from './checklist-helpers';
import { seedTestBills, storedRows as storedMonth } from './expenses-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testScope, testUser } from './helpers';
import { type AppDeps, boot, createApp, runJob } from './support/app';
import { fixedClock } from './support/clock';
import {
  accounts,
  dailyQuotes,
  fxRates,
  networthSnapshots,
  transactions,
  users,
  userSettings,
  walletChains,
  type WeatherReport,
  weatherReports,
} from './support/schema';
import { seedWallet } from './wallet-fixtures';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const fixture = (path: string) => readFileSync(new URL(`./fixtures/${path}`, import.meta.url), 'utf8');

const always = (body: string, init?: ResponseInit) => vi.fn<typeof fetch>(async () => new Response(body, init));
const offline = () =>
  vi.fn<typeof fetch>(async () => {
    throw new Error('network down');
  });

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

async function homeTiles(deps: AppDeps): Promise<HomeView['tiles']> {
  const agent = await loggedInAgent(createApp(deps));
  return ((await agent.get('/api/home?currency=USD').expect(200)).body as HomeView).tiles;
}

describe('the money jobs', () => {
  const RATES: Record<string, number> = { USD: 1.7, EUR: 1.8, GEL: 0.65, GBP: 2.2, RUB: 0.02, TRY: 0.03 };
  /** Answers valyuta.com the way the real API does, one currency per request. */
  const valyuta = () =>
    vi.fn<typeof fetch>(async (input) => {
      const code = String(input).split('/')[5]!;
      const body = [{ from: code, to: 'AZN', result: RATES[code], date: TEST_TODAY, source: 'cbar' }];
      return new Response(JSON.stringify({ body, code: 200 }));
    });
  const usdRate = (date: string) => ({ date, code: 'USD', aznPerUnit: 1.7 });

  async function addAccount(deps: AppDeps, values: Partial<typeof accounts.$inferInsert> = {}) {
    const { userId } = await testScope();
    const account = { name: 'Kapital', type: 'bank', currency: 'USD', openedOn: '2026-01-01' } as const;
    const [row] = await deps.db
      .insert(accounts)
      .values({ userId, ...account, openingBalanceMinor: 12000, ...values })
      .returning();
    return row!;
  }

  it('store today’s rates at start, and call nobody again while they are there', async () => {
    const fetchImpl = valyuta();
    const deps = await testDeps({ fetchImpl });
    await runJob(deps, 'money', 'rates sync', { start: true });
    const stored = await deps.db.select().from(fxRates);
    expect(stored).toHaveLength(6);
    expect(stored.every((row) => row.date === TEST_TODAY)).toBe(true);
    fetchImpl.mockClear();
    await runJob(deps, 'money', 'rates sync', { start: true });
    await runJob(deps, 'money', 'rates retry');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fall back to CBAR when valyuta.com fails', async () => {
    const xml = fixture('cbar-2026-12-04.xml').replace('04.12.2026', '08.12.2026');
    const deps = await testDeps({
      fetchImpl: async (input) =>
        String(input).includes('valyuta.com') ? new Response('nope', { status: 500 }) : new Response(xml),
    });
    await runJob(deps, 'money', 'rates sync');
    expect(await deps.db.select().from(fxRates)).toHaveLength(6);
  });

  it('retry only while no rate row exists at all, and store nothing when both sources fail', async () => {
    const deps = await testDeps({ fetchImpl: offline() });
    await expect(runJob(deps, 'money', 'rates retry')).rejects.toThrow();
    expect(await deps.db.select().from(fxRates)).toEqual([]);
    await deps.db.insert(fxRates).values(usdRate('2026-12-01'));
    await runJob(deps, 'money', 'rates retry');
    // The daily job still wants today's.
    await expect(runJob(deps, 'money', 'rates sync', { start: true })).rejects.toThrow();
  });

  it('take a snapshot of the active accounts and wallets in USD, one row a day', async () => {
    const deps = await testDeps();
    await deps.db.insert(fxRates).values(usdRate('2026-12-01'));
    const { userId } = await testScope();
    const account = await addAccount(deps);
    await addAccount(deps, { name: 'Cash AZN', currency: 'AZN', type: 'cash', openingBalanceMinor: 17000 });
    await addAccount(deps, { name: 'Old', archived: true });
    const walletId = await seedWallet(deps.db, {
      tokens: [
        { token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 },
        { token: 'spam', symbol: 'SPAM', valueUsdMinor: null },
      ],
    });
    const income = { userId, kind: 'income', date: '2026-12-02' } as const;
    await deps.db.insert(transactions).values([
      { ...income, accountId: account.id, amountMinor: 3000 },
      // Income recorded against a wallet is not bank money.
      { ...income, accountId: walletId, amountMinor: 50000 },
    ]);
    await runJob(deps, 'money', 'snapshot', { start: true });
    const expected = { userId, date: TEST_TODAY, totalUsdMinor: 35000, banksUsdMinor: 25000, cryptoUsdMinor: 10000 };
    expect(await deps.db.select().from(networthSnapshots)).toEqual([expected]);

    await deps.db.update(accounts).set({ openingBalanceMinor: 13000 }).where(eq(accounts.id, account.id));
    await runJob(deps, 'money', 'snapshot', { start: true });
    expect(await deps.db.select().from(networthSnapshots)).toEqual([
      { ...expected, totalUsdMinor: 36000, banksUsdMinor: 26000 },
    ]);
  });

  it('leave a user without a snapshot when a rate is missing, and go on with the next', async () => {
    const deps = await testDeps();
    await addAccount(deps, { currency: 'EUR' });
    const other = await testScope('b@test.local');
    await runJob(deps, 'money', 'snapshot', { start: true });
    expect((await deps.db.select().from(networthSnapshots)).map((row) => row.userId)).toEqual([other.userId]);
  });

  it('take the snapshot at each user’s own 23:55, once a day', async () => {
    const clock = fixedClock('2026-12-09');
    const deps = await testDeps({ clock });
    await addAccount(deps, { openingBalanceMinor: 4000 });
    const ny = await testScope('ny@test.local');
    await deps.db.insert(userSettings).values({ userId: ny.userId, data: { timeZone: 'America/New_York' } });
    await addAccount(deps, { userId: ny.userId, openingBalanceMinor: 900 });
    const taken = async () => (await deps.db.select().from(networthSnapshots)).map((row) => [row.date, row.totalUsdMinor]);

    await runJob(deps, 'money', 'snapshot'); // 16:00 in Baku
    expect(await taken()).toEqual([]);
    clock.advance(7 * HOUR + 55 * 60_000); // 23:55 in Baku, 14:55 in New York
    await runJob(deps, 'money', 'snapshot');
    await runJob(deps, 'money', 'snapshot');
    expect(await taken()).toEqual([['2026-12-09', 4000]]);
    clock.advance(9 * HOUR); // 23:55 in New York
    await runJob(deps, 'money', 'snapshot');
    expect(await taken()).toEqual([
      ['2026-12-09', 4000],
      ['2026-12-09', 900],
    ]);
  });
});

describe('the list jobs', () => {
  it('store the new day’s to-dos, once', async () => {
    const clock = fixedClock(TEST_TODAY);
    const deps = await testDeps({ clock });
    await addTemplate(await loggedInAgent(createApp(deps)), MORNING);
    clock.advance(DAY);
    expect(await storedDay(deps.db, '2026-12-09')).toHaveLength(0);
    await runJob(deps, 'checklist', 'ensure today');
    await runJob(deps, 'checklist', 'ensure today', { start: true });
    expect((await storedDay(deps.db, '2026-12-09')).map((row) => row.text)).toEqual(['Stretch', 'Water the plants']);
  });

  it('store the new month’s bills, once', async () => {
    const clock = fixedClock(TEST_TODAY);
    const deps = await testDeps({ clock });
    await seedTestBills(await testScope());
    clock.advance(24 * DAY);
    expect(await storedMonth(deps.db, '2027-01')).toHaveLength(0);
    await runJob(deps, 'expenses', 'ensure this month');
    await runJob(deps, 'expenses', 'ensure this month', { start: true });
    expect((await storedMonth(deps.db, '2027-01')).map((row) => row.name)).toEqual(['Claude', 'Spotify']);
  });
});

describe('the quote of the day', () => {
  const todaysQuote = fixture('zenquotes/today.json');

  it('is fetched only while today has none, and the first one stays', async () => {
    const fetchImpl = always(todaysQuote);
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(dailyQuotes).values({ day: '2026-12-07', text: 'Yesterday’s.', author: 'Me' });
    await runJob(deps, 'quotes', 'quote fetch', { start: true });
    await runJob(deps, 'quotes', 'quote retry');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const again = always(JSON.stringify([{ q: 'Another.', a: 'Someone' }]));
    await runJob({ ...deps, fetchImpl: again }, 'quotes', 'quote fetch');
    const [quote] = await deps.db.select().from(dailyQuotes).where(eq(dailyQuotes.day, TEST_TODAY));
    expect(quote).toMatchObject({ text: 'What we think, we become.', author: 'Buddha' });
  });

  it('stores nothing when ZenQuotes answers with a rate-limit notice', async () => {
    const deps = await testDeps({ fetchImpl: always(fixture('zenquotes/rate-limited.json')) });
    await expect(runJob(deps, 'quotes', 'quote retry')).rejects.toThrow('a notice, not a quote');
    expect(await deps.db.select().from(dailyQuotes)).toEqual([]);
  });

  it('shows today’s on Home, else the latest earlier one, never a later one', async () => {
    const deps = await testDeps();
    const shown = async () => (await homeTiles(deps))['quotes-today'];
    await deps.db.insert(dailyQuotes).values({ day: '2026-12-09', text: 'Tomorrow’s.', author: 'A' });
    expect(await shown()).toEqual({ ok: true, data: { quote: null } });
    await deps.db.insert(dailyQuotes).values({ day: '2026-12-05', text: 'Older.', author: 'A' });
    await deps.db.insert(dailyQuotes).values({ day: '2026-12-07', text: 'Newer.', author: 'B' });
    expect(await shown()).toEqual({ ok: true, data: { quote: { text: 'Newer.', author: 'B' } } });
  });
});

describe('the weather', () => {
  const forecast = fixture('open-meteo/baku-forecast.json');
  const BAKU = '40.4093,49.8671';
  /** What the fixture reduces to. */
  const REPORT: WeatherReport = {
    current: { temperature: 11.4, feelsLike: 8.6, code: 2, isDay: true, windKmh: 23.7, humidity: 71 },
    days: [
      { date: '2026-12-08', code: 2, high: 12.3, low: 6.2, rainChance: 10, sunrise: '07:21', sunset: '17:12' },
      { date: '2026-12-09', code: 61, high: 10.8, low: 7.4, rainChance: 65, sunrise: '07:22', sunset: '17:12' },
      { date: '2026-12-10', code: 3, high: 9.5, low: 5.9, rainChance: null, sunrise: '07:23', sunset: '17:12' },
      { date: '2026-12-11', code: 0, high: 11.1, low: 4.4, rainChance: 0, sunrise: '07:24', sunset: '17:13' },
      { date: '2026-12-12', code: 1, high: 12, low: 5.1, rainChance: 5, sunrise: '07:25', sunset: '17:13' },
      { date: '2026-12-13', code: 80, high: 9.2, low: 6.3, rainChance: 70, sunrise: '07:26', sunset: '17:13' },
      { date: '2026-12-14', code: 71, high: 2.4, low: -1.2, rainChance: 55, sunrise: '07:26', sunset: '17:13' },
    ],
  };
  const TBILISI: WeatherPlace = { name: 'Tbilisi', latitude: 41.7151, longitude: 44.8271, timeZone: 'Asia/Tbilisi' };

  it('is refreshed for the app’s place and each distinct place of an active user, past a failure', async () => {
    const clock = fixedClock(TEST_TODAY);
    const { db } = await testDeps();
    const picks: [string, WeatherPlace | null, boolean][] = [
      ['a@test.local', TBILISI, false],
      ['b@test.local', TBILISI, false],
      ['c@test.local', { name: 'Nowhere', latitude: 1, longitude: 1, timeZone: 'UTC' }, false],
      ['d@test.local', { name: 'Oslo', latitude: 59.91, longitude: 10.75, timeZone: 'Europe/Oslo' }, true],
      ['e@test.local', null, false],
    ];
    for (const [email, weather, disabled] of picks) {
      const user = await testUser(db, { email, seed: false });
      if (disabled) await db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, user.id));
      const settings: UserSettings = { ...DEFAULT_SETTINGS, weather };
      await db.insert(userSettings).values({ userId: user.id, data: settings });
    }
    const fetchImpl = vi.fn<typeof fetch>(async (input) =>
      String(input).includes('latitude=1&') ? new Response('{}', { status: 500 }) : new Response(forecast),
    );
    await runJob(await testDeps({ clock, fetchImpl }), 'weather', 'forecast refresh');
    const asked = fetchImpl.mock.calls.map(([input]) => {
      const { searchParams } = new URL(String(input));
      return `${searchParams.get('latitude')},${searchParams.get('longitude')} ${searchParams.get('timezone')}`;
    });
    expect(asked.sort()).toEqual(['1,1 UTC', `${BAKU} Asia/Baku`, '41.7151,44.8271 Asia/Tbilisi']);
    const rows = await db.select().from(weatherReports);
    expect(rows.map((row) => row.placeKey).sort()).toEqual([BAKU, '41.7151,44.8271']);
    expect(rows[0]).toMatchObject({ report: REPORT, fetchedAt: clock.now() });

    clock.advance(HOUR);
    await runJob(await testDeps({ clock, fetchImpl: always('{"current":{}}') }), 'weather', 'forecast refresh');
    expect(await db.select().from(weatherReports)).toEqual(rows);
  });

  it('shows the stored forecast on Home from today on, and says when it is over 3 hours old', async () => {
    const clock = fixedClock(TEST_TODAY);
    const deps = await testDeps({ clock });
    const tile = async () => (await homeTiles(deps))['weather-now'];
    expect(await tile()).toEqual({ ok: true, data: { weather: null } });
    const earlier = { ...REPORT.days[0]!, date: '2026-12-07', high: 20 };
    const report = { ...REPORT, days: [earlier, ...REPORT.days] };
    await deps.db.insert(weatherReports).values({ placeKey: BAKU, report, fetchedAt: clock.now() });
    clock.advance(3 * HOUR + 30_000);
    expect(await tile()).toEqual({
      ok: true,
      data: {
        weather: {
          place: 'Baku',
          temperature: 11,
          feelsLike: 9,
          kind: 'partly-cloudy',
          label: 'Partly cloudy',
          isDay: true,
          windKmh: 24,
          humidity: 71,
          high: 12,
          low: 6,
          rainChance: 10,
          sunrise: '07:21',
          sunset: '17:12',
          days: [
            { date: '2026-12-08', kind: 'partly-cloudy', label: 'Partly cloudy', high: 12, low: 6 },
            { date: '2026-12-09', kind: 'rain', label: 'Light rain', high: 11, low: 7 },
            { date: '2026-12-10', kind: 'cloudy', label: 'Overcast', high: 10, low: 6 },
            { date: '2026-12-11', kind: 'clear', label: 'Clear sky', high: 11, low: 4 },
            { date: '2026-12-12', kind: 'clear', label: 'Mostly clear', high: 12, low: 5 },
            { date: '2026-12-13', kind: 'rain', label: 'Light showers', high: 9, low: 6 },
            { date: '2026-12-14', kind: 'snow', label: 'Light snow', high: 2, low: -1 },
          ],
          stale: true,
          ageMinutes: 180,
        },
      },
    });
  });

  it('fetches a just-picked place once, in its own zone, and gives none when that fails', async () => {
    const fetchImpl = always(forecast);
    const deps = await testDeps({ fetchImpl });
    const agent = await loggedInAgent(createApp(deps));
    await agent.patch('/api/account/settings').send({ weather: TBILISI }).expect(200);
    const failing = await homeTiles({ ...deps, fetchImpl: always('{}', { status: 503 }) });
    expect(failing['weather-now']).toEqual({ ok: true, data: { weather: null } });
    for (let read = 0; read < 2; read++)
      expect((await homeTiles(deps))['weather-now']).toMatchObject({ data: { weather: { place: 'Tbilisi' } } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(new URL(String(fetchImpl.mock.calls[0]![0])).searchParams.get('timezone')).toBe('Asia/Tbilisi');
  });
});

describe('the crypto jobs', () => {
  type ChainState = { status: 'queued' | 'syncing' | 'ok' | 'error'; historyDone: boolean; error?: string };
  async function addWallet(label: string, chain: ChainState, archived = false): Promise<string> {
    const { db } = await testDeps();
    const id = await seedWallet(db, { label, address: `addr-${label}`, archived });
    await db.update(walletChains).set(chain).where(eq(walletChains.walletId, id));
    return id;
  }
  const queue = () => ({ enqueue: vi.fn<(id: string) => void>() });
  const given = (fake: ReturnType<typeof queue>) => fake.enqueue.mock.calls.map(([id]) => id).sort();

  it('queue the wallets a restart left unfinished at start, and every active one each six hours', async () => {
    const deps = await testDeps();
    const unfinished = [
      await addWallet('backfill', { status: 'ok', historyDone: false }),
      await addWallet('queued', { status: 'queued', historyDone: true }),
      await addWallet('syncing', { status: 'syncing', historyDone: true }),
    ];
    const done = await addWallet('finished', { status: 'ok', historyDone: true });
    await addWallet('archived', { status: 'syncing', historyDone: false }, true);
    const atStart = queue();
    await runJob(deps, 'crypto', 'wallet sync', { start: true, fakes: { queue: atStart } });
    expect(given(atStart)).toEqual([...unfinished].sort());
    const tick = queue();
    await runJob(deps, 'crypto', 'wallet sync', { fakes: { queue: tick } });
    expect(given(tick)).toEqual([...unfinished, done].sort());
  });

  it('settle the chains a restart left waiting, by whether the jobs run', async () => {
    const deps = await testDeps();
    const active = await addWallet('active', { status: 'syncing', historyDone: true });
    const archived = await addWallet('archived', { status: 'queued', historyDone: true }, true);
    const failed = await addWallet('failed', { status: 'error', historyDone: true, error: 'Busy.' });
    const state = async (id: string) => {
      const [row] = await deps.db.select().from(walletChains).where(eq(walletChains.walletId, id));
      return [row!.status, row!.error];
    };
    await boot(deps, true);
    expect(await state(active)).toEqual(['queued', null]);
    await boot(deps, false);
    expect(await state(active)).toEqual(['error', 'The last sync was interrupted. Refresh to try again.']);
    expect(await state(archived)).toEqual(['ok', null]);
    expect(await state(failed)).toEqual(['error', 'Busy.']);
  });
});

it('the clock tile reads the user’s own zone, else APP_TZ, else Baku', async () => {
  const zone = async (env: Record<string, string>) => (await homeTiles(await testDeps({ env })))['home-clock'];
  expect(await zone({ APP_TZ: '' })).toEqual({ ok: true, data: { timeZone: 'Asia/Baku' } });
  expect(await zone({ APP_TZ: 'Asia/Tbilisi' })).toEqual({ ok: true, data: { timeZone: 'Asia/Tbilisi' } });
  const agent = await loggedInAgent(createApp(await testDeps()));
  await agent.patch('/api/account/settings').send({ timeZone: 'America/New_York' }).expect(200);
  expect(await zone({ APP_TZ: 'Asia/Tbilisi' })).toEqual({ ok: true, data: { timeZone: 'America/New_York' } });
});
