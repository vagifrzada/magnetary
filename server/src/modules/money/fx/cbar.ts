import { CURRENCIES, type Currency } from '@magnetary/shared';

export function cbarUrl(date: string): string {
  const [year, month, day] = date.split('-');
  return `https://www.cbar.az/currencies/${day}.${month}.${year}.xml`;
}

const FOREIGN: readonly string[] = CURRENCIES.filter((code) => code !== 'AZN');

/**
 * Reads CBAR's bulletin with a regex over `<Valute Code="X">…<Nominal>…<Value>` (no XML dependency).
 * Keeps the supported foreign currencies and stores each as AZN per 1 unit (`Value / Nominal`).
 */
export function parseCbarXml(xml: string): { date: string; rates: Partial<Record<Currency, number>> } {
  const header = /<ValCurs\b[^>]*\bDate="(\d{2})\.(\d{2})\.(\d{4})"/.exec(xml);
  if (!header) throw new Error('CBAR xml has no ValCurs date');
  const date = `${header[3]}-${header[2]}-${header[1]}`;

  const rates: Partial<Record<Currency, number>> = {};
  for (const valute of xml.matchAll(/<Valute\s+Code="([A-Z]+)"\s*>([\s\S]*?)<\/Valute>/g)) {
    const code = valute[1];
    if (!FOREIGN.includes(code)) continue;
    const nominal = Number(/<Nominal>\s*(\d+)/.exec(valute[2])?.[1]);
    const value = Number(/<Value>\s*(\d+(?:\.\d+)?)\s*<\/Value>/.exec(valute[2])?.[1]);
    if (!(nominal > 0) || !(value > 0)) continue;
    rates[code as Currency] = Number((value / nominal).toFixed(8));
  }
  return { date, rates };
}
