import { CURRENCIES, type Currency } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import type { Db, DbExecutor } from '../../../db/client';
import { fxRates } from '../schema';
import { cbarUrl, parseCbarXml } from './cbar';
import { createRateBook, type RateBook, type RateRow } from './ratebook';
import { fetchValyutaRate } from './valyuta';

const FOREIGN = CURRENCIES.filter((code): code is Exclude<Currency, 'AZN'> => code !== 'AZN');

async function fromValyuta(date: string, fetchImpl: typeof fetch): Promise<RateRow[]> {
  const rates = await Promise.all(FOREIGN.map((code) => fetchValyutaRate(code, date, fetchImpl)));
  return rates.map((rate, i) => ({ code: FOREIGN[i], ...rate }));
}

async function fromCbar(date: string, fetchImpl: typeof fetch): Promise<RateRow[]> {
  const response = await fetchImpl(cbarUrl(date));
  if (!response.ok) throw new Error(`CBAR answered HTTP ${response.status}`);
  const parsed = parseCbarXml(await response.text());
  return FOREIGN.map((code) => {
    const aznPerUnit = parsed.rates[code];
    if (aznPerUnit === undefined) throw new Error(`CBAR bulletin of ${parsed.date} has no ${code} rate`);
    return { date: parsed.date, code, aznPerUnit };
  });
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Stores the official AZN rates for every supported currency, each under its bulletin date.
 * valyuta.com goes first (CBAR resets connections from outside Azerbaijan); if any of its requests
 * fails, the whole set comes from CBAR's own XML. Nothing is written unless one source is complete.
 */
export async function syncRates(
  db: Db,
  date: string,
  fetchImpl: typeof fetch,
): Promise<{ date: string; source: 'valyuta' | 'cbar' }> {
  let rows: RateRow[];
  let source: 'valyuta' | 'cbar' = 'valyuta';
  try {
    rows = await fromValyuta(date, fetchImpl);
  } catch (valyutaError) {
    source = 'cbar';
    try {
      rows = await fromCbar(date, fetchImpl);
    } catch (cbarError) {
      throw new Error(
        `Could not fetch exchange rates for ${date}: valyuta.com failed (${reason(valyutaError)}) and CBAR failed (${reason(cbarError)})`,
      );
    }
  }
  await db
    .insert(fxRates)
    .values(rows)
    .onConflictDoUpdate({ target: [fxRates.date, fxRates.code], set: { aznPerUnit: sql`excluded.azn_per_unit` } });
  return { date: rows.map((row) => row.date).reduce((a, b) => (a > b ? a : b)), source };
}

export async function loadRateBook(db: DbExecutor): Promise<RateBook> {
  return createRateBook(await db.select().from(fxRates));
}
