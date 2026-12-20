import type { MeView } from '@magnetary/shared';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { Persister } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import { isDesktop, serverUrl } from '../lib/platform';
import { readStorage, writeStorage } from '../lib/storage';

/** What offline mode keeps on this device. Anything that holds a person's data carries their id. */
const ME_KEY = 'magnetary.offline.me';
const REVOKE_KEY = 'magnetary.offline.revoke';
const cacheKey = (userId: string) => `magnetary.cache.${userId}`;
const failedKey = (userId: string) => `magnetary.offline.failed.${userId}`;
const notesKey = (userId: string) => `magnetary.offline.notes.${userId}`;
const stalledKey = (userId: string) => `magnetary.offline.stalled.${userId}`;

/** The saved cache lives 30 days (the query client's `maxAge`). */
export const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * The saved cache's shape version (`buster`). A mismatch drops the whole saved cache, queued changes included, so it is
 * not the app version: bump it only when a change can't read an older saved cache or replay an older queued change.
 */
export const CACHE_BUSTER = '1';

function forget(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to forget when storage is unavailable.
  }
}

function readJson<T>(key: string, fallback: T): T {
  const raw = readStorage(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  writeStorage(key, JSON.stringify(value));
}

/** The person whose data is being kept (set by the persisting provider, cleared by a wipe). */
let activeUser: string | null = null;

// --- The saved query cache (IndexedDB) ---

/** After a wipe nothing may be written until the next provider starts, or a throttled save would bring the data back. */
let writesBlocked = false;

export function blockCacheWrites(): void {
  writesBlocked = true;
}

/** One saved cache for each person, in IndexedDB. */
export function createCachePersister(userId: string): Persister {
  writesBlocked = false;
  return createAsyncStoragePersister({
    key: cacheKey(userId),
    throttleTime: 250,
    storage: {
      getItem: (key) => get<string>(key).then((value) => value ?? null),
      setItem: async (key, value) => {
        if (!writesBlocked) await set(key, value);
      },
      removeItem: (key) => del(key),
    },
  });
}

// --- The session gate's saved `me` ---

export function saveMe(me: MeView): void {
  writeJson(ME_KEY, me);
}

/** The last `me` this device saw, for opening while the server can't be reached. */
export function readSavedMe(): MeView | null {
  const me = readJson<MeView | null>(ME_KEY, null);
  return me && typeof me === 'object' && me.user && me.settings ? me : null;
}

// --- Couldn't sync ---

/** A queued change the server refused: what it was, why, and any text worth keeping. */
export type FailedChange = { key: string; at: string; description: string; reason: string; kept?: string };

let failed: FailedChange[] = [];
const failedListeners = new Set<() => void>();

function setFailed(next: FailedChange[]): void {
  failed = next;
  if (activeUser !== null) writeJson(failedKey(activeUser), next);
  failedListeners.forEach((listener) => listener());
}

/** Starts keeping data for this person: their Couldn't sync list is read back. */
export function setActiveUser(userId: string | null): void {
  if (userId === activeUser) return;
  activeUser = userId;
  failed = userId === null ? [] : readJson<FailedChange[]>(failedKey(userId), []);
  failedListeners.forEach((listener) => listener());
}

export function addFailed(change: FailedChange): void {
  setFailed([change, ...failed.filter((item) => item.key !== change.key)]);
}

export function dismissFailed(key: string): void {
  setFailed(failed.filter((item) => item.key !== key));
}

function subscribeFailed(listener: () => void): () => void {
  failedListeners.add(listener);
  return () => failedListeners.delete(listener);
}

export function useFailed(): readonly FailedChange[] {
  return useSyncExternalStore(subscribeFailed, () => failed);
}

// --- Changes a 401 stopped ---

/** A queued change a 401 ended: kept here, so it is sent after the person logs in again. */
export type StalledChange = { id: string; variables: unknown };

export function readStalled(userId: string): StalledChange[] {
  return readJson<StalledChange[]>(stalledKey(userId), []);
}

export function addStalled(change: StalledChange): void {
  if (activeUser === null) return;
  writeJson(stalledKey(activeUser), [...readStalled(activeUser), change]);
}

export function clearStalled(userId: string): void {
  forget(stalledKey(userId));
}

// --- Note chains ---

/** Every base this device saved a note over, and the `updatedAt` its saves lead to. */
type NoteChain = { from: Array<string | null>; latest: string | null };
const NOTE_CHAIN_MAX = 50;

export function chainedNoteBase(noteKey: string, base: string | null): string | null {
  if (activeUser === null) return base;
  const chain = readJson<Record<string, NoteChain>>(notesKey(activeUser), {})[noteKey];
  return chain?.from.includes(base) ? chain.latest : base;
}

export function recordNoteSave(noteKey: string, sentBase: string | null, updatedAt: string | null): void {
  if (activeUser === null) return;
  const chains = readJson<Record<string, NoteChain>>(notesKey(activeUser), {});
  const old = chains[noteKey];
  const continues = old !== undefined && (old.from.includes(sentBase) || old.latest === sentBase);
  const from = continues ? old.from : [];
  if (!from.includes(sentBase)) from.push(sentBase);
  chains[noteKey] = { from: from.slice(-NOTE_CHAIN_MAX), latest: updatedAt };
  writeJson(notesKey(activeUser), chains);
}

// --- Log out ---

/** Sessions the server hasn't been told to end yet (the desktop app's tokens, kept while it was unreachable). */
export function addRevoke(token: string): void {
  writeJson(REVOKE_KEY, [...readJson<string[]>(REVOKE_KEY, []), token]);
}

let flushing = false;

/** Sends `POST /api/auth/logout` for each waiting token; one the server can't be asked for stays for next time. */
export async function flushRevokes(): Promise<void> {
  if (flushing) return;
  const tokens = readJson<string[]>(REVOKE_KEY, []);
  if (tokens.length === 0 || !isDesktop()) return;
  flushing = true;
  try {
    for (const token of tokens) {
      try {
        const response = await fetch(`${serverUrl()}/api/auth/logout`, {
          method: 'POST',
          credentials: 'omit',
          headers: { authorization: `Bearer ${token}`, 'x-magnetary-client': 'desktop' },
        });
        // A 401 means that session had already ended, which is all it was asked for.
        if (response.ok || response.status === 401) {
          writeJson(
            REVOKE_KEY,
            readJson<string[]>(REVOKE_KEY, []).filter((kept) => kept !== token),
          );
        }
      } catch {
        // Still unreachable: it stays in the list.
        return;
      }
    }
  } finally {
    flushing = false;
  }
}

/** Forgets everything kept for this person at once: the saved cache, the saved `me`, Couldn't sync, notes and stalled changes. */
export async function wipeOfflineData(): Promise<void> {
  const userId = activeUser;
  blockCacheWrites();
  forget(ME_KEY);
  if (userId !== null) {
    forget(failedKey(userId));
    forget(notesKey(userId));
    forget(stalledKey(userId));
    await del(cacheKey(userId)).catch(() => undefined);
  }
  setActiveUser(null);
}
