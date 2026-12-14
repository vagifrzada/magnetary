import { z } from 'zod';

const ZENQUOTES_TODAY_URL = 'https://zenquotes.io/api/today';
const FETCH_TIMEOUT_MS = 10_000;
const QUOTE_MAX_LENGTH = 500;

/** The free tier answers a fake quote credited to this author when it is rate limited or broken. */
const ZENQUOTES_AUTHOR = 'zenquotes.io';

/** Only the quote and its author are read; the reply's other fields are ignored. */
const replySchema = z.tuple([z.object({ q: z.string(), a: z.string() })], z.unknown());

export type DailyQuote = { text: string; author: string };

/** ZenQuotes' quote of the day. Throws when the reply is unreadable, is not a real quote or is an error notice. */
export async function fetchQuoteOfTheDay(fetchImpl: typeof fetch): Promise<DailyQuote> {
  const response = await fetchImpl(ZENQUOTES_TODAY_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`zenquotes.io answered HTTP ${response.status}`);
  const parsed = replySchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('zenquotes.io returned an unexpected reply');
  const text = parsed.data[0].q.trim();
  const author = parsed.data[0].a.trim();
  if (author.toLowerCase() === ZENQUOTES_AUTHOR) throw new Error('zenquotes.io answered with a notice, not a quote');
  if (text === '' || author === '' || text.length > QUOTE_MAX_LENGTH || author.length > QUOTE_MAX_LENGTH) {
    throw new Error('zenquotes.io returned an unusable quote');
  }
  return { text, author };
}
