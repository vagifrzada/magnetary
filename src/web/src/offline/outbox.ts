import { hydrate, type Mutation, type MutationCacheNotifyEvent, type QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError } from '../lib/api';
import { tr } from '../lib/i18n';
import { newId } from '../lib/newId';
import type { OfflineMutation, WebModule } from '../modules/types';
import { serverDown } from './connection';
import { OUTBOX_SCOPE, queueable } from './index';
import { messages } from './messages';
import { addFailed, addStalled, clearStalled, readStalled } from './store';
import { isUnreachable } from './unreachable';

/**
 * The outbox: the queued changes (mutations with `meta.offline`) and what becomes of each. A change is "queued" once it
 * waited for the server (paused while it was unreachable) or came back from the saved cache after a restart. The
 * query client's mutation cache is the queue itself; this file watches it, gives restored changes their function back
 * from the modules' registries, and reports how each ended.
 */

let registry: Record<string, OfflineMutation> = {};

/** The modules' `offline` registries, merged: a restored change finds its function and its wording here by id. */
export function setRegistry(modules: readonly WebModule[]): void {
  registry = Object.assign({}, ...modules.map((module) => module.offline ?? {}));
}

/** A queued change named in the current language, for the lists. */
export function describeChange(id: string, variables: unknown): string {
  const spec = registry[id];
  if (!spec) return tr(messages).unknownChange;
  try {
    return spec.describe(variables as never);
  } catch {
    return tr(messages).unknownChange;
  }
}

export type WaitingChange = { key: string; id: string; variables: unknown };
export type OutboxSnapshot = { waiting: readonly WaitingChange[]; syncing: boolean };

/** Ids of the mutations that are queued (see above); settled ones leave. */
const queued = new Set<number>();
/** Set when a queued change settled: the server's figures are loaded again once the queue is empty. */
let reloadAfter = false;
let snapshot: OutboxSnapshot = { waiting: [], syncing: false };
const listeners = new Set<() => void>();

function offlineId(mutation: Mutation): string | null {
  const id = mutation.meta?.offline;
  return typeof id === 'string' ? id : null;
}

