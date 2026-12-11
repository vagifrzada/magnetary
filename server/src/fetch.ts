const DEFAULT_TIMEOUT_MS = 10_000;

/** `fetchImpl` that gives up on any request still unanswered after `ms`, so a hung upstream can't stall a job. */
export function withTimeout(fetchImpl: typeof fetch, ms: number = DEFAULT_TIMEOUT_MS): typeof fetch {
  return (input, init) => fetchImpl(input, { ...init, signal: AbortSignal.timeout(ms) });
}
