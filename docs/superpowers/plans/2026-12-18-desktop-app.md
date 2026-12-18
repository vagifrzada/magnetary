# Magnetary for Mac (Tauri 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Mac app (Tauri 2) that ships the existing web build and talks to the Magnetary server with a bearer token.

**Architecture:** The server accepts `Authorization: Bearer` next to the cookie and answers CORS for `tauri://localhost`.
The web app gets one platform module (`src/web/src/lib/platform.ts`) that knows whether it runs in the shell, where
the server is and how to keep the token; everything else stays platform-blind. `src/desktop/` is a new workspace with
the Tauri project, which bundles a desktop build of `src/web`.

**Tech Stack:** Tauri 2 (Rust, WKWebView), `@tauri-apps/api`, `@tauri-apps/plugin-opener`, window-state and
single-instance plugins, Express 5, React 19, Vite.

**Spec:** `docs/superpowers/specs/2026-12-18-desktop-app-design.md` (sections 1, 2, 3, 5; section 4 is backlog).

## Global Constraints

- TypeScript everywhere in `src/`, single quotes, 120 columns (`.prettierrc.json`); Rust only in `src/desktop/src-tauri`.
- Bundle identifier `com.magnetary.desktop`, product name `Magnetary`, minimum macOS `12.0`, universal binary.
- Window: 1280×820 default, minimum 1024×640, `titleBarStyle: Overlay`, hidden title, starts hidden and is shown after
  the first paint.
- Default server for desktop builds: `http://localhost:7887` (`VITE_SERVER_URL`); dev goes through the Vite proxy.
- Cookie sessions keep a fixed 90 days from login; bearer sessions slide to 90 days from last use.
- CORS origins: `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`; headers `Authorization`,
  `Content-Type`, `X-Magnetary-Client`; no credentials.
- No new colors; any shell-only style goes through a `mac:` variant in `theme.css`. Copy in `messages.ts` (en + az).
- Tests only where the risk is (server auth). Existing tests must keep passing.

## Review Focus

- A browser session must behave exactly as before (cookie login answers 204 and sets the cookie; no CORS header for
  other origins) — pinned in Task 1.
- An expired or revoked bearer token answers 401 and the app goes to the login page with the stored token cleared.
- A desktop login whose server address is wrong shows the "went wrong" message, and Change lets you fix it.
- Outside links never navigate the app window away from the app (they open in the browser).
- Closing the window keeps the app in the Dock; clicking the Dock icon shows it again with the page as it was.

---

### Task 1: Server — bearer tokens, CORS, device label

**Files:**
- Modify: `src/server/src/auth/sessions.ts` (`requireAuth`, new `sessionToken(req)`), `src/server/src/auth/routes.ts`
  (login, logout), `src/server/src/auth/device.ts` (BROWSERS), `src/server/src/app.ts` (CORS before the routes)
- Create: `src/server/src/cors.ts` (`appCors(): RequestHandler`)
- Test: `src/server/test/auth.test.ts`

**Interfaces:**
- Produces: header `X-Magnetary-Client: desktop` on `POST /api/auth/login` → `200 { token: string }`, no cookie.
  `sessionToken(req): { token: string; bearer: boolean } | null` (bearer first, then cookie).

- [ ] Tests in `auth.test.ts`: native login returns `{ token }` and no `set-cookie`; `GET /api/auth/me` with
  `Authorization: Bearer <token>` answers 200; a wrong bearer answers 401; a bearer request more than an hour after the
  last use moves `expires_at` to now + 90 days while a cookie request does not; logout with the bearer ends that
  session; `OPTIONS /api/auth/me` from `tauri://localhost` answers 204 with `access-control-allow-origin:
  tauri://localhost`, and from `https://evil.example` carries no such header; `deviceParts` of a UA ending in
  `Magnetary/1` is `{ browser: 'Magnetary', system: 'macOS' }`.
- [ ] Implement; `npm test -w src/server -- test/auth.test.ts` passes; `npm run typecheck` passes.

### Task 2: Web — platform layer

**Files:**
- Create: `src/web/src/lib/platform.ts`
- Modify: `src/web/src/lib/api.ts`, `src/web/src/main.tsx`, `src/web/src/app/router.tsx` (register navigate),
  `src/web/src/app/auth/LoginPage.tsx` (+ `messages.ts`: server line and Change), `src/web/src/app/settings/SettingsPage.tsx`
  (logout clears the token), `src/web/src/app/settings/FamilyPage.tsx` (`webOrigin()`), `src/web/src/app/AppShell.tsx`
  and `src/web/src/components/SideNav.tsx` (drag regions, `mac:` spacing), `src/web/src/styles/theme.css`
  (`@custom-variant mac`), `src/web/package.json` (`dev:desktop`, `build:desktop`, deps), `.gitignore` (`dist-desktop/`)

**Interfaces:**
- Produces from `platform.ts`: `isDesktop(): boolean`, `initPlatform(): Promise<void>` (reads the token, sets
  `html[data-shell='mac']`, installs the link handler), `serverUrl(): string` (localStorage `magnetary.server`, else
  `import.meta.env.VITE_SERVER_URL`, else `''`), `setServerUrl(url: string): void`, `authToken(): string | null`,
  `saveToken(token: string | null): Promise<void>`, `webOrigin(): string`, `setNavigator(fn: (path: string) => void)`,
  `showWindow(): Promise<void>`.
- Consumes: Rust commands `token_get`, `token_set { token }`, `token_clear` (Task 3).

- [ ] `api()` on desktop: URL `serverUrl() + path`, header `Authorization: Bearer …` when a token is held, header
  `X-Magnetary-Client: desktop`, no `keepalive` when the URL is cross-origin; a 401 other than `invalid_credentials`
  also calls `saveToken(null)`. Browser behavior unchanged (`api.test.ts` passes as is).
- [ ] Links (one document click listener, desktop only): an outside `http(s)` link → `openUrl`; an inside link with
  `target=_blank` → same-window navigate, or with ⌘ held → a new `WebviewWindow` (label `w-<n>`, same title-bar options).
- [ ] `npm run typecheck`; `npm test -w src/web` passes.

### Task 3: Desktop shell

**Files:**
- Create: `src/desktop/package.json`, `src/desktop/src-tauri/{Cargo.toml,build.rs,tauri.conf.json,Info.plist}`,
  `src/desktop/src-tauri/src/{main.rs,lib.rs}`, `src/desktop/src-tauri/capabilities/default.json`,
  `src/desktop/src-tauri/icons/*` (from `docs/brand/app-icon.svg` via `tauri icon`)
- Modify: root `package.json` (workspace, `desktop:dev`, `desktop:build`), `Makefile`

- [ ] `lib.rs`: single-instance (focus the main window), window-state (without the visible flag), opener; commands
  `token_get/token_set/token_clear` on `<app_data_dir>/session` (0600); main window close → hide; Dock reopen → show;
  show the main window after 3 s if the page hasn't.
- [ ] `npm run desktop:dev` opens the app against `npm run up` (Docker on :7887), login works, every page draws.

### Task 4: Mac build and docs

- [ ] `npm run desktop:build` → universal `.dmg` in `src/desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg/`;
  install it, log in, check light and dark, English and Azerbaijani, outside links, ⌘-click in Analytics, close and
  reopen from the Dock.
- [ ] Update `CLAUDE.md` (desktop section, commands), `docs/status.md` (state, offline in backlog), memory.
