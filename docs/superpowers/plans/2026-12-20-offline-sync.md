# Offline sync behind a switch (2026-12-20)

Design: section 4 of `docs/superpowers/specs/2026-12-18-desktop-app-design.md`. The owner asked on 2026-12-20 to build
it now as a feature flag: isolated code that can be turned on or off. Calls made for the owner (who said "go now")
are marked **call**.

## The switch

- In code, not the UI (owner, 2026-12-20, after a first version had a Settings → Offline switch): `OFFLINE_MODE` in
  `src/web/src/offline/enabled.ts`, `false` for now, set to `true` for the production build that talks to the VPS.
- Off means off: no persister, no connection watcher, no change to `onlineManager`, no mutation cache callbacks, no
  pill, no `baseUpdatedAt` on note saves. Every helper in `src/web/src/offline/index.ts` answers what the app did
  before. Existing tests run with it off and must not change.
- Going from on back to off leaves the saved cache in IndexedDB unread; nothing cleans it up.

## Isolation

- All offline code lives in `src/web/src/offline/`. Modules import only `src/web/src/offline/index.ts` (the contract:
  `offlineEnabled`, `queueable`, `useWhenQueued`, `noteBase`, `noteSaved`, `isUnreachable`).
- The shell wires the rest at a few seams, each a no-op when off: `lib/api.ts` (reports reachability),
  `lib/queryClient.ts` (gcTime, mutation cache callbacks, default `networkMode`), `app/AppShell.tsx` (the persisting
  provider, the pill), `app/router.tsx` (the session gate's cached `me`), `app/settings/SettingsPage.tsx` (Log out
  offline and the wipe).
- A module declares what may be queued in its `WebModule.offline` registry (`defineOfflineMutation({ fn, describe,
  keep? })`, `src/web/src/modules/types.ts`), keyed `'<module>.<action>'`. The hook uses the same `fn` as its
  `mutationFn` and spreads `...queueable('<module>.<action>', listScope)`. Variables are plain JSON and carry
  everything `fn` needs (a date, an id), so a restart can replay them from the registry alone.

## Core (`src/web/src/offline/`)

- **Connection.** Driven by the server, not `navigator.onLine`: `api()` reports each answer; `isUnreachable` (network
  error, 502, 504, a 503 without our error code; never `rates_missing`) marks the server down. While down, ping
  `GET /api/health` every 10 s backing off to 60 s, and at once on window focus and the OS `online` event. Feeds
  TanStack's `onlineManager`, so queries pause on their cached data and queued mutations wait.
- **Cache on disk.** `@tanstack/react-query-persist-client` with an IndexedDB store (`idb-keyval`), one entry per user
  id, max age 30 days, busted by the app version. Default `gcTime` 30 days while on, or nothing would be kept.
  Paused mutations are saved with it. **call:** no start-up prefetch; whatever was opened in the last 30 days is
  there.
- **Opening offline.** The session gate saves the last `me` per device while on; when `/api/auth/me` is unreachable it
  opens on that copy and starts offline. `POST /api/account/locate` failing offline stays silent.
- **Outbox.** Queued changes share one scope (`outbox`) while on, so they replay in the order made. A queued change
  retries while the server is unreachable instead of failing. After a restart, the restored paused mutations get
  their `fn` from the registry by `meta.offline`, then resume. Once the queue is empty after a sync, every query
  reloads (balances, net worth, Home, analytics are server figures).
- **call: needs a connection.** While on, every mutation that is not queueable runs with `networkMode: 'always'`, so
  offline it fails at once with its existing "Couldn’t …" toast instead of waiting forever (login, profile, password,
  sessions, family, crypto, Fill from template, set balance, deleting accounts and categories, templates, bills,
  settings). No per-button disabling.
- **Replay outcomes.** Success: the hooks' own invalidations, then the full reload. A refusal (4xx except 401) of a
  queued change, or any `note_conflict`: dropped, listed under Couldn’t sync with `describe(variables)`, the reason in
  plain words, and `keep(variables)` (a note's text) with a Copy button; the cache reloads. A 404 on a delete counts as
  done (the hooks already do this). A 401 stops: the queue stays saved and resumes after logging in again.
- **UI.** A top-bar pill, only while something is happening: "Offline · 3 waiting", "Syncing…", "2 couldn’t sync".
  It opens a sheet (`OfflineSheet`) with what is waiting (each `describe`) and Couldn’t sync with Dismiss. **call:** queued creates that the screen doesn't already show optimistically appear in that list, not as
  rows in every page.
- **Sheets.** `useWhenQueued(mutation, close)`: a sheet that closes on success closes at once when its change is
  queued, with the toast "Saved. It syncs when the server is back."
- **Log out.** Works offline: wipes the saved cache, the queue, the saved `me` and the token at once. Offline, the old
  token is kept in a revoke-later list (localStorage) and sent to `POST /api/auth/logout` when the server answers.
  With changes waiting it asks first ("3 changes haven’t synced yet and will be lost").

## What queues (registries)

- **money:** create, edit and delete expenses and incomes; transfers; create and rename categories and tags (create
  sends a client id; the server takes it as every create does; a queued create shows in the pickers at once and can
  be picked).
- **checklist:** add (client id), tick, sub-item tick, edit, delete and reorder to-dos and sub-items; the day note.
- **goals:** add, edit, tick, progress, reorder.
- **expenses:** pay and unpay a month's bill row, remove a row, add a one-off; the month note.

## Notes don't overwrite silently

`NoteBody.baseUpdatedAt` (shared) is sent only while on. The day note and the month note views carry
`noteUpdatedAt`. The server answers 409 `note_conflict` `{ body, updatedAt }` when the stored note's `updatedAt`
differs from the base (null base: there must be no note). `noteBase`/`noteSaved` chain this device's own saves, so a
second queued save of the same note follows the first instead of conflicting with it.

## Lanes

1. Core and shell seams (`src/web/src/offline/**`, the shell files above, `package.json` dependencies).
2. money registry, client ids for categories and tags (shared, server, web), the sheets.
3. checklist and goals registries, client id for a day's to-do, the day note conflict (server and web).
4. expenses registry, the month note conflict (server and web), the bill sheets.

Tests: none added (owner's rule). Existing tests run with the switch off and must pass unchanged.
