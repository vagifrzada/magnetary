import type { DisplayCurrency } from '@magnetary/shared';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { onRemoteChange } from '../lib/live';
import type { WebModule } from '../modules/types';

/** What was loaded this recently is not loaded ahead again. */
const FRESH_MS = 15 * 60 * 1000;
/** Requests at a time, so the page on screen is never kept waiting. */
const LANES = 2;
/** The first screen goes first. */
const START_AFTER_MS = 3_000;

type Now = () => { currency: DisplayCurrency; today: string };

/**
 * Loads what each module wants on the phone (`WebModule.preload`), so pages that were never opened work offline too.
 * It runs at the start, when the server comes back, when another device changed something and when the app is shown again, always after the queued changes,
 * and gives up quietly: the next run asks for what is missing. Answers the function that stops it.
 */
export function startPreload(client: QueryClient, modules: readonly WebModule[], now: Now): () => void {
  let stopped = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ready = () => !stopped && onlineManager.isOnline() && document.visibilityState === 'visible';

  async function run(): Promise<void> {
    if (!ready()) return;
    if (running) return plan();
    // The queued changes go first; the outbox reloads what is on screen after them, and the timer asks again.
    if (client.isMutating() > 0) return plan();
    running = true;
    try {
      for (const module of modules) {
        if (!module.preload || !ready()) continue;
        const wanted = await module
          .preload()
          .then((preload) => preload({ client, ...now() }))
          .catch(() => []);
        const next = wanted.values();
        const lane = async () => {
          for (const query of next) {
            if (!ready()) return;
            await client.prefetchQuery({ ...query, staleTime: FRESH_MS, retry: false });
          }
        };
        await Promise.all(Array.from({ length: LANES }, lane));
      }
    } finally {
      running = false;
    }
  }

  function plan(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), START_AFTER_MS);
  }

  const offOnline = onlineManager.subscribe((online) => online && plan());
  const offRemote = onRemoteChange(plan);
  const onVisible = () => document.visibilityState === 'visible' && plan();
  document.addEventListener('visibilitychange', onVisible);
  plan();
  return () => {
    stopped = true;
    clearTimeout(timer);
    offOnline();
    offRemote();
    document.removeEventListener('visibilitychange', onVisible);
  };
}
