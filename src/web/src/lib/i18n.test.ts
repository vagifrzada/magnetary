import { describe, expect, it } from 'vitest';
import { formatDay, formatDayHeading, formatMonthYear } from './format';
import { setAppLocale, tr, type Messages } from './i18n';

type Catalog = Messages<Record<string, unknown>>;

/** Every folder's copy (`messages.ts`), found the way Vite finds files. */
const catalogs = Object.entries(
  import.meta.glob<{ messages: Catalog }>(['../**/messages.ts', '../**/messages.tsx'], { eager: true }),
);

/** Copy that reads the same in both languages: codes, names and symbols. */
const SAME_IN_BOTH = new Set([
  ...['USD', 'AZN', 'EUR', 'GEL', 'TRY', 'RUB', 'GBP', 'OK', 'Magnetary'],
  // Words Azerbaijani spells the same.
  ...['Region', 'Bank', 'Limit', 'Status', 'Plan'],
]);

describe('translations', () => {
  it('finds the catalogs', () => {
    expect(catalogs.length).toBeGreaterThan(0);
  });

  it.each(catalogs)('%s has every English key in Azerbaijani, translated', (_path, { messages }) => {
    expect(Object.keys(messages.az).sort()).toEqual(Object.keys(messages.en).sort());
    const untranslated = Object.entries(messages.en).filter(
      ([key, en]) => typeof en === 'string' && en.trim() !== '' && messages.az[key] === en && !SAME_IN_BOTH.has(en),
    );
    expect(untranslated.map(([key]) => key)).toEqual([]);
  });

  it('formats dates in the language in effect', () => {
    expect(formatDay('2026-12-08')).toBe('Dec 8');
    expect(formatMonthYear('2026-12')).toBe('December 2026');
    setAppLocale('az');
    expect(formatDay('2026-12-08')).toBe('8 dek');
    expect(formatDayHeading('2026-12-08')).toBe('8 dekabr, çərşənbə axşamı');
    expect(formatMonthYear('2026-12')).toBe('Dekabr 2026');
  });

  it('reads a catalog in the language in effect', () => {
    const en = { hello: 'Hello', left: (n: number) => `${n} left` };
    const az: typeof en = { hello: 'Salam', left: (n) => `${n} qalıb` };
    setAppLocale('az');
    expect(tr({ en, az }).hello).toBe('Salam');
    expect(tr({ en, az }).left(3)).toBe('3 qalıb');
  });
});
