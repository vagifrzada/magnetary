import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fxRates } from '../src/db/schema';
import { cbarUrl, parseCbarXml } from '../src/modules/money/fx/cbar';
import { createRateBook, RatesMissingError } from '../src/modules/money/fx/ratebook';
import { fetchValyutaRate } from '../src/modules/money/fx/valyuta';
import { loadRateBook, syncRates } from '../src/modules/money/fx/store';
import { HttpError } from '../src/errors';
import { resetDb, testDeps } from './helpers';

const fixture = readFileSync(new URL('./fixtures/cbar-2026-12-04.xml', import.meta.url), 'utf8');

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);
const fakeFetch = (handler: (url: string) => Promise<Response>) =>
  vi.fn<typeof fetch>(async (input) => handler(String(input)));

describe('parseCbarXml', () => {
  it('parses CBAR xml with nominals', () => {
    const p = parseCbarXml(fixture);
    expect(p.date).toBe('2026-12-04');
    expect(p.rates.USD).toBe(1.7);
    expect(p.rates.EUR).toBe(1.8383);
    expect(p.rates.RUB).toBeCloseTo(0.020481, 8);
    expect(p.rates).not.toHaveProperty('XAU');
  });

  it('keeps exactly the supported foreign currencies', () => {
    expect(parseCbarXml(fixture).rates).toEqual({
      USD: 1.7,
      EUR: 1.8383,
      GEL: 0.6563,
      GBP: 2.2031,
      RUB: 0.020481,
      TRY: 0.0333,
    });
  });

  it('reads a nominal such as "1 t.u." as 1', () => {
    const xml =
      '<ValCurs Date="04.12.2026"><Valute Code="USD"><Nominal>1 t.u.</Nominal><Value>1.7</Value></Valute></ValCurs>';
    expect(parseCbarXml(xml).rates.USD).toBe(1.7);
  });

  it('throws on xml without a ValCurs date', () => {
    expect(() => parseCbarXml('<html>Service unavailable</html>')).toThrow(/ValCurs/);
  });
});

describe('cbarUrl', () => {
  it('builds the CBAR url', () => expect(cbarUrl('2026-12-05')).toBe('https://www.cbar.az/currencies/05.12.2026.xml'));
});

