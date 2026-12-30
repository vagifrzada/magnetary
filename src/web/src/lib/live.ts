import type { QueryClient } from '@tanstack/react-query';
import { apiStream, setVersionListener, SUPERSEDED } from './api';

/** The server sends a line every 10 seconds; after this long without one it is gone (asleep, or the network is). */
const SILENT_MS = 25_000;
/** How long opening the stream may take. */
const CONNECT_MS = 4_000;
/** The wait before another try, doubled each time up to the longest. */
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 5_000;
/** A window out of sight this long stops listening: a browser allows only a few open requests at a time. */
const HIDDEN_MS = 30_000;
/** Changes made together load what is on screen once. */
const TOGETHER_MS = 100;

const listeners = new Set<() => void>();

/** Calls `listener` after another device's change has been asked for. Answers the function that stops it. */
export function onRemoteChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Keeps this device in step with the person's others while it is on screen. The server sends a number for each change
 * saved (`/api/live`); a new one that this device didn't make reloads what is shown, once its own changes are through,
 * so an older answer never undoes a tap. It also finds a server that was away within seconds, which sends what waits
 * (`api()` reports each try to offline mode). Answers the function that stops it.
 */
export function startLive(client: QueryClient): () => void {
  let stopped = false;
  let seen: number | null = null;
  let stream: AbortController | null = null;
  let heard = 0;
  let delay = RETRY_MIN_MS;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let hide: ReturnType<typeof setTimeout> | undefined;
  let reload: ReturnType<typeof setTimeout> | undefined;
  let behind = false;

  function catchUp(): void {
    clearTimeout(reload);
    if (!behind || client.isMutating() > 0) return;
    reload = setTimeout(() => {
      if (client.isMutating() > 0) return;
      behind = false;
      void client.invalidateQueries();
      listeners.forEach((listener) => listener());
    }, TOGETHER_MS);
  }

  /** `first` is what a stream opens with: any other number than the last one seen means something was missed. */
  function arrived(version: number, first: boolean): void {
    const isNew = seen !== null && (first ? version !== seen : version > seen);
    if (first || isNew || seen === null) seen = version;
    if (!isNew) return;
    behind = true;
    catchUp();
  }

  function hangUp(): void {
    clearTimeout(retry);
    stream?.abort(SUPERSEDED);
    stream = null;
  }

  async function listen(): Promise<void> {
    hangUp();
    const mine = new AbortController();
    stream = mine;
    let limit = setTimeout(() => mine.abort(), CONNECT_MS);
    try {
      const reader = (await apiStream('/api/live', mine.signal)).getReader();
      const decoder = new TextDecoder();
      let text = '';
      let first = true;
      for (;;) {
        clearTimeout(limit);
        limit = setTimeout(() => mine.abort(), SILENT_MS);
        heard = Date.now();
        delay = RETRY_MIN_MS;
        const { value, done } = await reader.read();
        if (done || stream !== mine) break;
        text += decoder.decode(value, { stream: true });
        const lines = text.split('\n');
        text = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          arrived(Number(line.slice(5)), first);
          first = false;
        }
      }
    } catch {
      // `api()` has told offline mode; the next try is below.
    } finally {
      clearTimeout(limit);
    }
    if (stopped || stream !== mine) return;
    stream = null;
    retry = setTimeout(() => void listen(), delay);
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  }

  /** Back on screen, or on a network: a stream that has gone quiet is not waited for. */
  function wake(): void {
    if (document.visibilityState !== 'visible') return;
    clearTimeout(hide);
    if (stream !== null && Date.now() - heard < SILENT_MS / 2) return;
    delay = RETRY_MIN_MS;
    void listen();
  }

  function onNetwork(): void {
    heard = 0;
    wake();
  }

  function onVisibility(): void {
    if (document.visibilityState === 'visible') return wake();
    clearTimeout(hide);
    hide = setTimeout(hangUp, HIDDEN_MS);
  }

  // This device's own change needs no reload, unless another device's came between.
  setVersionListener((version) => {
    if (seen !== null && version === seen + 1) seen = version;
  });
  const offMutations = client.getMutationCache().subscribe(() => behind && catchUp());
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', wake);
  window.addEventListener('online', onNetwork);
  wake();

  return () => {
    stopped = true;
    hangUp();
    clearTimeout(hide);
    clearTimeout(reload);
    setVersionListener(null);
    offMutations();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('focus', wake);
    window.removeEventListener('online', onNetwork);
  };
}