/** What is waiting now, and whether it is being sent (the server answers and there is still something queued). */
function refresh(client: QueryClient): void {
  const waiting: WaitingChange[] = [];
  for (const mutation of client.getMutationCache().getAll()) {
    const id = offlineId(mutation);
    if (id === null || mutation.state.status !== 'pending' || !queued.has(mutation.mutationId)) continue;
    waiting.push({ key: String(mutation.mutationId), id, variables: mutation.state.variables });
  }
  const syncing = waiting.length > 0 && !serverDown();
  const same =
    syncing === snapshot.syncing &&
    waiting.length === snapshot.waiting.length &&
    waiting.every((change, index) => change.key === snapshot.waiting[index]!.key);
  if (same) return;
  snapshot = { waiting, syncing };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The queued changes waiting for the server, in the order they were made, and whether they are being sent. */
export function useOutbox(): OutboxSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export function waitingCount(): number {
  return snapshot.waiting.length;
}

/** The refusal in plain words. */
function reasonFor(error: unknown): string {
  const t = tr(messages);
  if (!(error instanceof ApiError)) return t.reasonOther;
  if (error.code === 'note_conflict') return t.reasonNoteConflict;
  if (error.status === 404) return t.reasonGone;
  if (error.status === 409) return t.reasonConflict;
  if (error.status === 403) return t.reasonForbidden;
  if (error.status >= 500) return t.reasonServer;
  if (error.status >= 400) return t.reasonInvalid;
  return t.reasonOther;
}

function settled(client: QueryClient, mutation: Mutation, id: string, error: unknown, failed: boolean): void {
  const wasQueued = queued.delete(mutation.mutationId);
  if (failed) {
    const variables = mutation.state.variables;
    // A 401 ends the session, not the change: it is kept and sent after the next login (the login redirect is
    // already on its way from `api()`).
    if (wasQueued && error instanceof ApiError && error.status === 401) {
      addStalled({ id, variables });
      return;
    }
    const noteConflict = error instanceof ApiError && error.code === 'note_conflict';
    if (wasQueued || noteConflict) {
      const spec = registry[id];
      let kept: string | undefined;
      try {
        kept = spec?.keep?.(variables as never);
      } catch {
        kept = undefined;
      }
      addFailed({
        key: newId(),
        at: new Date().toISOString(),
        description: describeChange(id, variables),
        reason: reasonFor(error),
        ...(kept ? { kept } : {}),
      });
    }
  }
  if (wasQueued) reloadAfter = true;
  if (reloadAfter && queued.size === 0) {
    reloadAfter = false;
    // Balances, net worth, Home and analytics are the server's figures: they are loaded again once the queue is empty.
    void client.invalidateQueries();
  }
}

function onEvent(client: QueryClient, event: MutationCacheNotifyEvent): void {
  const mutation = event.mutation;
  const id = mutation ? offlineId(mutation) : null;
  if (mutation && id !== null && event.type === 'updated') {
    const { action } = event;
    // Waiting for the server: paused while it can't be reached, or failing to reach it.
    if (
      (mutation.state.status === 'pending' && mutation.state.isPaused && serverDown()) ||
      (action.type === 'failed' && isUnreachable(action.error))
    ) {
      queued.add(mutation.mutationId);
    }
    if (action.type === 'success') settled(client, mutation, id, null, false);
    if (action.type === 'error') settled(client, mutation, id, action.error, true);
  }
  refresh(client);
}

/** Watches the client's mutations (the queue). Called once, when the client is made, only while offline mode is on. */
export function attachOutbox(client: QueryClient): void {
  client.getMutationCache().subscribe((event) => onEvent(client, event));
}

/** Forgets everything queued, after a wipe. */
export function resetOutbox(client: QueryClient): void {
  queued.clear();
  reloadAfter = false;
  refresh(client);
}

/**
 * Runs once the saved cache is back. The restored changes have no function (a function can't be saved), so each gets
 * its own from the registry by `meta.offline`, then is continued: it sends when the server answers, in the order made
 * (they share one scope), or waits for the server to come back. Changes a 401 stopped last time join the queue first.
 */
export function restoreOutbox(client: QueryClient, userId: string): void {
  const cache = client.getMutationCache();
  const stalled = readStalled(userId);
  clearStalled(userId);
  const open = cache.getAll().filter((mutation) => offlineId(mutation) !== null && mutation.state.status === 'pending');
  const missing = stalled.filter(
    (change) =>
      !open.some(
        (mutation) =>
          offlineId(mutation) === change.id && JSON.stringify(mutation.state.variables) === JSON.stringify(change.variables),
      ),
  );
  hydrate(client, {
    mutations: missing.map((change) => ({
      meta: { offline: change.id },
      scope: { id: OUTBOX_SCOPE },
      state: {
        context: undefined,
        data: undefined,
        error: null,
        failureCount: 0,
        failureReason: null,
        isPaused: true,
        status: 'pending' as const,
        variables: change.variables,
        submittedAt: Date.now(),
      },
    })),
  });
  for (const mutation of cache.getAll()) {
    const id = offlineId(mutation);
    if (id === null || mutation.state.status !== 'pending') continue;
    const spec = registry[id];
    if (!spec) {
      cache.remove(mutation);
      addFailed({
        key: newId(),
        at: new Date().toISOString(),
        description: tr(messages).unknownChange,
        reason: tr(messages).reasonOther,
      });
      continue;
    }
    mutation.setOptions({
      ...mutation.options,
      ...queueable(id),
      mutationFn: (variables: unknown) => spec.fn(variables as never),
    });
    queued.add(mutation.mutationId);
    void mutation.continue().catch(() => undefined);
  }
  refresh(client);
}
