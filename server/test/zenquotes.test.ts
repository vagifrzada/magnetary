import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchQuoteOfTheDay } from '../src/modules/quotes/zenquotes';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/zenquotes/${name}.json`, import.meta.url), 'utf8');

const reply = (body: string, init?: ResponseInit) => new Response(body, init);
const fakeFetch = (body: string, init?: ResponseInit) => vi.fn<typeof fetch>(async () => reply(body, init));

describe('fetchQuoteOfTheDay', () => {
  it('keeps only the quote and its author, trimmed', async () => {
    const fetchImpl = fakeFetch(fixture('today'));
    expect(await fetchQuoteOfTheDay(fetchImpl)).toEqual({ text: 'What we think, we become.', author: 'Buddha' });
  });

  it('asks ZenQuotes for today’s quote through the fetch it was given, with a timeout', async () => {
    const fetchImpl = fakeFetch(fixture('today'));
    await fetchQuoteOfTheDay(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe('https://zenquotes.io/api/today');
    expect(fetchImpl.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects the rate-limit notice, whose author is zenquotes.io, in any case', async () => {
    await expect(fetchQuoteOfTheDay(fakeFetch(fixture('rate-limited')))).rejects.toThrow('a notice, not a quote');
    const shouting = JSON.stringify([{ q: 'Too many requests.', a: 'ZenQuotes.IO' }]);
    await expect(fetchQuoteOfTheDay(fakeFetch(shouting))).rejects.toThrow('a notice, not a quote');
  });

  it.each([
    ['an object instead of a list', '{"q":"Hi","a":"Me"}'],
    ['an empty list', '[]'],
    ['a quote with no author', '[{"q":"Hi"}]'],
    ['a quote that is not text', '[{"q":42,"a":"Me"}]'],
  ])('rejects a reply that is %s', async (_name, body) => {
    await expect(fetchQuoteOfTheDay(fakeFetch(body))).rejects.toThrow('unexpected reply');
  });

  it.each([
    ['an empty quote', [{ q: '   ', a: 'Me' }]],
    ['an empty author', [{ q: 'Hi', a: '' }]],
    ['a quote over 500 characters', [{ q: 'x'.repeat(501), a: 'Me' }]],
    ['an author over 500 characters', [{ q: 'Hi', a: 'x'.repeat(501) }]],
  ])('rejects %s', async (_name, body) => {
    await expect(fetchQuoteOfTheDay(fakeFetch(JSON.stringify(body)))).rejects.toThrow('unusable quote');
  });

  it('accepts a quote of exactly 500 characters', async () => {
    const text = 'x'.repeat(500);
    expect(await fetchQuoteOfTheDay(fakeFetch(JSON.stringify([{ q: text, a: 'Me' }])))).toEqual({ text, author: 'Me' });
  });

  it('rejects a status that is not OK, whatever the body says', async () => {
    const fetchImpl = fakeFetch(fixture('today'), { status: 429 });
    await expect(fetchQuoteOfTheDay(fetchImpl)).rejects.toThrow('HTTP 429');
  });

  it('rejects a body that is not JSON', async () => {
    await expect(fetchQuoteOfTheDay(fakeFetch('<html>Bad gateway</html>'))).rejects.toThrow();
  });
});
