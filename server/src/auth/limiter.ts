import type { Request } from 'express';
import type { Clock } from '../clock';

export type LoginLimiter = {
  /** True once `max` failures from this IP fall inside the window. */
  isBlocked(req: Request): boolean;
  recordFailure(req: Request): void;
  reset(req: Request): void;
};

/** Counts failed logins per `req.ip` in a sliding window, in memory. */
export function createLoginLimiter(clock: Clock, max = 5, windowMs = 15 * 60_000): LoginLimiter {
  const failures = new Map<string, number[]>();
  const key = (req: Request) => req.ip ?? '';

  function recent(ip: string): number[] {
    const since = clock.now().getTime() - windowMs;
    const kept = (failures.get(ip) ?? []).filter((at) => at > since);
    if (kept.length > 0) failures.set(ip, kept);
    else failures.delete(ip);
    return kept;
  }

  return {
    isBlocked: (req) => recent(key(req)).length >= max,
    recordFailure(req) {
      failures.set(key(req), [...recent(key(req)), clock.now().getTime()]);
    },
    reset(req) {
      failures.delete(key(req));
    },
  };
}
