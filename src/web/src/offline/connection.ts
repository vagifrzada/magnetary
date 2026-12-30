import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api, CHECK_TIMEOUT_MS, setReachabilityListener, type ApiError } from '../lib/api';
import { flushRevokes } from './store';
import { isUnreachable } from './unreachable';

/** While the server is down it is asked how it is doing every 10 seconds, backing off to one minute. */
const PING_MIN_MS = 10_000;
const PING_MAX_MS = 60_000;
/** Back on screen after this long, the app asks whether the server is still there before anything is tapped. */
const AWAY_MS = 30_000;

let down = false;
let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let delay = PING_MIN_MS;
const listeners = new Set<() => void>();

/** True while the server can't be reached (offline mode on only; always false otherwise). */
export function serverDown(): boolean {
  return down;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useServerDown(): boolean {
  return useSyncExternalStore(subscribe, serverDown, () => false);
}

function setDown(next: boolean): void {
  if (next === down) return;
  down = next;
  // TanStack pauses queries on their cached data and queued changes while it thinks it is offline, and resumes them
  // (changes first, in order) when it is told it is online again.
  onlineManager.setOnline(!next);
  listeners.forEach((listener) => listener());
  clearTimeout(timer);
  if (next) {
    delay = PING_MIN_MS;
    timer = setTimeout(ping, delay);
  } else {
    void flushRevokes();
  }
}

async function ping(): Promise<void> {
  if (!down) return;
  // `api()` reports the answer itself, which marks the server up again.
  await api('/api/health', { timeoutMs: CHECK_TIMEOUT_MS }).catch(() => undefined);
  if (!down) return;
  delay = Math.min(delay * 2, PING_MAX_MS);
  timer = setTimeout(ping, delay);
}

/** Asks at once, as when the window gets focus or the computer says it has a network again. */
function pingNow(): void {
  if (!down) return;
  clearTimeout(timer);
  void ping();
}

function report(error: ApiError | null): void {
  const wasDown = down;
  setDown(error !== null && isUnreachable(error));
  // One slow answer is not an outage: a server that is only busy is found again at once.
  if (down && !wasDown && error?.code === 'timeout') pingNow();
}

let hiddenAt: number | null = null;

function onVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    hiddenAt = Date.now();
    return;
  }
  const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
  hiddenAt = null;
  if (down) pingNow();
  else if (away > AWAY_MS) void api('/api/health', { timeoutMs: CHECK_TIMEOUT_MS }).catch(() => undefined);
}

/** Starts watching every answer of `api()` (once). Called only while offline mode is on. */
export function startConnection(): void {
  if (started) return;
  started = true;
  // The server decides, not `navigator.onLine`, so TanStack's own online and offline events are switched off.
  onlineManager.setEventListener(() => undefined);
  setReachabilityListener(report);
  window.addEventListener('focus', pingNow);
  window.addEventListener('online', pingNow);
  document.addEventListener('visibilitychange', onVisibilityChange);
  void flushRevokes();
}
