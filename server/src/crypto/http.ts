import { ProviderError } from './types';

type Sleep = (ms: number) => Promise<void>;
type Limiter = <T>(fn: () => Promise<T>) => Promise<T>;

const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs calls one after another, starting each at least `minIntervalMs` after the previous one started. */
export function createLimiter(minIntervalMs: number, sleep: Sleep = realSleep, now: () => number = Date.now): Limiter {
  let tail: Promise<unknown> = Promise.resolve();
  let lastStart: number | null = null;
  return (fn) => {
    const run = tail.then(async () => {
      const wait = lastStart === null ? 0 : lastStart + minIntervalMs - now();
      if (wait > 0) await sleep(wait);
      lastStart = now();
      return fn();
    });
    tail = run.catch(() => undefined);
    return run;
  };
}

/** The URL without its query string and without the key Alchemy puts in the path (`/v2/<key>`). */
function safeUrl(url: string): string {
  return url.split(/[?#]/)[0]!.replace(/\/v2\/[^/]+/, '/v2');
}

function retryDelay(response: Response | null, attempt: number): number {
  const seconds = Number(response?.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 500 * 2 ** attempt;
}

export type FetchJsonOptions = {
  limiter: Limiter;
  sleep?: Sleep;
  maxTries?: number;
  /** Turns the body text into a value, so a caller can keep integers above 2^53 as strings. */
  parse?: (text: string) => unknown;
};

/**
 * Fetches a JSON body through `limiter`. A rejected fetch, HTTP 429 and HTTP 5xx are retried with a backoff of
 * 500 ms times 2^n, or the `Retry-After` seconds. Any other failure is a `ProviderError` at once.
 */
export async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  { limiter, sleep = realSleep, maxTries = 5, parse = JSON.parse }: FetchJsonOptions,
): Promise<unknown> {
  const where = safeUrl(url);
  let failure = `Couldn’t reach the provider at ${where}.`;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    let response: Response | null = null;
    try {
      response = await limiter(() => fetchImpl(url, init));
    } catch {
      failure = `Couldn’t reach the provider at ${where}.`;
    }
    if (response?.ok) {
      try {
        return parse(await response.text());
      } catch {
        throw new ProviderError(`The provider at ${where} sent a reply that isn’t valid JSON.`);
      }
    }
    if (response) {
      failure = `The provider at ${where} answered with HTTP ${response.status}.`;
      if (response.status !== 429 && response.status < 500) throw new ProviderError(failure);
    }
    if (attempt < maxTries - 1) await sleep(retryDelay(response, attempt));
  }
  throw new ProviderError(failure);
}
