# Magnetary desktop app (macOS, Tauri 2): design

Approved by the owner on 2026-12-18. Plan: `docs/superpowers/plans/2026-12-18-desktop-app.md`.

**Status:** sections 1, 2, 3 and 5 are built. Section 4 (offline and sync) was built on 2026-12-20, switched off in code
(`OFFLINE_MODE`) until the production build; what changed from the text below is in `docs/superpowers/plans/2026-12-20-offline-sync.md`.

## Context

The owner wants Magnetary as a real desktop app on their Mac that also runs on Windows: very fast, modern, in the
Playground look of the web app. A mobile app is planned later, so every device must see the same data: one central
server (the VPS, deploy still on hold), and every app is a client of it. A per-device local database was considered
and rejected on 2026-12-18 for that reason.

## Goals

- One Tauri 2 app for macOS (universal: Apple Silicon + Intel) from the existing `src/web` React build; Windows later,
  from the same project. Same screens, same design tokens, same light/dark themes, English and Azerbaijani.
- Opens instantly: the UI ships inside the app (no network load). (Backlog: the last-seen data painting at once from a
  local cache.)
- Backlog: works through outages: when the server can't be reached, changes are kept on the device, shown at once with a
  "waiting to sync" mark, and sent in order when the server answers again (owner's requirement: "client saves the data
  locally and pings the upstream").
- Feels native: macOS overlay title bar, remembered window size and place, single instance, system browser for
  outside links, the session token kept by the shell outside the page's storage.
- The groundwork serves the future mobile app too: bearer-token auth and offline sync are not desktop-only.

## Non-goals

- No local database or local server inside the app. No full offline-first sync engine with merging.
- No mobile build now (Tauri 2 can add iOS/Android to the same project later).
- No VPS deploy in this work; it stays its own step. Until then the app points at `http://localhost:7887`.
- No tray/menu-bar mode (owner: not important for now). Closing the window leaves the app in the Dock, as on any Mac.
- No new features beyond the web app's (no global shortcuts, widgets, notifications) in v1.
- No service worker: the browser build keeps the cache and outbox only in a tab that is already open; reloading the
  page while the server is down shows nothing, as today.
- No offline copy of everything: offline shows what that device last loaded, plus the essentials prefetched at start.

## Anti-goals (a failure even if it works)

- A desktop app that is slower to open than the browser tab, or flashes white on launch in dark mode.
- A visibly different design from the web app, or hex colors / `dark:` sprawl added for the shell.
- Lost changes: a queued change silently disappearing, or a change applied twice.
- One family member seeing another's cached data after a logout on a shared computer.
- Shipping the owner's secrets (Alchemy key, session tokens) inside the app bundle.

## Approaches (owner picked Tauri 2)

1. **Tauri 2 (picked).** Rust shell around the system webview (WKWebView on macOS, WebView2 on Windows). ~10 MB
   installer, sub-second start, low memory, bundles the web build, and the same project can target iOS/Android later.
   Costs: Rust toolchain for builds, two engines to check visually, auth must move to a bearer token.
2. Electron: identical Chromium on both OSes, big ecosystem, but ~100 MB installer, ~200 MB RAM, slower start, no
   mobile path.
3. Installable PWA: no native code and cookies keep working, but no keychain, browser-window feel, weak Safari install
   and iOS evicts offline storage. Below the "desktop app" bar.

## Decided by the owner

- Central server; every device synchronized through it (mobile later).
- Tauri 2.
- Offline: the app opens on cached data and stays usable; changes made while the server is unreachable are saved
  locally and synced when it's back.

## Design

### 1. Server: bearer tokens and CORS (`src/server/src/auth/`, `src/server/src/app.ts`)

- `requireAuth` (`auth/sessions.ts`) accepts `Authorization: Bearer <token>` first, then the session cookie. Same
  `sessions` table, same `hashToken`, same expiry and disabled-user rules.
- `POST /api/auth/login` answers `200 { token }` instead of `204` when the request says it's a native client
  (`X-Magnetary-Client: desktop` header); it still sets no cookie in that case. Browsers keep the cookie flow
  unchanged. `POST /api/auth/logout` deletes the session named by the bearer token when there is one.
- A bearer session's expiry slides: 90 days from last use (moved with the hourly `last_used_at` bump), so the app
  doesn't log people out every 90 days. Cookie sessions keep the fixed 90 days from login (`SESSION_TTL_MS`).
- CORS in Express for the app origin only: `tauri://localhost` (macOS; Windows' `http://tauri.localhost` joins later); dev
  needs none, since it runs through the Vite proxy. Allow `Authorization`, `Content-Type`, `X-Magnetary-Client`; no
  credentials (bearer tokens aren't sent automatically, so no CSRF exposure).
- `deviceLabel` (`auth/device.ts`) names the app: the shell appends `Magnetary/<version>` to its user agent, and
  Profile → devices shows "Magnetary app on macOS/Windows" in both languages.
- Join and reset links stay web pages on the server. Family invite links must use the server's public URL, not
  `window.location.origin` (`src/web/src/app/settings/FamilyPage.tsx:36,47`).

### 2. Web: a platform layer (`src/web/src/lib/platform.ts`, new)

- `isDesktop`, `serverUrl()`, `openExternal(url)`, `openInNewWindow(path)`. Everything else stays platform-blind.
- `api()` (`src/web/src/lib/api.ts`) prefixes `serverUrl()` on desktop and adds the bearer header from the shell's
  token (read once at start, kept in memory). Browser builds keep relative paths and cookies.
- Server address: desktop builds take a default `VITE_SERVER_URL` at build time; the desktop login page shows it with
  a small Change link (stored in localStorage), so dev can point at `http://localhost:7887`.
- Links: outside links (`Markdown.tsx`, crypto explorer links in `insights/Activity.tsx`) open in the system browser.
  The analytics "open in new tab" links (`expenses/spendingLinks.ts` `NEW_TAB`) open Spending in the same window on a
  click (Back returns to Analytics from the cache) and in a second app window on Cmd+click (owner, 2026-12-18).
- 401 on desktop clears the stored token and goes to `/login`, as today.

### 3. Desktop shell (`src/desktop/`, new workspace)

- `src/desktop/package.json` (`@tauri-apps/cli`, scripts `dev`, `build`) and `src/desktop/src-tauri/` (Rust).
  `frontendDist` = `../../web/dist` built with the desktop env; `devUrl` = `http://localhost:5173` (dev keeps the Vite
  proxy and cookies). Root scripts `desktop:dev`, `desktop:build`; Makefile targets to match.
- Plugins: opener (system browser), single-instance (the window-state plugin was replaced on 2026-12-18 by `src/frame.rs`, which keeps the frame
  in points: the plugin restored a size saved on a 1× screen onto a Retina one, under the minimum width, and the page
  fell into its phone layout), and a tiny Rust command set
  `token_get/token_set/token_clear` that keeps the token in a `session` file (mode 0600) in the app's data folder
  (`~/Library/Application Support/com.magnetary.desktop/`). Not the Keychain: an ad-hoc signed app gets a new
  signature on every build, so macOS would ask for the login password after each rebuild.
- Window: default 1280×820, minimum 800×600 (narrower shows the phone layout, already responsive). macOS:
  `titleBarStyle: Overlay`, hidden title; the sidebar top gets room for the traffic lights and a
  `data-tauri-drag-region` strip, the top bar is draggable. The window background matches the saved theme
  (`src/web/src/lib/theme.ts`) so there is no white flash; keep the default app menu so copy/paste/undo work.
- Minimum macOS 12 (WKWebView with Safari 16.4+ needed by Tailwind 4).
- "Use my location" (Region settings) needs the macOS location usage string; keep it working.
- Strict CSP: `connect-src` the server URL and `ipc:`; no remote scripts.

### 4. Offline and sync (BACKLOG: not in this work; web code, so the browser and later mobile get it too)

- **Cache on disk.** TanStack Query's persister writes the query cache to IndexedDB, keyed by user id, max age 30
  days, busted by app version. The session gate's `me` loader (`src/web/src/app/router.tsx`) falls back to the cached
  `me` when the server is unreachable, so the app opens offline. At start (and after each sync) the app prefetches
  what the add sheets and main pages need: accounts, wallets list, categories, tags, Home, today's day and the
  current month's bills and spending.
- **Connection state.** Driven by the server, not `navigator.onLine`: a network error or a 502/503/504 marks the
  server unreachable; while unreachable the app pings `GET /api/health` every 10 s (backing off to 60 s), and
  immediately on window focus and the OS `online` event. This feeds TanStack's `onlineManager`.
- **Outbox.** Mutations pause while unreachable, are persisted with the cache, and resume after an app restart (every
  queued mutation key registered with `setMutationDefaults`). All share one mutation `scope` so they replay in the
  order made. Every create sends a client UUID (`src/web/src/lib/newId.ts`; only 9 creates do today, the rest must),
  so a replay can't duplicate; edits send absolute values, so the last one sent wins.
- **Notes don't overwrite silently.** A day or month note save carries the `updatedAt` it was based on; when the note
  changed since, the server answers 409 `note_conflict` and the queued text lands under "Couldn't sync" next to the
  current one, so nothing typed is lost. Everything else is last-write-wins. Known limit, as today: a sub-item tick
  names the sub-item by position, so a reorder on another device can make a queued tick hit a neighbor.
- **What queues.** Every change whose effect the screen can show on its own: add/edit/delete expenses, incomes and
  transfers; to-dos (add, tick, edit, delete, reorder, sub-items); goals (add, edit, tick, progress, reorder); day and
  month notes; bill pay/unpay and one-offs; categories and tags (create, rename); settings. **Needs a connection**
  (button disabled with "Needs a connection"): login, profile, password, sessions, family admin, crypto (add,
  refresh, insights), Fill from template, set balance, deleting accounts and categories (server moves rows).
- **UI.** A queued change shows at once in the cached lists (optimistic), with a small "waiting to sync" mark on its
  row; sheets close right away with the toast "Saved. It syncs when the server is back." A top-bar pill shows
  "Offline · N waiting", then "Syncing…". Server-computed figures (balances, net worth, Home tiles, analytics) refresh
  after the sync.
- **Replay outcomes.** Success → the hook's existing invalidations. A 4xx refusal (e.g. the item was deleted on another
  device) → the change is dropped, the cache reloaded, and it is listed under "Couldn't sync" (opened from the pill)
  in plain words. A 404 on a delete counts as done. A 401 stops the replay, keeps the queue and asks to log in again.
- **Logout** works offline too. It wipes the persisted cache, outbox and token at once (with the in-memory clear in
  `SettingsPage.tsx:175`), so the next person on a shared computer sees nothing. Offline, the old token waits in a
  "revoke later" keychain slot and is sent to `/api/auth/logout` when the server answers. With unsynced changes it
  asks first in `ConfirmDialog` ("N changes haven't synced yet and will be lost").

### 5. Builds (Mac only, local)

- Mac only for now (owner, 2026-12-18): no Windows installer, no Windows-specific work, no GitHub Actions.
  `npm run desktop:build` on the owner's Mac makes a universal `.dmg` (Apple Silicon + Intel) under
  `src/desktop/src-tauri/target/`. Tauri stays cross-platform, so Windows can be added later without a rewrite.
- Signing: ad-hoc (no Apple Developer ID, $99/yr). A build made and opened on the same Mac runs without warnings; a
  copy handed to another Mac needs System Settings → Open Anyway once.
- No auto-update yet: a new version is a new local build. The Tauri updater comes with the VPS, which will serve the
  update files (the repo stays private, owner 2026-12-18).

## Phases

1. Server bearer auth + CORS + device label; web platform layer; Tauri shell with native touches; local `desktop:dev`
   and `desktop:build` on the Mac against `localhost:7887`.
2. Offline: persisted cache, connection state, outbox, the UI around it, logout wipe.
3. Mac build: `desktop:build` makes the `.dmg`; how to build and install it goes in `docs/`. After approval: save this design to `docs/superpowers/specs/`, write the implementation plan to
   `docs/superpowers/plans/2026-12-18-desktop-app.md`, record the central-server decision in memory, and update
   `CLAUDE.md` and `docs/status.md` as phases land.

## Left to the builder

Plugin versions, the exact keyring wiring, how the Cmd+click window is opened, the pill's look (within the Playground
tokens), cache throttling, the per-hook optimistic code, CI caching.

## My calls (owner can override)

Queue scope as listed under "What queues"; offline also in the browser build (open tab only, no service
worker); offline shows what was loaded plus prefetched essentials; last write wins except notes (version check);
logout works offline; bearer sessions slide to 90 days from last use; server address set at build time with a Change
link on login; ad-hoc signed builds; minimum macOS 12.

## Critical files

- Server: `src/server/src/auth/sessions.ts`, `auth/routes.ts`, `auth/device.ts`, `src/server/src/app.ts`.
- Web: `src/web/src/lib/api.ts`, `lib/queryClient.ts`, `lib/newId.ts`, new `lib/platform.ts` and `lib/sync/`,
  `src/web/src/app/router.tsx`, `app/AppShell.tsx` / `components/SideNav` (drag region, pill),
  `app/settings/SettingsPage.tsx` (logout), `app/settings/FamilyPage.tsx`, every module `hooks.ts` (57 mutations in 11
  files), `components/Markdown.tsx`, `modules/expenses/spendingLinks.ts`.
- New: `src/desktop/` (package.json, `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`, capabilities), root
  `package.json` workspaces/scripts, `Makefile`, `CLAUDE.md`, `docs/status.md`.

## Verification

- `npm run typecheck`; focused tests only where the risk is: server auth (bearer accepted, cookie still works, CORS
  only for app origins, native login returns a token) and the outbox (order kept, a refused change dropped and listed,
  replay never duplicates a create).
- `npm run up`, then `npm run desktop:dev`: log in, use every page in both themes and both languages, on the Mac.
- Offline: `docker compose stop server`, add an expense and tick a to-do (they show with the mark), quit and reopen
  the app (still there), `docker compose start server`, watch them sync and figures refresh; delete an item in the
  browser that a queued edit targets and see it under "Couldn't sync".
- `npm run desktop:build` produces a universal `.dmg` that installs and opens on the Mac.