describe('createRateBook', () => {
  const book = createRateBook([
    { date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 },
    { date: '2026-12-04', code: 'EUR', aznPerUnit: 1.8383 },
  ]);

  it('converts through AZN with the latest rate on or before the date', () => {
    expect(book.convert(10000, 'USD', 'AZN', '2026-12-05')).toBe(17000);
    expect(book.convert(17000, 'AZN', 'USD', '2026-12-08')).toBe(10000);
    expect(book.convert(10000, 'EUR', 'USD', '2026-12-04')).toBe(10814);
    expect(createRateBook([]).convert(500, 'AZN', 'AZN', '2026-12-08')).toBe(500);
  });

  it('converts dates before the first rate using the earliest', () => {
    expect(book.convert(10000, 'USD', 'AZN', '2026-11-01')).toBe(17000);
  });

  it('throws RatesMissingError when a currency has no rates', () => {
    expect(() => createRateBook([]).convert(100, 'USD', 'AZN', '2026-12-08')).toThrow(RatesMissingError);
  });

  it('describes a missing rate as a 503 rates_missing error', () => {
    const error = (() => {
      try {
        createRateBook([]).convert(100, 'USD', 'AZN', '2026-12-08');
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 503, code: 'rates_missing' });
  });

  it('only fails for the currency that has no rows', () => {
    expect(book.convert(100, 'USD', 'AZN', '2026-12-04')).toBe(170);
    expect(() => book.convert(100, 'GEL', 'AZN', '2026-12-04')).toThrow(RatesMissingError);
    expect(() => book.convert(100, 'AZN', 'GEL', '2026-12-04')).toThrow(RatesMissingError);
  });

  it('picks the latest rate on or before the date among several days', () => {
    const rates = createRateBook([
      { date: '2026-12-06', code: 'USD', aznPerUnit: 1.8 },
      { date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-02', code: 'USD', aznPerUnit: 1.6 },
    ]);
    expect(rates.convert(1000, 'USD', 'AZN', '2026-12-03')).toBe(1600);
    expect(rates.convert(1000, 'USD', 'AZN', '2026-12-04')).toBe(1700);
    expect(rates.convert(1000, 'USD', 'AZN', '2026-12-05')).toBe(1700);
    expect(rates.convert(1000, 'USD', 'AZN', '2026-12-31')).toBe(1800);
    expect(rates.convert(1000, 'USD', 'AZN', '2026-01-01')).toBe(1600);
  });

  it('rounds half away from zero, also for negative amounts', () => {
    const rates = createRateBook([{ date: '2026-12-04', code: 'USD', aznPerUnit: 1.5 }]);
    expect(rates.convert(5, 'USD', 'AZN', '2026-12-04')).toBe(8);
    expect(rates.convert(-5, 'USD', 'AZN', '2026-12-04')).toBe(-8);
    expect(rates.convert(-3, 'USD', 'AZN', '2026-12-04')).toBe(-5);
    expect(rates.convert(0, 'USD', 'AZN', '2026-12-04')).toBe(0);
  });

  it('returns the input unchanged for the same currency, even without rates', () => {
    expect(createRateBook([]).convert(12345, 'USD', 'USD', '2026-12-08')).toBe(12345);
    expect(book.convert(-777, 'EUR', 'EUR', '2026-12-08')).toBe(-777);
  });
});

describe('fetchValyutaRate', () => {
  it('reads the rate and its bulletin date', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ body: [{ from: 'RUB', to: 'AZN', result: 0.020481, date: '2026-12-04', source: 'cbar' }], code: 200 }),
    );
    expect(await fetchValyutaRate('RUB', '2026-12-05', fetchImpl)).toEqual({
      date: '2026-12-04',
      aznPerUnit: 0.020481,
    });
    expect(fetchImpl).toHaveBeenCalledWith('https://valyuta.com/api/calculator/RUB/AZN/2026-12-05');
  });

  it('throws on an error body returned with HTTP 200', async () => {
    const fetchImpl = vi.fn(async () => json({ error: 'Invalid date' }));
    await expect(fetchValyutaRate('USD', '2026-13-45', fetchImpl)).rejects.toThrow(/valyuta/i);
  });

  it('throws on an empty body returned with HTTP 200', async () => {
    const fetchImpl = vi.fn(async () => json({ body: [], code: 200 }));
    await expect(fetchValyutaRate('USD', '2026-12-05', fetchImpl)).rejects.toThrow(/valyuta/i);
  });

  it('throws on an HTTP 500', async () => {
    const fetchImpl = vi.fn(async () => new Response('boom', { status: 500 }));
    await expect(fetchValyutaRate('USD', '2026-12-05', fetchImpl)).rejects.toThrow(/500/);
  });

  it('throws when the network fails', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(fetchValyutaRate('USD', '2026-12-05', fetchImpl)).rejects.toThrow('fetch failed');
  });

  it('throws on a body that is not json', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>nope</html>'));
    await expect(fetchValyutaRate('USD', '2026-12-05', fetchImpl)).rejects.toThrow();
  });

  it('throws on a rate that is not a positive number', async () => {
    for (const result of [0, -1, '1.7', null]) {
      const fetchImpl = vi.fn(async () =>
        json({ body: [{ from: 'USD', to: 'AZN', result, date: '2026-12-04' }], code: 200 }),
      );
      await expect(fetchValyutaRate('USD', '2026-12-05', fetchImpl)).rejects.toThrow(/valyuta/i);
    }
  });
});

