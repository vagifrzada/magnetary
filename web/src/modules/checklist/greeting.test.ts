import { afterEach, describe, expect, it } from 'vitest';
import { setAppLocale } from '../../lib/i18n';
import { greeting } from './greeting';

describe('greeting', () => {
  it.each([
    [5, 'Good morning, Aysel.'],
    [11, 'Good morning, Aysel.'],
    [12, 'Good afternoon, Aysel.'],
    [17, 'Good afternoon, Aysel.'],
    [18, 'Good evening, Aysel.'],
    [3, 'Good evening, Aysel.'],
  ])('says hello at %i o’clock', (hour, hello) => {
    expect(greeting(hour, 0, 0, 'Aysel').hello).toBe(hello);
  });

  it.each([
    [0, 0, 'Nothing on today’s list yet.'],
    [0, 3, 'All done for today.'],
    [1, 3, 'One thing left today.'],
    [4, 7, 'Four things left today.'],
    [10, 12, 'Ten things left today.'],
    [11, 12, '11 things left today.'],
  ])('says %i open of %i as “%s”', (open, total, line) => {
    expect(greeting(9, open, total, 'Aysel').line).toBe(line);
  });
});

describe('greeting in Azerbaijani', () => {
  afterEach(() => setAppLocale('en'));

  it('says hello by name, with no suffix on it, and counts what is left', () => {
    setAppLocale('az');

    expect(greeting(9, 3, 7, 'Aysel')).toEqual({ hello: 'Sabahınız xeyir, Aysel.', line: 'Bu gün 3 tapşırıq qalıb.' });
    expect(greeting(14, 0, 3, 'Aysel')).toEqual({
      hello: 'Günortanız xeyir, Aysel.',
      line: 'Bu gün üçün hər şey tamamdır.',
    });
    expect(greeting(20, 1, 3, 'Aysel').hello).toBe('Axşamınız xeyir, Aysel.');
  });
});
