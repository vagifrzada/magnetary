/**
 * Offline mode, on in the browser's production build and off in the Mac app (`./enabled.ts`). With it on, the app opens on the data it last saw when
 * the server can't be reached, queues the changes made meanwhile and sends them in order once the server answers. With
 * it off, nothing in this folder runs: every function below answers exactly what the app did before offline mode.
 *
 * This file is the only one modules import (`../../offline`). Everything else in `src/web/src/offline/` is wired by the
 * shell (`AppShell`, the session gate, `api()`, the query client, Log out) and stays out of module code.
 *
 * CONTRACT (2026-12-20): the exported names and signatures here are what module hooks and sheets build against. The
 * core may change the bodies, never the signatures.
 */
import { useEffect, useRef } from 'react';
import { useToast } from '../components/Toast';
import { tr } from '../lib/i18n';
import { useServerDown } from './connection';
import { offlineEnabled } from './enabled';
import { messages } from './messages';
import { chainedNoteBase, recordNoteSave } from './store';
import { isUnreachable } from './unreachable';

export { useServerDown } from './connection';
export { offlineEnabled } from './enabled';
export { isUnreachable } from './unreachable';

/** Every queued change shares this scope while offline mode is on, so the queue replays in the order it was made. */
export const OUTBOX_SCOPE = 'outbox';

type QueueableOptions = {
  scope?: { id: string };
  meta?: Record<string, unknown>;
  networkMode?: 'online' | 'always' | 'offlineFirst';
  retry?: (failureCount: number, error: Error) => boolean;
  retryDelay?: (failureCount: number) => number;
};

/**
 * Spread into the `useMutation` options of a change offline mode may queue: `...queueable('money.createTransaction')`
 * or `...queueable('checklist.tickTodo', \`day:${date}\`)`. `id` must be a key of the module's `offline` registry.
 *
 * Off: only the list's own scope (`listScope`), so changes to one list still reach the server in order, as before.
 * On: the one outbox scope (the whole queue replays in order), the id in `meta.offline` (a restart finds `fn` by it),
 * and a retry that waits while the server is unreachable instead of failing, so a change is never lost to an outage.
 */
export function queueable(id: string, listScope?: string): QueueableOptions {
  if (!offlineEnabled()) return listScope === undefined ? {} : { scope: { id: listScope } };
  return {
    scope: { id: OUTBOX_SCOPE },
    meta: { offline: id },
    networkMode: 'online',
    retry: (_failureCount, error) => isUnreachable(error),
    retryDelay: (failureCount) => Math.min(1000 * 2 ** failureCount, 30_000),
  };
}

/**
 * Calls `onQueued` once when `mutation` is waiting for the server to come back (offline mode on, the server
 * unreachable, the change paused in the queue), and shows the toast "Saved. It syncs when the server is back." unless
 * `quiet`. A sheet that closes in its `onSuccess` passes its close here too, so it closes at once while offline. Off:
 * never calls it. (A change that waits behind another while the server answers is paused too, but that is no outage.)
 */
export function useWhenQueued(
  mutation: { isPaused: boolean },
  onQueued: () => void,
  options: { quiet?: boolean } = {},
): void {
  // The switch can't change without a reload, so which branch runs never changes while the app is open.
  if (offlineEnabled()) useWhenQueuedOn(mutation, onQueued, options);
}

function useWhenQueuedOn(mutation: { isPaused: boolean }, onQueued: () => void, options: { quiet?: boolean }): void {
  const toast = useToast();
  const down = useServerDown();
  const called = useRef(false);
  const latest = useRef({ onQueued, quiet: options.quiet });
  latest.current = { onQueued, quiet: options.quiet };
  const queued = mutation.isPaused && down;
  useEffect(() => {
    if (!queued || called.current) return;
    called.current = true;
    if (!latest.current.quiet) toast(tr(messages).queuedToast);
    latest.current.onQueued();
  }, [queued, toast]);
  if (!queued) called.current = false;
}

/**
 * The `baseUpdatedAt` to send with a note save (see `NoteBody` in shared). `noteKey` names the note (`day:2026-12-20`,
 * `month:2026-12`) and `base` is the `updatedAt` the text was typed over, captured when the save was made (null: no
 * note). Call it inside `fn`, when the save is sent: a later save of the same note made on this device follows this
 * device's own earlier saves, so it never conflicts with itself. Off: undefined, so the field is left out and the
 * save always wins, as before.
 */
export function noteBase(noteKey: string, base: string | null): string | null | undefined {
  if (!offlineEnabled()) return undefined;
  return chainedNoteBase(noteKey, base);
}

/** Call after a note save succeeds, with the base it sent and the note's new `updatedAt` (null when it was emptied). */
export function noteSaved(noteKey: string, sentBase: string | null | undefined, updatedAt: string | null): void {
  if (!offlineEnabled()) return;
  recordNoteSave(noteKey, sentBase ?? null, updatedAt);
}