describe('syncRates', () => {
  const valyutaOk = fakeFetch(async (url) => {
    const code = url.split('/calculator/')[1].split('/')[0] as 'USD';
    const result = { USD: 1.7, EUR: 1.8383, GEL: 0.6563, TRY: 0.0333, RUB: 0.020481, GBP: 2.2031 }[code];
    return json({ body: [{ from: code, to: 'AZN', result, date: '2026-12-04', source: 'cbar' }], code: 200 });
  });

  beforeEach(async () => {
    valyutaOk.mockClear();
    await resetDb((await testDeps()).db);
  });

  it('uses valyuta.com, stores the bulletin date and is idempotent', async () => {
    const { db } = await testDeps();
    await syncRates(db, '2026-12-05', valyutaOk);
    expect(await syncRates(db, '2026-12-05', valyutaOk)).toEqual({ date: '2026-12-04', source: 'valyuta' });
    expect(valyutaOk).toHaveBeenCalledWith('https://valyuta.com/api/calculator/USD/AZN/2026-12-05');
    const rows = await db.select().from(fxRates).where(eq(fxRates.code, 'USD'));
    expect(rows).toEqual([{ date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 }]);
  });

  it('asks valyuta.com for every currency except AZN and stores one row each', async () => {
    const { db } = await testDeps();
    await syncRates(db, '2026-12-05', valyutaOk);
    expect(valyutaOk).toHaveBeenCalledTimes(6);
    expect(valyutaOk).not.toHaveBeenCalledWith(expect.stringContaining('/AZN/AZN/'));
    const rows = await db.select().from(fxRates);
    expect(rows.map((r) => r.code).sort()).toEqual(['EUR', 'GBP', 'GEL', 'RUB', 'TRY', 'USD']);
  });

  it('updates a stored rate when the same bulletin date is synced with a new value', async () => {
    const { db } = await testDeps();
    await db.insert(fxRates).values({ date: '2026-12-04', code: 'USD', aznPerUnit: 1.5 });
    await syncRates(db, '2026-12-05', valyutaOk);
    expect(await db.select().from(fxRates).where(eq(fxRates.code, 'USD'))).toEqual([
      { date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 },
    ]);
  });

  it('falls back to the CBAR xml when valyuta.com fails', async () => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) =>
      url.includes('valyuta.com') ? json({ body: [], code: 200 }) : new Response(fixture),
    );
    expect(await syncRates(db, '2026-12-05', fake)).toEqual({ date: '2026-12-04', source: 'cbar' });
    expect(fake).toHaveBeenCalledWith('https://www.cbar.az/currencies/05.12.2026.xml');
    const rows = await db.select().from(fxRates);
    expect(rows).toHaveLength(6);
    expect(rows.find((r) => r.code === 'RUB')?.aznPerUnit).toBeCloseTo(0.020481, 8);
  });

  it('falls back to CBAR for the whole set when only one currency is empty at valyuta.com', async () => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) => {
      if (url.includes('/calculator/GBP/')) return json({ body: [], code: 200 });
      if (url.includes('valyuta.com')) return valyutaOk(url);
      return new Response(fixture);
    });
    expect(await syncRates(db, '2026-12-05', fake)).toEqual({ date: '2026-12-04', source: 'cbar' });
    const rows = await db.select().from(fxRates).where(eq(fxRates.code, 'GBP'));
    expect(rows).toEqual([{ date: '2026-12-04', code: 'GBP', aznPerUnit: 2.2031 }]);
  });

  it.each([
    ['an error body', () => json({ error: 'Invalid date' })],
    ['an HTTP 500', () => new Response('boom', { status: 500 })],
  ])('falls back to CBAR on %s from valyuta.com', async (_name, bad) => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) => (url.includes('valyuta.com') ? bad() : new Response(fixture)));
    expect(await syncRates(db, '2026-12-05', fake)).toEqual({ date: '2026-12-04', source: 'cbar' });
  });

  it('falls back to CBAR when the network throws for valyuta.com', async () => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) => {
      if (url.includes('valyuta.com')) throw new TypeError('fetch failed');
      return new Response(fixture);
    });
    expect(await syncRates(db, '2026-12-05', fake)).toEqual({ date: '2026-12-04', source: 'cbar' });
  });

  it('rejects with a clear error and writes nothing when both sources fail', async () => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) => {
      if (url.includes('valyuta.com')) return json({ body: [], code: 200 });
      throw new TypeError('read ECONNRESET');
    });
    await expect(syncRates(db, '2026-12-05', fake)).rejects.toThrow(/valyuta.*CBAR|CBAR.*valyuta/is);
    expect(await db.select().from(fxRates)).toEqual([]);
  });

  it('rejects and writes nothing when CBAR answers with HTTP 404', async () => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) =>
      url.includes('valyuta.com') ? json({ error: 'x' }) : new Response('not found', { status: 404 }),
    );
    await expect(syncRates(db, '2026-12-05', fake)).rejects.toThrow(/CBAR/);
    expect(await db.select().from(fxRates)).toEqual([]);
  });

  it('rejects and writes nothing when the CBAR xml is malformed', async () => {
    const { db } = await testDeps();
    const fake = fakeFetch(async (url) =>
      url.includes('valyuta.com') ? json({ body: [] }) : new Response('<html>maintenance</html>'),
    );
    await expect(syncRates(db, '2026-12-05', fake)).rejects.toThrow(/CBAR/);
    expect(await db.select().from(fxRates)).toEqual([]);
  });

  it('rejects and writes nothing when the CBAR xml lacks a supported currency', async () => {
    const { db } = await testDeps();
    const partial = fixture.replace('<Valute Code="GBP">', '<Valute Code="GBX">');
    const fake = fakeFetch(async (url) => (url.includes('valyuta.com') ? json({ body: [] }) : new Response(partial)));
    await expect(syncRates(db, '2026-12-05', fake)).rejects.toThrow(/GBP/);
    expect(await db.select().from(fxRates)).toEqual([]);
  });
});

describe('loadRateBook', () => {
  beforeEach(async () => {
    await resetDb((await testDeps()).db);
  });

  it('builds a rate book from the stored rows', async () => {
    const { db } = await testDeps();
    await db.insert(fxRates).values([
      { date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-02', code: 'USD', aznPerUnit: 1.6 },
      { date: '2026-12-04', code: 'RUB', aznPerUnit: 0.020481 },
    ]);
    const book = await loadRateBook(db);
    expect(book.convert(10000, 'USD', 'AZN', '2026-12-03')).toBe(16000);
    expect(book.convert(10000, 'USD', 'AZN', '2026-12-08')).toBe(17000);
    expect(book.convert(100000, 'RUB', 'AZN', '2026-12-08')).toBe(2048);
  });

  it('gives a book that throws RatesMissingError when nothing is stored', async () => {
    const { db } = await testDeps();
    const book = await loadRateBook(db);
    expect(() => book.convert(100, 'USD', 'AZN', '2026-12-08')).toThrow(RatesMissingError);
  });
});
