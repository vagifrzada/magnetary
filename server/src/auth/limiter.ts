import type { Clock } from '../clock';

export type LoginLimiter = {
  /** True once `max` failures for this key fall inside the window. */
  isBlocked(key: string): boolean;
  recordFailure(key: string): void;
  reset(key: string): void;
};

/** Counts failed logins per key (an IP or an email) in a sliding window, in memory. */
export function createLoginLimiter(clock: Clock, max = 5, windowMs = 15 * 60_000): LoginLimiter {
  const failures = new Map<string, number[]>();

  function recent(key: string): number[] {
    const since = clock.now().getTime() - windowMs;
    const kept = (failures.get(key) ?? []).filter((at) => at > since);
    if (kept.length > 0) failures.set(key, kept);
    else failures.delete(key);
    return kept;
  }

  return {
    isBlocked: (key) => recent(key).length >= max,
    recordFailure(key) {
      failures.set(key, [...recent(key), clock.now().getTime()]);
    },
    reset(key) {
      failures.delete(key);
    },
  };
}
