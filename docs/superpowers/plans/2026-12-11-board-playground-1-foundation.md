# Board Playground, Phase 1: Modules, Look, Nav and Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every area of Board becomes a module behind one contract (server and web registries, APIs under `/api/<id>`, jobs and boot hooks from the registry), the app takes the Playground look and the new nav, Home is built from module tiles in one call, and an archived wallet no longer polls forever.

**Architecture:** A server module is a folder `server/src/modules/<id>/` exporting a `ServerModule` (router, seed, onBoot, jobs, tiles); a web module is a folder `web/src/modules/<id>/` exporting a `WebModule` (nav, routes, More entries, tiles); `shared/src/modules/<id>/` holds its zod schemas, views and tile data types. `createApp`, the boot sequence, the job runner, the router, the nav and Home read the registries, so a module touches its own folder plus one registry line per side. Modules reach each other only through a `public.ts`, which the contract tests enforce. Existing features move into `money`, `checklist`, `expenses` and `crypto` with unchanged behaviour; `home` serves `GET /api/home` and the tile grid.

**Tech Stack:** As before: Express 5, Drizzle 0.45 on Postgres 17, React 19, React Router 8, TanStack Query 5, Motion, Tailwind 4, Vitest, Playwright. One dependency swap: `@fontsource-variable/onest` replaces `@fontsource-variable/geologica` (Task 1 says why).

**Spec:** `docs/superpowers/specs/2026-12-11-board-playground-design.md` (phase 1 of "Build order"; "The module contract", "Home", "Navigation", "Visual design"). `docs/superpowers/specs/2026-12-08-budget-tracker-design.md` stays the authority for everything the new design does not change. Approved mockups, for colours, radii and sizes: `.superpowers/brainstorm/89697-1797005179/content/visual-direction.html` (option A) and `dashboard.html` (Home; its "Left to spend" tile and per-template headings are not built).

**Execution:** strictly sequential on `feat/playground`, one fresh implementer per task, each starting from the previous task's commit.

## Global Constraints

- TypeScript in every package, single quotes, 120 columns (`.prettierrc.json`). No new dependency except the font.
- Commits: `git add -A && git commit -m '<message>'`, the message one plain sentence saying what changed and why. No AI-attribution trailers of any kind: no `Co-Authored-By`, no "Generated with". Never push. Never create or commit a `.env`.
- Tests never call the network: server tests use `testDeps()` (its `fetchImpl` throws) and, from Task 6, `testModules()` (an inert crypto queue); web tests use `mockApi` (an unrouted request fails); e2e uses the crypto stub on :4200.
- No migration that can run in the same batch as `0002` may use the `'wallet'` enum value. Phase 1 adds no migration at all: Task 2's schema split must generate none.
- CLAUDE.md's invariants hold: integer minor units, never floats for money; the sign follows the account; only `expense` rows count as spending; token math in BigInt; no private key or seed phrase is ever taken; creates stay idempotent; dates are strings, "today" comes from the injected `Clock` on the server and Baku time on the web; `insertTransaction` is the only way to write a transaction; anything that empties tables goes through `server/test/db-guard.ts`.
- Behaviour stays as it is except where this plan says so: API paths move with no compatibility aliases (old paths answer 404 `not_found`); Home replaces the Board, with no "Left to spend" and no "coming up" list; bills are managed on Expenses instead of Settings; Days and Spending become Checklist and Expenses → Analytics; the archived-wallet fix (Task 7).
- Copy: sentence case, the typographic apostrophe ’, no all-caps labels, one name per action through its flow, empty states that say what to do. Every amount has the `num` utility.
- Motion: numbers roll on a currency switch, checks draw when ticked, list items animate in and out, sheets slide up. Nothing animates on load (the woven knit-in is retired). All of it is off under `prefers-reduced-motion`. No grey drop shadows.
- Palette (Task 1 makes these the only tokens): page `mist #EEF0F5`, `ink #18202B`, `teal #0E3B43` (money, primary actions), `butter #FFD95C` (checklist), `blush #F6B8C4` (bills), `lilac #C9BFFF` (goals, unused until phase 4), `mint #BDEBD8` (spending, positive change), white tiles, `pomegranate #B4233C` (over limit, negatives). Marks only, never text: `track #E3E6EE`, `warn #C9861A`, chart tones `butter-deep #E5B92E`, `blush-deep #E8728A`, `lilac-deep #8B7BE8`, `mint-deep #4FB08C`, `slate #9AA3B2`. Text on the dark tiles (teal, ink) only: `gain #8FE3C4`, `loss #FFA3B1`. Secondary text is `text-ink/72` (65 % fails on blush and lilac); pomegranate text never sits on blush or lilac (3.9:1).
- Shapes and type: tiles `rounded-[26px] p-3.5`, the net worth tile `rounded-[30px] px-[18px] py-4`, Home grid two columns `gap-2.5`; pills and buttons `rounded-full`. Page title 32 px / 800 / `tracking-[-0.02em]`; greeting 30 px / 800 / `leading-[1.02]`; net worth 44 px / 800 / `tracking-[-0.03em]`; tile figure 26 px / 800; tile label 12 px / 600 at 72 % (white at 75 % on dark tiles).
- Module rules (contract tests from Tasks 2, 8, 9 and 10 enforce them): ids are kebab-case, unique and never `auth` or `health`; a module's API lives under `/api/<id>`; a module file imports another module only through that module's `public.ts`; a module `schema.ts` may import another module's `schema.ts` for foreign keys; the one recorded exception is crypto using money's `accounts` table, because a wallet is an `accounts` row of type `wallet`.
- Every task ends green: `npm run typecheck`, `npm test`, `npm run e2e` (chromium, chromium-reduced-motion, webkit), `npx tsx web/scripts/check-contrast.ts`, `npx tsx web/scripts/check-font.ts`, with nothing left listening on 4100, 4200 or 5273. Server tests need `npm run db:up`.

**Step conventions:** "Steps 2–4" means: run the task's new or changed tests and watch them fail for the stated reason; implement what the Interfaces block says; run them again and watch them pass. "Verify" is the full green line above. Files move with `git mv`; a move changes imports, not behaviour. When an endpoint moves, its server tests, its web callers, the web test routes (`mockApi` keys such as `'GET /api/accounts'`) and any e2e `page.route` or `fetch` pattern change in the same task.

## Review Focus

1. **One tile's data fails** (AZN chosen on a fresh install before any rate exists, or a provider throws) → `GET /api/home` still answers 200, that tile shows its own error with Try again, and every other tile renders. Pinned in Task 10 (`loadTiles` and HomePage tests).
2. **The Baku date changes while Home is open** (midnight passes, or the phone wakes the next morning) → Home asks again for the new day and never shows the previous day's tiles in its place; a tick on the Today tile is recorded for the tile's own date. Pinned in Task 10 (`useHome`) and Task 11 (TodayTile).
3. **Big numbers and long names on a 390 px phone** (net worth `1,234,567.89 ₼`, a 60-character wallet label or bill name) → nothing overflows: the net worth figure steps down a size and names truncate. Pinned in Task 10 (NetWorthTile), Task 12 (BillsTile) and Task 15 (e2e).
4. **Old bookmarks and typed paths** (`/days`, `/spending`, `/board`, anything unknown) → a "Page not found" screen inside the app with a link to Home, not the crash screen; the old API paths answer 404 `not_found`. Pinned in Tasks 3–6 (server) and Task 8 (router).
5. **Registry order is boot order** → expenses' default bills need money's categories seeded first; on a first install the two default bills appear, and they are never added again. Pinned in Task 5.

---

## File structure (end of phase 1)

```
server/src/modules/types.ts            ServerModule, ModuleDeps, JobSpec, TileProvider, BootContext, TileContext
server/src/modules/runtime.ts          assertModules, moduleDepsOf, mountModules, seedModules, bootModules
server/src/modules/index.ts            serverModules registry
server/src/modules/<id>/               index.ts (the module), public.ts (what others may call), schema.ts (its tables)
server/src/modules/money/              accounts/, categories/, transactions/, fx/, networth/, routes, jobs, seed, tiles
server/src/modules/checklist/          routes, service (dayFor), dayview, tiles
server/src/modules/expenses/           bills/, spending, limits, pace, seed, tiles
server/src/modules/crypto/             config, runtime, routes, service, roi, sync, providers, jobs, boot, tiles
server/src/modules/home/               routes (GET /api/home, loadTiles)
server/src/jobs/index.ts               startModuleJobs, withTimeout, Schedule
server/src/db/schema.ts, columns.ts    sessions + one re-export per module schema; inList, createdAt
shared/src/modules/<id>/               schemas.ts, types.ts, tiles.ts, index.ts
shared/src/modules/index.ts            re-exports every module, TILE_IDS
web/src/modules/types.ts, index.ts     WebModule, NavEntry, MoreEntry, TileSpec, defineTile; webModules registry
web/src/modules/context.tsx            ModulesProvider, useModules, navEntries, moreEntries, tileSpecs
web/src/modules/<id>/                  index.tsx (the module), public.ts, pages, hooks.ts, tiles/
web/src/components/                    Tile.tsx, LimitBar.tsx, PeriodSwitcher.tsx, parts.tsx (+ the existing ones)
web/src/app/                           router.tsx (createRoutes), AppShell.tsx, NotFoundPage.tsx, auth/LoginPage.tsx
```

---

### Task 1: The Playground look: font, tokens, contrast check and the shell

**Files:**
- Modify: `web/package.json`, `package-lock.json`, `web/src/main.tsx`, `web/scripts/check-font.ts`, `web/scripts/check-contrast.ts`, `web/src/styles/theme.css`, `web/src/app/AppShell.tsx`, `web/src/components/{BottomNav,BottomSheet,CheckRow,CurrencySwitch,Toast,ArchivedGroup,formControls}.tsx`, `web/src/features/board/LimitsList.tsx`, and every file under `web/src` that names an old token (rename only)
- Create: `web/src/components/LimitBar.tsx`
- Delete: `web/src/components/WovenBar.tsx`, `web/src/lib/useKnitOnce.ts`, the `woven` utility
- Test: `web/src/components/components.test.tsx`, `web/src/app/AppShell.test.tsx`, `web/src/features/board/BoardPage.test.tsx`

**Font decision (checked while planning on 2026-12-11; Step 1 confirms it):** `@fontsource-variable/bricolage-grotesque` 5.3.1 has no `ə` (U+0259) or `Ə` (U+018F) in any subset, so it fails `check-font.ts`. **Fallback rule:** use Bricolage only if the extended check below passes for it; otherwise the first of these that passes: **Onest** (`@fontsource-variable/onest`, family `'Onest Variable'`: every Azerbaijani letter, `₼`, `’`, `−`, tabular figures, weights 100–900; the friendliest of the grotesks that pass at 800), then Geologica (today's font). Schibsted Grotesk, closer in character, has no `₼`, which every AZN amount ends with, so it is out. The commit message names the font that won.

**Interfaces:**
- `theme.css` defines exactly the tokens in Global Constraints as `--color-<name>` (`mist ink teal butter blush lilac mint pomegranate track warn gain loss butter-deep blush-deep lilac-deep mint-deep slate`) and `--font-sans: 'Onest Variable', system-ui, sans-serif`. Renames: `caspian`→`teal`, `seaglass`→`mist`, `surface`→`white` (Tailwind's own), `saffron`→`butter`, `ink/65`→`ink/72` (also `fill-` and `decoration-`).
- `LimitBar({ spentMinor, limitMinor, label }: { spentMinor: number; limitMinor: number; label: string })`: WovenBar's accessible name and value text, drawn as a plain `h-2.5 rounded-full` bar on `bg-ink/14`, filled `bg-teal`, `bg-warn` or `bg-pomegranate` by `limitState`, at its width at once.
- `check-font.ts [package] [filePrefix]` (defaults `@fontsource-variable/onest onest`) needs `əğışçöüƏĞİŞÇÖÜ₼’−` across the latin and latin-ext `wght-normal` files, `tnum` in latin and a weight axis reaching 800. Failures print `font is missing glyphs: ə Ə`, `font has no tabular figures (tnum)` or `font’s heaviest weight is 700, needs 800`.
- `check-contrast.ts` reads `--color-([a-z-]+)`. Pairs, each at least 4.5:1: ink and ink at 72 % on mist, white, butter, blush, lilac and mint; teal on mist, white and mint; white and white at 75 % on teal and ink; gain and loss on teal and ink; pomegranate on white, mist, butter and mint. The source scan fails on `text-ink/NN` with NN below 72, on `text-` with a marks-only token, and on a line holding `text-pomegranate` together with `bg-blush` or `bg-lilac`.
- Shell (mockup classes `pa-top`, `pa-cur`, `nav`): top bar `bg-mist/90 backdrop-blur` with today's date on the left (14 px / 600) and the currency switch on the right (white pill, the chosen side `bg-ink text-white`). Bottom nav `bg-white rounded-t-[26px]`: each entry a 32 px `rounded-[10px]` chip (`bg-track`, the current page `bg-butter`) over an 11 px / 600 label (`text-ink/72`, current `text-ink`). More menu: a white `rounded-[20px]` card with `ring-1 ring-ink/10`. Add expense: `bg-teal text-white rounded-full ring-4 ring-mist`. Sheets: white, `rounded-t-[26px]`. `CheckRow`: a 22 px `rounded-[7px] border-2 border-ink` box, filled ink with a white check when ticked. `PRIMARY_BUTTON_CLASS` a teal pill, `SECONDARY_BUTTON_CLASS` a white pill with `ring-1 ring-ink/20`, inputs `rounded-[14px]`, `Segmented` a white pill track with the chosen option `bg-ink text-white`, toasts an ink pill.

- [ ] **Step 1: Confirm the font.** Extend `check-font.ts` as above. `npm install -w web @fontsource-variable/bricolage-grotesque @fontsource-variable/onest`; `npx tsx web/scripts/check-font.ts @fontsource-variable/bricolage-grotesque bricolage-grotesque` → `font is missing glyphs: ə Ə`; `npx tsx web/scripts/check-font.ts` → `font ok`. Uninstall Bricolage and Geologica; `main.tsx` imports `@fontsource-variable/onest`.
- [ ] **Step 2: Write failing tests.** `components.test.tsx`: every WovenBar case becomes a LimitBar case with the same values and accessible text; the colour case reads `[['ok', 10000, 'bg-teal'], ['warn', 42000, 'bg-warn'], ['over', 60000, 'bg-pomegranate']]`; `it('draws the fill at its width at once, with no knit-in')` replaces the three knit tests. `AppShell.test.tsx`: `it('shows today in Baku on the left and the currency switch on the right of the top bar')` (DOM order). `BoardPage.test.tsx`: 'draws a woven bar per limit…' becomes 'draws a limit bar per limit…'. Change the `check-contrast.ts` pairs first and run it → fails on the missing tokens.
- [ ] **Steps 3–4** (tokens, the rename, LimitBar, shell and components; both scripts print `contrast ok` and `font ok`).
- [ ] **Step 5: Verify and commit** `Give Board the Playground look: Onest instead of Bricolage Grotesque, which has no ə or Ə, the new palette with its contrast checks, plain limit bars and a restyled shell`

---

### Task 2: The server module contract, registry and runtime

**Files:**
- Create: `server/src/modules/{types,runtime,index}.ts`, `server/src/db/columns.ts`, `server/src/modules/{money,checklist,expenses,crypto}/schema.ts`
- Modify: `server/src/db/schema.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/src/config.ts`, `server/src/jobs/index.ts`, `server/test/helpers.ts`
- Test: `server/test/modules.test.ts`, `server/test/config.test.ts`

**Interfaces:**

```ts
// server/src/modules/types.ts
export type ModuleEnv = Readonly<Record<string, string | undefined>>;
export type ModuleDeps = {
  db: Db;
  clock: Clock;
  /** For outbound calls; tests pass one that throws. */
  fetchImpl: typeof fetch;
  /** The process environment. A module reads only its own keys and stays idle without them. */
  env: ModuleEnv;
  /** Every registered module, in registry order (Home reads their tiles). */
  modules: readonly ServerModule[];
};
export type BootContext = { jobsEnabled: boolean };
export type JobSpec = {
  /** Unique within its module; failures log as `[jobs] <module>/<name> failed:`. */
  name: string;
  /** A node-cron expression, run in APP_TZ. */
  cron: string;
  run(deps: ModuleDeps): Promise<void>;
  /** Runs once when the jobs start, after every schedule is registered, in registry and array order. */
  atStart?(deps: ModuleDeps): Promise<void>;
};
export type TileContext = { today: string; currency: DisplayCurrency };
export type TileProvider<T = unknown> = { id: string; load(deps: ModuleDeps, ctx: TileContext): Promise<T> };
export type ServerModule = {
  id: string;
  /** Mounted at /api/<id>, behind the session check. */
  router?(deps: ModuleDeps): Router;
  /** Idempotent defaults. Runs on every boot before onBoot, and from `npm run seed`. */
  seed?(deps: ModuleDeps): Promise<void>;
  /** Crash recovery and other start-up work. Runs on every boot, whatever BOARD_JOBS says. */
  onBoot?(deps: ModuleDeps, ctx: BootContext): Promise<void>;
  jobs?: readonly JobSpec[];
  tiles?: readonly TileProvider[];
};
export const RESERVED_MODULE_IDS: readonly string[] = ['auth', 'health'];
```
- `runtime.ts`: `assertModules(modules: readonly ServerModule[]): void` throws `Module id "<id>" is used twice.`, `Module id "<id>" is reserved.`, `Module id "<id>" must be kebab-case.` (pattern `/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/`) or `Tile id "<id>" is used twice.`. `moduleDepsOf(deps: Pick<AppDeps, 'db' | 'clock' | 'fetchImpl' | 'env'>, modules: readonly ServerModule[]): ModuleDeps`. `mountModules(app: Express, deps: ModuleDeps): void`. `seedModules(deps: ModuleDeps): Promise<void>` and `bootModules(deps: ModuleDeps, ctx: BootContext): Promise<void>` run one module at a time in registry order; a failure rejects, so a half-seeded server never starts.
- `server/src/jobs/index.ts` gains `startModuleJobs(deps: ModuleDeps, options: { timezone: string; schedule?: Schedule }): Promise<void>`: registers every module's jobs, then runs each `atStart`. Run and atStart failures are logged and never reject; only a `schedule` that throws rejects. `withTimeout` and `Schedule` stay in this file. The legacy `startJobs` keeps running until Tasks 3 and 6 empty it.
- `AppDeps = { db; clock; fetchImpl; env: ModuleEnv; passwordHash; secureCookies; enqueueSync? }`. `createApp(deps: AppDeps, modules: readonly ServerModule[] = serverModules)` calls `assertModules`, mounts the legacy routers as today, then `mountModules`, then the `/api` 404 fallback.
- `Config` gains `jobsEnabled: boolean` (false only for `BOARD_JOBS=off`). `index.ts` passes `env: process.env`, runs `seedModules` and `bootModules` after the legacy seed, and `startModuleJobs` beside `startJobs` when jobs are on.
- `serverModules: readonly ServerModule[] = []`.
- The tables move unchanged into module schema files: money gets the enums `category_kind account_type tx_kind` and `fx_rates categories accounts transactions networth_snapshots`; expenses gets `bill_cadence` and `bills`; checklist gets `day_items day_notes`; crypto gets `wallets wallet_chains wallet_tokens wallet_transfers token_meta token_modes`. `sessions` stays in `db/schema.ts`, which re-exports the four (`export * from '../modules/money/schema';`). `inList` and `createdAt` move to `db/columns.ts`.
- `testDeps()` adds `env: {}`.

- [ ] **Step 1: Write failing tests** in `modules.test.ts`, with `const dummy = (o: Partial<ServerModule> = {}): ServerModule => ({ id: 'dummy', router: () => Router().get('/ping', (_q, r) => void r.json({ pong: true })), ...o })`:
  - `it('mounts a module router under /api/<id> behind the session check')`: logged in `GET /api/dummy/ping` → 200 `{ pong: true }`; without a session → 401.
  - `it('answers 404 not_found for a path the module does not have')`.
  - `it.each` over `[dummy(), dummy()]`, `[dummy({ id: 'auth' })]`, `[dummy({ id: 'My_Module' })]` and two modules sharing tile id `'x'` → `assertModules` throws the messages above.
  - `it('seeds every module, then boots every module, in registry order')`: two modules recording calls → `['a:seed', 'b:seed', 'a:boot:false', 'b:boot:false']` for `{ jobsEnabled: false }`.
  - `it('rejects when a seed or a boot hook fails')`.
  - `it('registers every job in the time zone, then runs each atStart once in registry order')`: a recording `schedule` sees `['1 * * * *', '2 * * * *']` with `{ timezone: 'Asia/Baku' }`; atStart calls in order.
  - `it('logs a failing run or atStart as [jobs] dummy/<name> failed: and still resolves')`; `it('rejects when registering a schedule throws')`.
  - `it('keeps the real registry valid')`: `expect(() => assertModules(serverModules)).not.toThrow()`.
  - `it('mounts every real module router at its own /api/<id>')`: each router swapped for a marker answering `GET /__marker` with `{ module: id }`.
  - `it('keeps modules apart: a module file imports another module only through its public file')`: walk `server/src/modules/<a>/**/*.ts`, resolve every relative import; a target inside `server/src/modules/<b>/` (b ≠ a) must be `<b>/public`, or `<b>/schema` from `<a>/schema.ts`; no module file imports `src/db/schema`. Exceptions come from `const ALLOWED_CROSS_IMPORTS: { from: string; to: string; why: string }[] = []`. Expect no violations.
  - `config.test.ts`: `it('turns jobs off only for BOARD_JOBS=off')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: No migration.** `npm run db:generate -w server` reports no schema changes and `git status server/drizzle` is clean.
- [ ] **Step 6: Verify and commit** `Add the server module contract with a registry that mounts, seeds, boots and schedules modules, and split the schema into module files without changing the database`

---

### Task 3: The money module

**Files:**
- Move: `server/src/{accounts,categories,transactions,fx}/*` → `server/src/modules/money/{accounts,categories,transactions,fx}/`; `server/src/reports/networth.ts` → `server/src/modules/money/networth/history.ts`
- Create: `server/src/modules/money/{index,routes,jobs,seed,public}.ts`, `server/src/modules/money/networth/{compute,snapshot}.ts`, `server/src/bills/seed.ts` (legacy until Task 5), `shared/src/modules/money/{schemas,types,index}.ts`, `shared/src/modules/index.ts`
- Modify: `server/src/modules/index.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/src/jobs/index.ts`, `server/src/board/*`, `server/src/bills/service.ts`, `server/src/reports/routes.ts`, `server/src/wallets/*` and `server/src/crypto/sync.ts` (imports only), `server/scripts/{seed,e2e-reset}.ts`, `shared/src/{index,schemas,types}.ts`; web callers in `web/src/lib/queries.ts`, `web/src/features/{accounts,transactions,settings,spending}/`, `web/src/app/emptyPageRoutes.ts`, `web/src/test-utils.ts`
- Delete: `server/src/db/seed.ts` (split), the rates and snapshot parts of the legacy `startJobs`
- Test: `server/test/{accounts,categories,transactions,reports,app,mounting,seed-bundle}.test.ts` (paths, imports), `server/test/money-jobs.test.ts` (from `jobs.test.ts`), `server/test/helpers.ts`, every web test that routes these paths

**Interfaces:**
- `moneyModule: ServerModule = { id: 'money', router: moneyRouter, seed: seedCategories, jobs: MONEY_JOBS }`; `serverModules = [moneyModule]`. Tiles come in Task 10.
- Routes under `/api/money`, with the same bodies, answers and error codes as before: `GET|POST /accounts`, `PATCH /accounts/:id`, `POST /accounts/:id/set-balance`, `GET|POST /categories`, `PATCH /categories/:id`, `GET|POST /transactions`, `PATCH|DELETE /transactions/:id`, `POST /transfers`, `POST /crypto-moves`, `GET /networth?currency=&days=`. `/api/spending` stays legacy until Task 5, `/api/board` until Task 10.
- `MONEY_JOBS`, in this order: `{ name: 'rates sync', cron: '15 10 * * *', run: sync today's rates, atStart: the same, only when today has no rate row }`; `{ name: 'rates retry', cron: '*/5 * * * *', run: sync today's rates only while no rate row exists at all }` (always registered, a cheap no-op once a rate exists; it replaces the self-stopping retry); `{ name: 'snapshot', cron: '55 23 * * *', run: takeSnapshot, atStart: takeSnapshot }`. Fetches go through `withTimeout(deps.fetchImpl, 10_000)`; the log line `[jobs] rates for <today> synced from <source> (bulletin of <date>)` stays.
- `takeSnapshot(db, rates, today)` (from `server/src/jobs/index.ts` to `networth/snapshot.ts`) and `netWorth(accounts, rates, display, today, cryptoUsdMinor)` (from `server/src/board/compute.ts` to `networth/compute.ts`) move unchanged; `takeSnapshot` reads `cryptoUsdMinor` from the legacy `server/src/wallets/service` until Task 6.
- `seedCategories(deps: ModuleDeps): Promise<void>` is today's `seedDefaults` without the bills; `getUnrecordedId(db)` sits beside it in `money/seed.ts`. Legacy `seedDefaultBills(db: Db)` in `server/src/bills/seed.ts`: when `bills` is empty and an expense category named `Subscriptions` exists, insert Claude (10000) and Spotify (750), USD, monthly, due day 1, no account. That equals today's first-install rule, because a bill cannot be deleted. `index.ts`, both scripts and `seedAll()` call it after `seedModules`.
- `server/src/modules/money/public.ts` exports `type DbExecutor`, `type AccountRow`, `type RateBook`, `RatesMissingError`, `loadRateBook`, `insertTransaction`, `type NewTransaction`, `requireOpenAccount`, `requireManualAccount`, `requireCategoryOfKind`, `activeAccountViews`, `netWorth`. Task 5 adds more.
- Shared: `shared/src/modules/money/` holds `AccountCreate AccountPatch SetBalance CategoryCreate CategoryPatch TransactionCreate TransactionPatch TransferCreate CryptoMoveCreate TransactionsQuery NetworthQuery CATEGORY_KINDS ACCOUNT_TYPES MANUAL_ACCOUNT_TYPES TX_KINDS AccountView CategoryView TransactionView NetworthPoint`, names unchanged and still exported from `@board/shared` through `shared/src/modules/index.ts`. Primitives stay in `shared/src/schemas.ts` (`MoneyString PositiveMoneyString IsoDate Month LoginBody`, plus `Uuid` and `DisplayCurrencyCode`, now exported).
- `server/test/helpers.ts`: `seedAll(): Promise<void>` replaces every direct `seedDefaults(db)` call.

- [ ] **Step 1: Write failing tests.** Change the paths in the money test files and in `app.test.ts`'s guarded list; add `it('no longer answers the old money paths')` (`GET /api/accounts`, `/api/categories`, `/api/transactions`, `/api/networth?currency=USD`, logged in → 404 `{ error: 'not_found' }`). `money-jobs.test.ts` takes today's rates and snapshot cases from `jobs.test.ts`, run through `startModuleJobs(moduleDepsOf(deps, [moneyModule]), { timezone: 'Asia/Baku', schedule })`, plus `it('the retry tick syncs while there is no rate row and does nothing once one exists')`. Remove the moved routers' lines from `mounting.test.ts`.
- [ ] **Steps 2–4** (web callers: `/api/accounts` → `/api/money/accounts` and the same for categories, transactions, transfers, crypto-moves and networth, in code and in test routes).
- [ ] **Step 5: Verify and commit** `Move accounts, categories, transactions, rates and net worth into the money module under /api/money, with its rates and snapshot jobs and its category seed run from the registry`

---

### Task 4: The checklist module

**Files:**
- Move: `server/src/days/{routes,dayview}.ts` → `server/src/modules/checklist/`
- Create: `server/src/modules/checklist/{index,service}.ts`, `shared/src/modules/checklist/{schemas,types,index}.ts`
- Modify: `server/src/modules/index.ts`, `server/src/app.ts`, `shared/src/modules/index.ts`, `web/src/lib/queries.ts`, `web/src/features/days/hooks.ts`, `web/src/test-utils.ts`
- Test: `server/test/{days,dayview,app,mounting}.test.ts`, web tests that route day paths

**Interfaces:**
- `checklistModule = { id: 'checklist', router: checklistRouter }`; `serverModules = [moneyModule, checklistModule]`.
- Routes under `/api/checklist`: `GET /days/:date`, `POST /days/:date/items`, `POST /days/:date/reorder`, `PUT /days/:date/note`, `PATCH|DELETE /day-items/:id`.
- `dayFor(db: Db, date: string, today: string): Promise<DayView>` in `service.ts`, the body of today's `GET /days/:date`; Task 11 reuses it.
- Shared: `DayItemCreate DayItemPatch ReorderBody NoteBody DayItemView DayView`.

- [ ] **Step 1: Write failing tests**: paths in `days.test.ts`, `app.test.ts`; `it('no longer answers /api/days/:date or /api/day-items/:id')` → 404 `not_found`.
- [ ] **Steps 2–4** (web: `/api/days/` → `/api/checklist/days/`, `/api/day-items/` → `/api/checklist/day-items/`).
- [ ] **Step 5: Verify and commit** `Move the daily to-dos and notes into the checklist module under /api/checklist`

---

### Task 5: The expenses module

**Files:**
- Move: `server/src/bills/{routes,service,occurrence}.ts` → `server/src/modules/expenses/bills/`; `server/src/reports/spending.ts` → `server/src/modules/expenses/spending.ts`; `computeLimits` from `server/src/board/compute.ts` → `server/src/modules/expenses/limits.ts`
- Create: `server/src/modules/expenses/{index,routes,seed,public}.ts`, `server/src/modules/money/transactions/reads.ts`, `server/src/modules/money/transactions/billPayments.ts`, `server/src/modules/money/categories/service.ts`, `shared/src/modules/expenses/{schemas,types,index}.ts`
- Modify: `server/src/modules/index.ts`, `server/src/modules/money/public.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/src/board/service.ts`, `server/scripts/{seed,e2e-reset}.ts`, `server/test/helpers.ts`, web callers in `web/src/lib/queries.ts`, `web/src/features/{board,settings,spending}/`, `web/src/test-utils.ts`, `web/src/app/emptyPageRoutes.ts`
- Delete: `server/src/bills/`, `server/src/reports/`
- Test: `server/test/{bills,occurrence,app,mounting}.test.ts`, `server/test/spending.test.ts` (from `reports.test.ts`), `server/test/limits.test.ts` (the `computeLimits` cases from `board-compute.test.ts`), `server/test/money-public.test.ts`, `server/test/expenses-seed.test.ts`, web tests that route these paths

**Interfaces:**
- `expensesModule = { id: 'expenses', router: expensesRouter, seed: seedDefaultBills }`; `serverModules = [moneyModule, checklistModule, expensesModule]`. Money comes before expenses because the bill seed needs its categories.
- Routes under `/api/expenses`: `GET|POST /bills`, `GET /bills/checklist?month=`, `PATCH /bills/:id`, `POST|DELETE /bills/:id/pay`, `GET /spending?currency=&months=`.
- Expenses reads money only through `money/public.ts`, which gains:
  - `type ExpenseRow = { id: string; accountId: string; categoryId: string | null; amountMinor: number; currency: Currency; date: string; note: string; billId: string | null }` (`amountMinor` positive, `currency` the account's) and `expensesBetween(db: DbExecutor, from: string, to: string): Promise<ExpenseRow[]>`: `kind = 'expense'` rows with `from <= date <= to`.
  - `listCategoryViews(db: DbExecutor): Promise<CategoryView[]>` (all, by position) and `categoryIdByName(db: DbExecutor, name: string, kind: CategoryKind): Promise<string | null>`.
  - `type BillPayment = NonNullable<ChecklistItem['paid']>`, `billPayments(db: DbExecutor, month: string): Promise<Map<string, BillPayment>>` keyed by bill id, and `deleteBillPayment(db: DbExecutor, billId: string, month: string): Promise<boolean>`.
- `checklistFor`, `createBill`, `patchBill`, `payBill`, `unpayBill` and `spendingFor` keep their behaviour and stop touching `transactions`, `accounts` and `categories` directly.
- `seedDefaultBills(deps)` moves into the module with Task 3's rule, using `categoryIdByName(db, 'Subscriptions', 'expense')`.
- `server/src/modules/expenses/public.ts` exports `checklistFor` and `computeLimits` (the legacy board uses both until Task 10).
- Shared: `BillCreate BillPatch BillPay BillSchedule ChecklistQuery SpendingQuery BILL_CADENCES BillView ChecklistItem SpendingView LimitView`.

- [ ] **Step 1: Write failing tests.**
  - Paths in the moved test files; `it('no longer answers /api/bills or /api/spending')`.
  - `money-public.test.ts`: `it('expensesBetween returns only expense rows, positive, in the account currency, both ends inclusive')` (an income, a transfer, a correction and a crypto move in range are left out; an expense of −12.50 on a USD account comes back as `{ amountMinor: 1250, currency: 'USD' }`; rows on `from` and `to` are in); `it('billPayments maps each bill paid in the month to its payment, in the account currency')`; `it('deleteBillPayment removes only that month’s payment and says whether there was one')` (true, then false; another month's payment stays).
  - `expenses-seed.test.ts` (Review Focus 5): `it('adds Claude and Spotify on a first install, after money’s categories')` (fresh database, `seedAll()` → two bills in Subscriptions); `it('adds no bills when no expense category is called Subscriptions')`; `it('adds no bills again once any bill exists')`; `it('lists money before expenses in the registry')`.
- [ ] **Steps 2–4** (web: `/api/bills` → `/api/expenses/bills`, `/api/spending` → `/api/expenses/spending`).
- [ ] **Step 5: Verify and commit** `Move the bills checklist and the spending report into the expenses module under /api/expenses, reading money only through its public functions`

---

### Task 6: The crypto module

**Files:**
- Move: `server/src/crypto/*`, `server/src/wallets/*` → `server/src/modules/crypto/`; `shared/src/crypto.ts` → `shared/src/modules/crypto/crypto.ts`
- Create: `server/src/modules/crypto/{index,config,runtime,jobs,public}.ts`, `shared/src/modules/crypto/{schemas,types,index}.ts`
- Modify: `server/src/modules/index.ts`, `server/src/index.ts`, `server/src/app.ts`, `server/src/config.ts`, `server/src/jobs/index.ts`, `server/src/modules/money/networth/snapshot.ts`, `server/src/board/service.ts`, `server/scripts/crypto-probe.ts`, `server/test/helpers.ts`, `web/src/features/crypto/hooks.ts`, `web/src/app/emptyPageRoutes.ts`, `web/e2e/crypto.spec.ts`
- Delete: `server/test/mounting.test.ts`
- Test: `server/test/{wallets,sync,solana,evm,prices,units,roi,crypto-http,app}.test.ts` (imports, paths), `server/test/crypto-jobs.test.ts` (the crypto cases of `jobs.test.ts`), `server/test/crypto-config.test.ts` (the crypto cases of `config.test.ts`), `server/test/modules.test.ts`, web crypto tests

**Interfaces:**
- `type SyncQueueLike = Pick<SyncQueue, 'enqueue' | 'enqueueAll'>`; `createCryptoModule(options: { queue?: SyncQueueLike; prices?: PriceClient } = {}): ServerModule`; `cryptoModule = createCryptoModule()`; `serverModules = [moneyModule, checklistModule, expensesModule, cryptoModule]`.
- `cryptoRuntime(deps: ModuleDeps): { queue: SyncQueueLike; prices: PriceClient }` in `runtime.ts`, built once per `deps.db` (a `WeakMap`, so the router, the jobs and the boot hook share one queue) from `cryptoConfig(deps.env)` and `withTimeout(deps.fetchImpl, 30_000)`, with today's limiters (DefiLlama 300 ms; Helius DAS 600, RPC 150; Alchemy transfers 450, other 100). Injected options win.
- `cryptoConfig(env: ModuleEnv): CryptoConfig` with `heliusApiKey alchemyApiKey heliusRpcUrl alchemyUrlTemplate llamaUrl`, today's defaults and empty-string rule. `Config` loses those five.
- Routes under `/api/crypto`: `GET|POST /wallets`, `GET|PATCH /wallets/:id`, `POST /wallets/:id/refresh`, `PUT /token-modes`. `deps.enqueueSync?.(id)` becomes `cryptoRuntime(deps).queue.enqueue(id)`.
- Jobs: `{ name: 'wallet sync', cron: '0 */6 * * *', run: queue.enqueueAll(), atStart: enqueue each wallet today's unfinishedWalletIds finds }`, `{ name: 'price refresh', cron: '7 * * * *', run: refreshPrices(db, prices) }`. `onBoot`: `requeueInterruptedSyncs(db)` as today (Task 7 replaces it).
- `server/src/modules/crypto/public.ts` exports `cryptoUsdMinor` and `walletViews`; money's `takeSnapshot` and the legacy board import them from there.
- `modules.test.ts`: `ALLOWED_CROSS_IMPORTS = [{ from: 'crypto', to: 'money/schema', why: 'a wallet is an accounts row of type wallet' }]`; crypto otherwise uses `money/public` (`loadRateBook`, `RateBook`).
- `server/src/index.ts` ends as: load config, migrate, build `AppDeps` (`env: process.env`), `seedModules`, `bootModules(…, { jobsEnabled })`, `createApp(deps)`, then `startModuleJobs(…, { timezone: config.appTz })` with the existing exit-on-reject, or the log line `Jobs are off (BOARD_JOBS=off): no scheduled jobs run.`, then listen. Nothing in it names a feature. `AppDeps` loses `enqueueSync`; `server/src/jobs/index.ts` keeps only `startModuleJobs`, `withTimeout` and `Schedule`.
- `server/test/helpers.ts`: `testModules(overrides?: { crypto?: Parameters<typeof createCryptoModule>[0] }): readonly ServerModule[]`, the real registry with crypto built from `overrides.crypto ?? { queue: inertQueue, prices: inertPrices }`, so no test starts a real sync. Every test that builds an app passes it.
- Shared: the crypto helpers and `WalletCreate WalletPatch TokenModePut SECRET_MESSAGE SYNC_STATUSES WalletChainView RoiView WalletView TokenView WalletDetailView`.

- [ ] **Step 1: Write failing tests.** `wallets.test.ts` on the new paths, with the enqueue spy as `createApp(deps, testModules({ crypto: { queue: { enqueue, enqueueAll } } }))`; `it('no longer answers /api/wallets or /api/token-modes')`; `crypto-jobs.test.ts` with today's crypto job cases through `startModuleJobs`; `crypto-config.test.ts` with today's key and URL cases through `cryptoConfig`; `modules.test.ts` keeps passing with the exception list.
- [ ] **Steps 2–4** (web: `/api/wallets` → `/api/crypto/wallets`, `/api/token-modes` → `/api/crypto/token-modes`; `crypto.spec.ts` uses `**/api/crypto/wallets?*` and `fetch('/api/crypto/wallets')`).
- [ ] **Step 5: Verify and commit** `Move wallets and their sync into the crypto module under /api/crypto, which builds its own providers and queue from its env keys, so the server entry point and the jobs only walk the registry`

---

### Task 7: Archived wallets stop polling, and interrupted syncs say so

**Files:**
- Create: `server/src/modules/crypto/boot.ts`
- Modify: `server/src/modules/crypto/{sync,routes,index}.ts`, `web/src/features/crypto/hooks.ts`, `web/e2e/crypto.spec.ts`
- Test: `server/test/{sync,wallets}.test.ts`, `server/test/crypto-boot.test.ts`, `web/src/features/crypto/{CryptoSection,WalletPage}.test.tsx`

**Interfaces:**
- `syncWallet`'s skip branch: an archived wallet's `queued` chains become `ok`, with `last_synced_at`, `cursor`, `error` and `history_done` untouched, and no provider is called.
- `PATCH /api/crypto/wallets/:id` with `archived: false` on an archived wallet does what Refresh does: every chain not `syncing` becomes `queued`, then `enqueue(id)`; the answer shows them queued. Archiving, and `archived: false` on an active wallet, queue nothing.
- `INTERRUPTED_ERROR = 'The last sync was interrupted. Refresh to try again.'` and `settleChainsAtBoot(db: Db, ctx: BootContext): Promise<void>` in `boot.ts`, crypto's `onBoot`, replacing `requeueInterruptedSyncs`: archived wallets' `queued` and `syncing` chains → `ok`; active wallets' `syncing` chains → `queued` when jobs are on (the wallet sync's `atStart` picks them up); active wallets' `queued` and `syncing` chains → `error` with `INTERRUPTED_ERROR` when jobs are off. `ok` and `error` chains stay as they are.
- Web: `isSyncing(wallet)` is false for an archived wallet, so neither `useWallets` nor `useWallet` polls for it.

- [ ] **Step 1: Write failing tests.**
  - `sync.test.ts`: 'does nothing for a wallet that was queued and then archived' becomes `it('rests the queued chains of a wallet archived while it waited: ok, cursor and last sync kept, no provider called')`.
  - `wallets.test.ts`: `it('unarchiving queues every chain that is not syncing and asks for a sync')`; `it('archiving, or archived false on an active wallet, asks for no sync')`.
  - `crypto-boot.test.ts`: `it('rests an archived wallet’s waiting chains')`; `it('puts an active wallet’s syncing chains back in the queue when jobs are on')`; `it('marks an active wallet’s queued and syncing chains interrupted when jobs are off')` (status `error`, `error` = `INTERRUPTED_ERROR`); `it('leaves ok and error chains alone')`.
  - `CryptoSection.test.tsx`: `it('stops asking for the wallets once the only waiting wallet is archived')` (fake timers: after 10 s, still one `GET /api/crypto/wallets?currency=USD`).
  - `WalletPage.test.tsx`: `it('after Unarchive shows Waiting to sync, asks again until synced, then enables Refresh')`; `it('shows the interrupted message with Refresh enabled')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** In `crypto.spec.ts`, after archiving a wallet: at most one `GET /api/crypto/wallets` in the next 5 s; Unarchive → the wallet page reaches `Synced just now` and Refresh is enabled.
- [ ] **Step 6: Verify and commit** `Stop polling for archived wallets, rest their queued chains, queue a sync on unarchive, and mark syncs a restart cut short as errors when jobs are off, so no wallet waits forever`

---

### Task 8: The web module contract, registry, nav and routes

**Files:**
- Create: `web/src/modules/{types.ts,index.ts,context.tsx}`, `web/src/modules/{home,expenses,checklist,money,crypto}/index.tsx` (each declares its module over today's pages in `web/src/features/`), `web/src/modules/{home,expenses,checklist}/icons.tsx`, `web/src/modules/expenses/ExpensesPage.tsx`, `web/src/app/NotFoundPage.tsx`
- Modify: `web/src/app/router.tsx`, `web/src/app/AppShell.tsx`, `web/src/components/BottomNav.tsx`, `web/src/features/board/BillsChecklist.tsx` (no coming-up rows), `web/src/features/board/BoardPage.tsx`, `web/src/features/days/DaysPage.tsx` (its h1 reads `Checklist`), `web/e2e/support.ts`, `web/e2e/{board,setup}.spec.ts`; move `web/e2e/days-date.spec.ts` → `web/e2e/checklist-date.spec.ts`
- Test: `web/src/modules/contract.test.tsx`, `web/src/app/{AppShell,router}.test.tsx`, `web/src/modules/expenses/ExpensesPage.test.tsx`

**Interfaces:**

```ts
// web/src/modules/types.ts
export type NavIcon = (props: { className?: string }) => ReactNode;
export type NavEntry = { label: string; to: string; order: number; icon: NavIcon };
export type MoreEntry = { label: string; to: string; order: number };
export type TileSize = 'wide' | 'half' | 'tall';
export type TileProps<T> = { data: T; currency: DisplayCurrency; today: string };
export type TileSpec<T = unknown> = {
  id: string;
  /** Names the tile in its error and loading states. */
  title: string;
  order: number;
  size: TileSize;
  Component: ComponentType<TileProps<T>>;
};
export type WebModule = { id: string; nav?: NavEntry; routes: RouteObject[]; more?: MoreEntry[]; tiles?: TileSpec[] };
export function defineTile<T>(spec: TileSpec<T>): TileSpec;
```
- `context.tsx`: `ModulesProvider({ modules, children })`, `useModules(): readonly WebModule[]`, `navEntries(modules): NavEntry[]` and `moreEntries(modules): MoreEntry[]` sorted by `order`, `tileSpecs(modules): TileSpec[]` sorted by `order` (used from Task 10).
- Modules: home `nav { label: 'Home', to: '/', order: 10 }`, route `/` → today's `BoardPage` (until Task 10); expenses `nav { label: 'Expenses', to: '/expenses', order: 20 }`, route `/expenses` → `ExpensesPage`; checklist `nav { label: 'Checklist', to: '/checklist', order: 30 }`, route `/checklist` → `DaysPage` (`?date=` as today); money `more` = Accounts `/accounts` 10, Transactions `/transactions` 20, Settings `/settings` 30, with those routes; crypto route `/accounts/wallets/:id`. `webModules = [homeModule, expensesModule, checklistModule, moneyModule, cryptoModule]`. Icons: 20 px inline SVGs in `currentColor` (a house, a receipt, a ticked box); More keeps a three-dot glyph in `BottomNav`.
- `createRoutes(modules: readonly WebModule[] = webModules): RouteObject[]`: `/login`, then the session gate (rendering `<ModulesProvider modules={modules}><AppShell /></ModulesProvider>`) whose children are every module's routes plus `{ path: '*', element: <NotFoundPage /> }`; `routes = createRoutes()` stays exported.
- `BottomNav` renders `navEntries` then More with `moreEntries`. An entry is current when the path equals `to` (for `/`) or starts with `to`; More is current when the path is under one of its entries, so `/accounts/wallets/x` marks More.
- `ExpensesPage`: h1 `Expenses`, then tabs `Monthly bills` and `Analytics` (`role="tablist"`, tabs with `aria-selected`); `?tab=analytics` selects Analytics, no parameter selects Monthly bills, switching pushes a history entry. Monthly bills shows `BillsChecklist` for the current month; Analytics shows today's Spending page body (its h1 dropped).
- `NotFoundPage`: h1 `Page not found`, `There’s nothing at this address.`, link `Go to Home`.
- `web/e2e/support.ts` `goTo(page, name)`: Home, Expenses and Checklist from the bar; Accounts, Transactions and Settings through More.

- [ ] **Step 1: Write failing tests.**
  - `contract.test.tsx`: `it('gives every module a unique kebab-case id')`; `it('has at most four module nav entries, so the bar holds five with More')`; `it('points every nav and More entry at a route a module declares')`; `it('declares each route path once')`; `it('registers a dummy module’s nav entry and page with no other edits')` (render `createRoutes([...webModules, { id: 'dummy', nav: { label: 'Dummy', to: '/dummy', order: 35, icon }, routes: [{ path: '/dummy', element: <h1>Dummy page</h1> }] }])`, click the `Dummy` link, see `Dummy page`).
  - `AppShell.test.tsx`: `it('has a bottom nav with Home, Expenses, Checklist and More')`; `it('opens Accounts, Transactions and Settings from More')`; `it('marks More on a wallet page')`; the Board, Days and Spending nav tests go.
  - `router.test.tsx` (Review Focus 4): `it.each(['/days', '/spending', '/board', '/no-such-page'])('shows Page not found with a link to Home at %s')`.
  - `ExpensesPage.test.tsx`: `it('opens on Monthly bills with this month’s checklist')`; `it('shows the spending report under Analytics and keeps the tab in ?tab=analytics')`; `it('goes back to Monthly bills with the browser’s Back')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `board.spec.ts`: "look at today in days" goes through Checklist; "look at spending" goes to Expenses → Analytics; the board steps stay on Home, which is still the Board page. `setup.spec.ts`: the empty Spending screen is Expenses → Analytics.
- [ ] **Step 6: Verify and commit** `Build the nav, the More menu and the routes from a web module registry, with Home, Expenses, Checklist and More, and a page-not-found screen for old paths`

---

### Task 9: Web module folders and their boundaries

**Files:**
- Move: `web/src/features/{accounts,transactions,settings}` → `web/src/modules/money/`; `web/src/features/crypto` → `web/src/modules/crypto/`; `web/src/features/days` and the to-do parts of `web/src/features/board/TodayList.tsx` (`TodoRow`, `AddTodo`, `NoteField`) → `web/src/modules/checklist/` (`DaysPage` becomes `ChecklistPage`); `web/src/features/board/{BillsChecklist,PayBillSheet}.tsx`, `web/src/features/settings/{BillsList,BillSheet}.tsx` and `web/src/features/spending` → `web/src/modules/expenses/`; `web/src/features/board/parts.tsx` → `web/src/components/parts.tsx`; `web/src/features/auth` → `web/src/app/auth/`. Hooks leave `web/src/lib/queries.ts`: `useDay` and the day mutations → `modules/checklist/hooks.ts`; `useChecklist`, `usePayBill`, `useUnpayBill` → `modules/expenses/hooks.ts`; `useAccounts`, `useCategories`, `useAllCategories` → `modules/money/hooks.ts`.
- Create: `web/src/modules/money/public.ts`, `web/src/modules/crypto/public.ts`
- Modify: `web/src/modules/*/index.tsx`, `web/src/app/AppShell.tsx` (QuickAddSheet from `money/public`), `web/src/modules/money/settings/SettingsPage.tsx` (no bills), `web/src/modules/expenses/ExpensesPage.tsx`, `web/e2e/board.spec.ts`
- Test: `web/src/modules/contract.test.tsx`, the moved tests, `web/src/modules/expenses/ExpensesPage.test.tsx`, `web/src/modules/money/settings/SettingsPage.test.tsx`

**Interfaces:**
- `web/src/modules/money/public.ts`: `QuickAddSheet`, `useAccounts`, `useCategories`, `useAllCategories`, `useNetworth`. `web/src/modules/crypto/public.ts`: `CryptoSection`, `useWallets`. Accounts renders `CryptoSection`; the quick add and transaction forms and the Transactions page use `useWallets`; the Analytics tab uses `useNetworth`; the bill sheets use `useAccounts` and `useCategories`, all through these files.
- `web/src/lib/queries.ts` keeps the platform pieces only: `queryKeys`, `invalidateMoney`, the cache helpers.
- The legacy `web/src/features/board/` (BoardPage, NetWorthBand, LimitsList) stays outside the modules, importing module files directly, until Task 10 deletes it.
- Monthly bills tab: `BillsChecklist`, then `BillsList` (Add bill, edit, the active switch), both empty states `No bills yet. Add the ones you pay every month.`. Settings keeps `CategoryLimitsList` and Log out.

- [ ] **Step 1: Write failing tests.** `contract.test.tsx`: `it('keeps modules apart: a module file imports another module only through its public file')` (walk `web/src/modules/<a>/**`, resolve relative imports; a target inside `web/src/modules/<b>/` with b ≠ a must be `<b>/public`; expect none). `ExpensesPage.test.tsx` takes Settings' bill cases: `it('adds a bill from the Monthly bills tab')`, `it('edits and switches off a bill from the list under the checklist')`. `SettingsPage.test.tsx`: `it('has no bills section')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `board.spec.ts` "open a bill in settings" becomes "open a bill on Expenses"; the screenshots keep their names.
- [ ] **Step 6: Verify and commit** `Move each web feature into its module folder with a public file for what other modules use, and manage bills on Expenses instead of Settings`

---

### Task 10: Home: the tile contract, GET /api/home, the net worth and crypto tiles

**Files:**
- Create: `server/src/modules/home/{index,routes}.ts`, `server/src/modules/{money,crypto}/tiles.ts`, `shared/src/modules/home/{schemas,types,index}.ts`, `shared/src/modules/{money,crypto}/tiles.ts`, `web/src/components/Tile.tsx`, `web/src/modules/home/{HomePage,TileGrid,TileError}.tsx`, `web/src/modules/home/hooks.ts`, `web/src/modules/money/tiles/NetWorthTile.tsx`, `web/src/modules/crypto/tiles/CryptoTile.tsx`
- Modify: `server/src/modules/{index,money/index,crypto/index}.ts`, `server/src/app.ts`, `shared/src/modules/index.ts`, `web/src/modules/{home,money,crypto}/index.tsx`, `web/src/lib/queries.ts`, the crypto and settings hooks (`['board']` → `['home']`), `web/src/test-utils.ts`, `web/e2e/support.ts`, `web/e2e/{board,setup,crypto}.spec.ts`
- Delete: `server/src/board/`, `web/src/features/board/`, `BoardView`, `BoardQuery`, `ComingUpItem`, `leftToSpend`, `comingUp`, `server/test/{board,board-compute}.test.ts`, `leftToSpendLabel` in `web/e2e/support.ts`
- Test: `server/test/home.test.ts`, `server/test/modules.test.ts`, `web/src/modules/home/HomePage.test.tsx`, `web/src/modules/money/tiles/NetWorthTile.test.tsx`, `web/src/modules/crypto/tiles/CryptoTile.test.tsx`, `web/src/modules/contract.test.tsx`

**Interfaces:**

```ts
// shared/src/modules/home
export const HomeQuery = z.object({ currency: DisplayCurrencyCode });
export type TileResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
export type HomeView = { today: string; currency: DisplayCurrency; tiles: Record<string, TileResult> };
// shared/src/modules/money/tiles.ts
export const MONEY_TILES = { netWorth: 'money-net-worth' } as const;
export type NetWorthTile = {
  totalMinor: number; banksMinor: number; cryptoMinor: number;
  changeMonthMinor: number | null; changeMonthPct: number | null; line: NetworthPoint[];
};
// shared/src/modules/crypto/tiles.ts
export const CRYPTO_TILES = { wallets: 'crypto-wallets' } as const;
export type CryptoTile = { totalMinor: number; wallets: { id: string; label: string; roiPct: number | null }[] };
// shared/src/modules/index.ts
export const TILE_IDS: readonly string[] = [...Object.values(MONEY_TILES), ...Object.values(CRYPTO_TILES)];
```
- Server: `homeModule = { id: 'home', router: homeRouter }`, registered last. `loadTiles(deps: ModuleDeps, ctx: TileContext): Promise<Record<string, TileResult>>` runs every module's providers in parallel; an `HttpError` becomes `{ ok: false, error: code }` unlogged, anything else `{ ok: false, error: 'failed' }` logged as `[home] tile <id> failed:`. `GET /api/home?currency=` answers `HomeView` with `today = clock.today()`.
- Net worth provider (money): totals from `activeAccountViews` and crypto's `cryptoUsdMinor`; `changeMonthMinor` as the old board did (live total minus the latest snapshot of the previous month, valued at its own date); `changeMonthPct = changeMonthMinor / snapshotValue` when that value is above 0, else null; `line` = `networthHistory(db, today, currency, 30)` without today's row, then `{ date: today, totalMinor }`.
- Crypto provider: `walletViews(db, rates, currency, today)` (active only) → `{ totalMinor: Σ valueMinor, wallets: [{ id, label, roiPct: roi.roiPct }] }`.
- Web: `queryKeys.home = (currency, today) => ['home', currency, today] as const`; `invalidateMoney` reloads `['home']` instead of `['board']`. `useHome(currency: DisplayCurrency, today: string)` keeps the previous answer only while the same day loads in the other currency (`placeholderData: (previous, query) => query?.queryKey[2] === today ? previous : undefined`).
- `TileFrame({ title, to, tone, className, children })` in `web/src/components/Tile.tsx`, `tone: 'plain' | 'white' | 'teal' | 'ink' | 'butter' | 'blush' | 'lilac' | 'mint'`: a `<section aria-labelledby>` with the tone's background and text colours; the title is the 12 px label and a link to `to` when given.
- `HomePage`: sr-only h1 `Home`; `TileGrid` lays out `tileSpecs(useModules())` in order, one per id present in `view.tiles` (`wide` `col-span-2`, `half` one column, `tall` one column `row-span-2`); `ok` renders the Component with `{ data, currency: view.currency, today: view.today }`; an error renders `TileError` (the title, `Couldn’t load this tile.` or `RATES_MISSING_ERROR` for `rates_missing`, and Try again, which refetches Home); a failed Home shows `LoadError` `Couldn’t load Home.`; while pending, plain white tiles at each spec's size.
- NetWorthTile: `defineTile<NetWorthTile>({ id: MONEY_TILES.netWorth, title: 'Net worth', order: 20, size: 'wide' })`, tone teal, radius 30, links to `/accounts`: the label, the total as a `RollingNumber` at 44 px (34 px when the formatted total is longer than 11 characters), then a row: a pill (`+3.1% this month` mint with teal text; `−2.4% this month` blush with ink text; `+$374.00 this month` when the percentage is null; none when the change is null), `Banks $4,200.00`, `Crypto $8,230.00`; then the line as an SVG in mint, `role="img"` with `aria-label` `Net worth over the last 30 days, from $X to $Y`, left out below two points.
- CryptoTile: `{ id: CRYPTO_TILES.wallets, title: 'Crypto', order: 80, size: 'half' }`, tone ink, links to `/accounts`: total, then up to three wallets (label truncated; ROI `+12.4%` in gain, `−3.1%` in loss, `—` when null), then `+2 more`; empty: `No wallets yet. Add one in Accounts.`.
- `web/src/test-utils.ts`: `emptyHomeRoutes()` replaces `emptyBoardRoutes()`, answering `GET /api/home?currency=USD|AZN` with every tile in `TILE_IDS` ok and empty.

- [ ] **Step 1: Write failing tests.**
  - `home.test.ts`: `it('answers each registered tile for the currency, with today from the clock')`; `it('gives the net worth total, banks, crypto, the change since the last snapshot of last month and a 30-day line ending at today’s live total')`; `it('gives the change as null without a snapshot last month, and its percentage as null when that snapshot was 0')`; `it('values only active wallets on the crypto tile, with each ROI %')`; `it('answers 400 for an unknown currency and 401 without a session')`; `it('no longer answers /api/board')`.
  - `modules.test.ts`: `it('turns a failing tile into an error for that tile only')` (Review Focus 1: a dummy module whose provider throws gives `{ ok: false, error: 'failed' }` and a logged line; one throwing `new HttpError(503, 'rates_missing')` gives `{ ok: false, error: 'rates_missing' }`, unlogged; the other tiles stay `ok`); `it('serves a dummy module’s tile with no other edits')`; `it('has a provider for every tile id in TILE_IDS and no other')`.
  - `contract.test.tsx`: `it('has a tile spec for every tile id in TILE_IDS and no other')`; `it('shows a dummy module’s tile on Home with no other edits')`.
  - `HomePage.test.tsx`: `it('shows each tile the server sent, in order, at its size')`; `it('shows Couldn’t load in a failed tile, keeps the others, and Try again asks again')`; `it('shows the rates message in a tile that failed with rates_missing')`; `it('shows one error with Try again when Home cannot load')`; `it('keeps the tiles while the other currency loads, in the currency they came in')`; `it('asks again when the Baku date changes and shows no tile of the previous day meanwhile')` (Review Focus 2).
  - `NetWorthTile.test.tsx`: the pill cases above; `it('draws the 30-day line with its text alternative, and none below two points')`; `it('steps the total down to 34 px past 11 characters')` (`1,234,567.89 ₼`, Review Focus 3).
  - `CryptoTile.test.tsx`: ROI signs and `—`; `+2 more` with five wallets; the empty copy.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `logIn` waits for the heading `Home`. `setup.spec.ts`: the right password opens Home with net worth `$0.00` and `No wallets yet. Add one in Accounts.`. `board.spec.ts`: to-dos are added and ticked on Checklist; the bill is ticked on Expenses; net worth in AZN is read from the Home tile; drop the limit-bar assertion for now (Task 12 puts it back on the Spent tile). `crypto.spec.ts`: the net worth step reads the Home tile. Screenshot names that said `board` say `home`.
- [ ] **Step 6: Verify and commit** `Replace the Board with a Home built from module tiles in one /api/home call, with the net worth and crypto tiles and an error state per tile`

---

### Task 11: Checklist tiles: greeting, today and today's note

**Files:**
- Create: `server/src/modules/checklist/tiles.ts`, `shared/src/modules/checklist/tiles.ts`, `web/src/modules/checklist/greeting.ts`, `web/src/modules/checklist/tiles/{GreetingTile,TodayTile,NoteTile}.tsx`
- Modify: `server/src/modules/checklist/index.ts`, `shared/src/modules/index.ts` (`TILE_IDS`), `web/src/modules/checklist/index.tsx`, `web/src/modules/checklist/hooks.ts`, `web/src/lib/today.ts`, `web/src/test-utils.ts`, `web/e2e/{board,setup}.spec.ts`
- Test: `server/test/home.test.ts`, `server/test/note-excerpt.test.ts`, `web/src/modules/checklist/greeting.test.ts`, `web/src/modules/checklist/tiles/tiles.test.tsx`, `web/src/lib/today.test.ts`

**Interfaces:**
- `CHECKLIST_TILES = { greeting: 'checklist-greeting', today: 'checklist-today', note: 'checklist-note' } as const`; `GreetingTile = { date: string; open: number; total: number }`; `TodayTile = { date: string; items: DayItemView[] }`; `NoteTile = { date: string; excerpt: string; more: boolean }`.
- Server providers read `dayFor(db, today, today)`: greeting counts `open` (not done, carried included) and `total`; today passes the items; note passes `noteExcerpt(body)`. `noteExcerpt(body: string): { excerpt: string; more: boolean }`: the first three non-empty lines, trimmed and joined with `\n`, cut to 160 characters at the last space with `…`; `more` when anything was left out.
- Web: `bakuHour(now?: Date): number` in `lib/today.ts`. `greeting(hour: number, open: number, total: number): { hello: string; line: string }`: hello `Morning.` for 5–11, `Afternoon.` for 12–17, `Evening.` otherwise; line `Nothing on today’s list yet.` (total 0), `All done for today.` (open 0), `One thing left today.`, `<Two…Ten> things left today.`, `<n> things left today.` above ten.
- GreetingTile: `{ title: 'Greeting', order: 10, size: 'wide' }`, tone plain, no link; hello and line as one `<p>` at 30 px / 800 on two lines.
- TodayTile: `{ title: 'Today', order: 30, size: 'tall' }`, tone butter, links to `/checklist`; label `Today, 3 of 7 done`; up to eight `CheckRow`s (a carried one tagged `from Dec 10`), then `See all 11` linking to `/checklist`; empty `No to-dos yet. Add one on the Checklist page.`. Ticking calls `useToggleTileItem()`: `PATCH /api/checklist/day-items/:id` with `{ done, on: data.date }`, the Home cache's tile item changed at once, restored on failure with the toast `Couldn’t update the to-do. Try again.`, and `['home']` and `['day', data.date]` invalidated when it settles.
- NoteTile: `{ title: 'Today’s note', order: 90, size: 'half' }`, tone white, links to `/checklist`; the excerpt with `whitespace-pre-line`, `…` after it when `more`; empty `No note yet. Write one on the Checklist page.`.

- [ ] **Step 1: Write failing tests.** `greeting.test.ts`: `it.each` hours 5, 11, 12, 17, 18, 3 → Morning, Morning, Afternoon, Afternoon, Evening, Evening; lines for (0, 0), (0, 3), (1, 3), (4, 7), (10, 12), (11, 12). `note-excerpt.test.ts`: three of five lines with `more`; a 200-character line cut at a space with `…`; empty body → `{ excerpt: '', more: false }`. `home.test.ts`: the three tiles for a seeded day with a carried item and a note. `tiles.test.tsx`: `it('ticks an item at once and reloads Home')`; `it('puts the tick back and says so when saving fails')`; `it('ticks for the tile’s date, not the phone’s, after midnight')` (Review Focus 2: the tile's `data.date` is `2026-12-10`, the clock is on Dec 11, the PATCH body has `on: '2026-12-10'`); `it('shows eight items and See all 11')`; the empty copies.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `board.spec.ts`: after adding Gym and `Ödəniş — Şəki` on Checklist, Home reads `Two things left today.`; tick Gym on the Today tile → `One thing left today.` after a reload. `setup.spec.ts`: the empty Home reads `Nothing on today’s list yet.`.
- [ ] **Step 6: Verify and commit** `Add the greeting, today and today’s note tiles to Home, with to-dos tickable on the tile`

---

### Task 12: Expenses tiles: monthly bills, spending pace and spent this month

**Files:**
- Create: `server/src/modules/expenses/{tiles,pace}.ts`, `shared/src/modules/expenses/tiles.ts`, `web/src/modules/expenses/tiles/{BillsTile,PaceTile,SpentTile}.tsx`
- Modify: `server/src/modules/expenses/{index,public}.ts`, `shared/src/dates.ts`, `shared/src/modules/index.ts`, `web/src/modules/expenses/index.tsx`, `web/src/test-utils.ts`, `web/e2e/{board,setup}.spec.ts`
- Test: `shared/test/dates.test.ts`, `server/test/pace.test.ts`, `server/test/home.test.ts`, `web/src/modules/expenses/tiles/tiles.test.tsx`

**Interfaces:**
- `sameDayLastMonth(date: string): string` in `shared/src/dates.ts`: the same day of the previous month, clamped to its last day.
- `EXPENSES_TILES = { bills: 'expenses-bills', pace: 'expenses-pace', spent: 'expenses-spent' } as const`;
  `BillsTile = { month: string; paid: number; total: number; dueMinor: number; next: { name: string; dueDate: string; overdue: boolean } | null }`;
  `PaceTile = { month: string; spentMinor: number; projectedMinor: number; thisMonth: number[]; lastMonth: number[] }`;
  `SpentTile = { month: string; totalMinor: number; comparedTo: string; lastMonthToDateMinor: number; limits: LimitView[] }`.
  Money is in the display currency, each expense converted at its own date, unpaid bills at today's rate.
- `spendingPace(points: { date: string; minor: number }[], today: string): PaceTile` in `pace.ts`, pure, exported through `expenses/public.ts`: `thisMonth[i]` is the running total through day i + 1, one entry per day up to today; `lastMonth` the same for every day of last month; `spentMinor` the last entry of `thisMonth`; `projectedMinor = roundHalfAwayFromZero(spentMinor × daysInMonth / dayOfMonth)`.
- Bills provider: from `checklistFor` this month and next: `paid`, `total`, `dueMinor` (Σ unpaid), `next` = the earliest unpaid bill this month, overdue ones included, else the earliest unpaid bill of next month, else null.
- Spent provider: `totalMinor` = this month's expenses; `comparedTo = sameDayLastMonth(today)`; `lastMonthToDateMinor` = last month's expenses up to `comparedTo`; `limits = computeLimits(...)` exactly as the board computed them.
- BillsTile: `{ title: 'Monthly bills', order: 40, size: 'half' }`, tone blush, links to `/expenses`; label `Monthly bills (December)`; figure `2 of 5` with a hidden ` paid`; line `$118.00 still due. <next>` or `All paid. <next>` or `All paid.`, where `<next>` is `Spotify overdue since Dec 9`, `Spotify due today`, `Spotify next, Sat` (one to six days ahead) or `Rent next, Jan 1`; names truncate; no bills: `No bills yet. Add the ones you pay every month.`.
- PaceTile: `{ title: 'Spending pace', order: 60, size: 'half' }`, tone white, links to `/expenses?tab=analytics`; label `Spending pace`; figure `spentMinor`; line `About $3,620.00 by Dec 31`; an `aria-hidden` SVG with this month solid in teal and last month dashed in `ink/30`; a hidden sentence `By Nov 11 last month: $1,460.00.`.
- SpentTile: `{ title: 'Spent this month', order: 70, size: 'wide' }`, tone mint, links to `/expenses?tab=analytics`; label `Spent in December`; figure `totalMinor`; a white pill with ink text `12% less than by Nov 11`, `8% more than by Nov 11` or `The same as by Nov 11` (rounded percent), none when `lastMonthToDateMinor` is 0; one row per limit: name (truncated), `LimitBar`, `formatSpentOfLimit`; no limits: `No limits set. Add one in Settings.` linking to `/settings`.

- [ ] **Step 1: Write failing tests.** `dates.test.ts`: `sameDayLastMonth` for `2026-12-11` → `2026-11-11`, `2026-03-31` → `2026-02-28`, `2028-03-30` → `2028-02-29`, `2027-01-31` → `2026-12-31`. `pace.test.ts`: running totals for this and last month; `projectedMinor` for 128400 by Dec 11 is `361855`; Dec 31 against a 30-day November; a month with no expenses gives zeros. `home.test.ts`: the bills tile with one paid, one overdue and one due later (`next` is the overdue one), with all paid (`next` from January), and with no bills; the spent tile totals, `comparedTo` and limits in AZN at 1.7; the pace tile for seeded expenses in USD and AZN accounts. `tiles.test.tsx`: each `<next>` wording with a 60-character bill name truncated (Review Focus 3); the pace line and hidden sentence; the three comparison wordings and none at 0; the empty copies.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `board.spec.ts`: after the 500 AZN Groceries limit, the Spent tile shows its bar labelled with spent and limit; after paying Claude on Expenses, the bills tile reads `1 of 2`. `setup.spec.ts`: the empty Home shows `No limits set. Add one in Settings.`.
- [ ] **Step 6: Verify and commit** `Add the monthly bills, spending pace and spent this month tiles to Home, so Home shows what is due, how fast money goes and where it went`

---

### Task 13: Restyle Checklist, Expenses and Login

**Files:**
- Create: `web/src/components/PeriodSwitcher.tsx`
- Modify: `web/src/modules/checklist/ChecklistPage.tsx` and its to-do parts, `web/src/modules/expenses/{ExpensesPage,BillsChecklist,BillsList,BillSheet,PayBillSheet}.tsx`, the Analytics components and `charts.ts`, `web/src/app/auth/LoginPage.tsx`
- Test: `web/src/components/components.test.tsx`, the existing page tests

**Interfaces:**
- `PeriodSwitcher({ label, previousLabel, nextLabel, onPrevious, onNext }: { label: ReactNode; previousLabel: string; nextLabel: string; onPrevious(): void; onNext(): void })`: 40 px white round step buttons around a centred 16 px / 600 label (mockup `.month`). Checklist uses it for days; phases 3 and 4 use it for months, weeks and years.
- Checklist: visible h1 `Checklist` (page title style), `PeriodSwitcher` with `Previous day` / `Next day` and `Today`, `Yesterday` or `Tomorrow` under the date, the Go to date field restyled; the to-dos in a butter tile, the note in a white tile titled `Note`.
- Expenses: visible h1 `Expenses`; the tabs as a white segmented pill with the chosen tab `bg-ink text-white` (mockup `.seg`); Monthly bills in a blush tile titled `December bills` with `2 of 5 paid`, overdue shown as a white pill with pomegranate text `Overdue`; the bills list in a white tile; Analytics sections in tiles: by category white, month by month mint, net worth teal with a mint line; category colours in order `teal`, `blush-deep`, `lilac-deep`, `butter-deep`, `mint-deep`, `slate`, `ink`.
- Login: mist page, `Board` in the page title style, a white tile with the Password field and a teal `Log in` pill; copy unchanged.

- [ ] **Step 1: Write failing tests.** `components.test.tsx`: `it('names its step buttons and calls back on each')` and `it('shows the label between the step buttons')`; the Days page's step-button tests move to these.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Look at it.** Run `npm run e2e -- --project=chromium-reduced-motion` and compare the Checklist, Expenses and Login screenshots at 390 px with `visual-direction.html` and `dashboard.html`: tile radii and colours, type sizes, no grey shadows, no all-caps, 44 px targets, no horizontal overflow, focus rings visible. Fix what differs.
- [ ] **Step 6: Verify and commit** `Restyle Checklist, Expenses and Login in the Playground look, with one period switcher for days now and months later`

---

### Task 14: Restyle More: Accounts with Crypto, the wallet page, Transactions, Settings and the sheets

**Files:**
- Modify: `web/src/modules/money/accounts/*`, `web/src/modules/money/transactions/*`, `web/src/modules/money/settings/*`, `web/src/modules/crypto/{CryptoSection,WalletPage,TokenList,AddWalletSheet}.tsx`
- Test: the existing page and sheet tests

**Interfaces:**
- Visible h1s `Accounts`, `Transactions`, `Settings`. Accounts: each account a white tile (name, type and currency, balance at 26 px / 800), Set balance and Move money as pills. Crypto: a section titled `Crypto` with its total, one white tile per wallet (label, network, value, ROI, status line), the archived group last. Wallet page: an ink hero tile (label, short address with Copy address, value at 44 px in white, Money in, Net in, Gain and Return with gain and loss colours), chains in a white tile with Refresh pills, tokens in a white tile. Transactions: the filters as white pills, rows in white tiles grouped by day. Settings: the category limits in a white tile with `LimitBar` previews, Log out as a secondary pill.
- Sheets (Add expense, account, Set balance, Move money, Add wallet, limit, bill): Task 1's fields and buttons throughout, no leftover old classes.

- [ ] **Step 1: Find leftovers.** `grep -rnE "rounded-(md|lg|xl)\b|shadow-|text-ink/6" web/src/modules/{money,crypto}` lists what still looks like Caspian; the list is this task's checklist.
- [ ] **Step 2: Restyle** each page and sheet; the existing tests stay green.
- [ ] **Step 3: Look at it** as in Task 13, Step 5, over every More page and sheet, with long account names and token names.
- [ ] **Step 4: Verify and commit** `Restyle Accounts with Crypto, the wallet page, Transactions, Settings and every sheet in the Playground look`

---

### Task 15: Phone pass, screenshots and docs

**Files:**
- Modify: `web/e2e/board.spec.ts` (or a new `web/e2e/home-long.spec.ts`), `web/e2e/screenshots/**`, `CLAUDE.md`, `README.md`

- [ ] **Step 1: e2e for long content** (Review Focus 3): an AZN account opened with `1234567.89`, a wallet labelled with 60 characters (stubbed with `page.route` as `crypto.spec.ts` does) and a bill named with 60 characters → Home in AZN passes `expectPhoneLayout`, the net worth reads `1,234,567.89 ₼` at the smaller size, the names truncate. Screenshot `home-long`.
- [ ] **Step 2: Screenshots.** Delete `web/e2e/screenshots/*/*`, run `npm run e2e`, commit the new set (no `board`, `days` or `spending` names remain).
- [ ] **Step 3: Critique** every chromium screenshot at 390 px against the mockups and the Global Constraints (palette, radii, type sizes, no grey shadows, no all-caps, sentence case, 44 px targets, nothing behind the nav or Add expense); fix what fails.
- [ ] **Step 4: Docs.** `CLAUDE.md`: Architecture describes the module contract, both registries, `public.ts` and its one exception, the `/api/<id>` paths, jobs, seeds and boot hooks from modules, Home tiles and `TILE_IDS`; the visual section describes Playground (tokens, Onest, tile shapes) in place of Caspian; e2e notes say Home. `README.md`: the feature list names Home, Expenses, Checklist and More.
- [ ] **Step 5: Verify and commit** `Check every screen on a phone against the Playground mockups, refresh the screenshots, and bring CLAUDE.md and the README up to date with the modules`

---

## Interfaces for later phases

Phases 2 (Checklist templates), 3 (Expenses) and 4 (Goals) build on these exact names.

### Server contract

`server/src/modules/types.ts` exactly as in Task 2: `ModuleEnv`, `ModuleDeps { db, clock, fetchImpl, env, modules }`, `BootContext { jobsEnabled }`, `JobSpec { name, cron, run(deps), atStart?(deps) }`, `TileContext { today, currency }`, `TileProvider<T> { id, load(deps, ctx): Promise<T> }`, `ServerModule { id, router?(deps): Router, seed?(deps), onBoot?(deps, ctx), jobs?, tiles? }`, `RESERVED_MODULE_IDS`.

- Registry, `server/src/modules/index.ts`: `export const serverModules: readonly ServerModule[] = [moneyModule, checklistModule, expensesModule, cryptoModule, homeModule];`. Order is seed and boot order; a module whose seed needs another's rows comes after it. `homeModule` stays last; goals goes just before it.
- `server/src/modules/runtime.ts`: `assertModules(modules)`, `moduleDepsOf(deps, modules)`, `mountModules(app, deps)`, `seedModules(deps)`, `bootModules(deps, ctx)`.
- `server/src/jobs/index.ts`: `startModuleJobs(deps, { timezone, schedule? })`, `withTimeout(fetchImpl, ms = 10_000)`, `type Schedule`. A job "just after midnight" is `{ name: '<what>', cron: '5 0 * * *', run, atStart }`; `atStart` catches up a missed run. `BOARD_JOBS=off` turns every job off; `seed` and `onBoot` still run.
- `server/src/app.ts`: `createApp(deps: AppDeps, modules = serverModules)`, `AppDeps = { db, clock, fetchImpl, env, passwordHash, secureCookies }`. Auth (`/api/auth`) and `/api/health` are app-level.
- Errors: throw `HttpError(status, code, details?)` from `server/src/errors.ts`; codes are snake_case; a `ZodError` is a 400 `validation`.
- Test helpers, `server/test/helpers.ts`: `testDeps(overrides?)`, `testModules(overrides?)`, `seedAll()`, `resetDb(db)`, `loggedInAgent(app)`, `TEST_TODAY = '2026-12-08'`; `fixedClock(date)` in `server/src/clock.ts`; build an app with `createApp(await testDeps(), testModules())`.

### A module's tables and migration

1. Tables live in `server/src/modules/<id>/schema.ts` (`inList`, `createdAt` from `server/src/db/columns.ts`; enums with `pgEnum` built from tuples in shared).
2. Add `export * from '../modules/<id>/schema';` to `server/src/db/schema.ts`; drizzle-kit, the `Db` type and `resetDb` read that aggregate.
3. `npm run db:generate -w server -- --name=<id>_<change>` writes `server/drizzle/000N_<id>_<change>.sql`; commit it with the code. No migration that can run in the same batch as `0002` uses `'wallet'`, and a migration never uses an enum value it adds.
4. Only the owning module's files touch its tables. Others call its `public.ts`. A foreign key to another module's table is declared in `schema.ts`, which may import that module's `schema.ts`.

### Adding a module

- Server: `server/src/modules/<id>/index.ts` exporting `<id>Module`, plus one line in `serverModules` (and the schema re-export if it has tables).
- Shared: `shared/src/modules/<id>/` plus `export * from './<id>';` in `shared/src/modules/index.ts` (and its tile ids spread into `TILE_IDS`).
- Web: `web/src/modules/<id>/index.tsx` exporting `<id>Module`, plus one line in `webModules`.
- Nothing else: not `app.ts`, `index.ts`, the jobs, `router.tsx`, `BottomNav` or `HomePage`. The contract tests in `server/test/modules.test.ts` and `web/src/modules/contract.test.tsx` must pass unchanged.

### Tiles

- Shared, `shared/src/modules/<id>/tiles.ts`: `export const GOALS_TILES = { week: 'goals-week' } as const;` and the data type, e.g. `export type GoalsWeekTile = { … };`; spread `...Object.values(GOALS_TILES)` into `TILE_IDS`.
- Server: `tiles: [{ id: GOALS_TILES.week, load: async (deps, { today, currency }) => … }]` on the module. An expected failure throws `HttpError` (its code reaches the tile); anything else becomes `'failed'` and is logged.
- Web: `tiles: [defineTile<GoalsWeekTile>({ id: GOALS_TILES.week, title: 'Goals', order: 50, size: 'half', Component })]`. The Component gets `TileProps<T> = { data, currency, today }` and renders inside `TileFrame({ title, to, tone })` in its module's tone.
- Orders and sizes: 10 greeting (wide, plain), 20 net worth (wide, teal), 30 today (tall, butter), 40 bills (half, blush), **50 goals (half, lilac, phase 4)**, 60 pace (half, white), 70 spent (wide, mint), 80 crypto (half, ink), 90 note (half, white).
- `GET /api/home?currency=USD|AZN` → `HomeView { today, currency, tiles: Record<string, TileResult> }`, `TileResult<T> = { ok: true; data: T } | { ok: false; error: string }`. Web: `useHome(currency, today)` with key `queryKeys.home(currency, today)` = `['home', currency, today]`. A mutation that changes a tile's data invalidates `['home']`; `invalidateMoney(client)` already does for money moves.

### Web contract

`web/src/modules/types.ts` exactly as in Task 8: `NavIcon`, `NavEntry { label, to, order, icon }`, `MoreEntry { label, to, order }`, `TileSize = 'wide' | 'half' | 'tall'`, `TileProps<T> { data, currency, today }`, `TileSpec<T> { id, title, order, size, Component }`, `WebModule { id, nav?, routes, more?, tiles? }`, `defineTile<T>(spec)`.

- Registry, `web/src/modules/index.ts`: `export const webModules: readonly WebModule[] = [homeModule, expensesModule, checklistModule, moneyModule, cryptoModule];`.
- `web/src/modules/context.tsx`: `ModulesProvider`, `useModules()`, `navEntries(modules)`, `moreEntries(modules)`, `tileSpecs(modules)`. `web/src/app/router.tsx`: `createRoutes(modules = webModules)`, `routes`.
- Nav: `nav: { label, to, order, icon }` with orders Home 10, Expenses 20, Checklist 30, **Goals 40** (phase 4: `{ label: 'Goals', to: '/goals', order: 40, icon }`); the shell adds More after them; at most four module entries. An icon is `({ className }) => <svg …>` drawn at 20 px in `currentColor`; the current entry's chip is butter.
- More: `more: [{ label, to, order }]`; Accounts 10, Transactions 20, Settings 30. A page under a More entry's path marks More current.
- Routes are `RouteObject[]` children of the session gate, inside `AppShell` (top bar, Add expense, nav); paths are unique across modules.

### Cross-module access

- Server `public.ts` files after phase 1:
  - money: `type DbExecutor`, `type AccountRow`, `type RateBook`, `RatesMissingError`, `loadRateBook(db)`, `insertTransaction(db, row)`, `type NewTransaction`, `requireOpenAccount(db, id)`, `requireManualAccount(account)`, `requireCategoryOfKind(db, id, kind)`, `activeAccountViews(db)`, `netWorth(...)`, `type ExpenseRow`, `expensesBetween(db, from, to)`, `listCategoryViews(db)`, `categoryIdByName(db, name, kind)`, `type BillPayment`, `billPayments(db, month)`, `deleteBillPayment(db, billId, month)`.
  - expenses: `checklistFor(db, month)`, `computeLimits({ categories, expenses, unpaidBills, rates, today })`, `spendingPace(points, today)`.
  - crypto: `cryptoUsdMinor(db)`, `walletViews(db, rates, display, today, opts?)`.
  - checklist: none yet (`dayFor(db, date, today)` is internal; export it if another module needs a day).
  A later phase may add exports to a module's `public.ts` (phase 3 adds income reads to money's) but never imports another module's internals. The one exception stays crypto → `money/schema` (`accounts`).
- Bill payments: an expense paying a bill carries `bill_id` and `bill_month` on money's `transactions` (unique together, FK to expenses' `bills`). Paying goes through `insertTransaction`; unpaying through `deleteBillPayment`.
- Web `public.ts` files: money (`QuickAddSheet`, `useAccounts`, `useCategories`, `useAllCategories`, `useNetworth`), crypto (`CryptoSection`, `useWallets`).

### Shared helpers to reuse

- `@board/shared`: `addDays`, `monthOf`, `lastDayOfMonth`, `monthsBack`, `sameDayLastMonth`; `toMinor`, `fromMinor`, `roundHalfAwayFromZero`, `formatMoney`, `parseMoneyInput`, `limitState`, `CURRENCIES`, `DISPLAY_CURRENCIES`; primitives `MoneyString`, `PositiveMoneyString`, `IsoDate`, `Month`, `Uuid`, `DisplayCurrencyCode`.
- Web components: `TileFrame`, `LimitBar`, `PeriodSwitcher`, `Section`, `SkeletonRows`, `LoadError` (`components/parts.tsx`), `CheckRow`, `BottomSheet`, `Segmented`, `Field`, `TextField`, `AmountInput`, `SelectField`, `SubmitButton`, `PRIMARY_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `ArchivedGroup`, `RollingNumber`, `useToast`.
- Web lib: `api`, `ApiError`, `queryKeys`, `invalidateMoney`, `useCurrency`, `useToday`, `bakuDate`, `bakuHour`, `formatDay`, `formatDayHeading`, `formatMonthName`, `formatMonthYear`, `formatSpentOfLimit`, `newId`, `RATES_MISSING_ERROR`.
- Web tests: `mockApi`, `jsonResponse`, `emptyHomeRoutes()`. e2e (`web/e2e/support.ts`): `resetDatabase`, `logIn`, `goTo`, `screenshots`, `settled`, `whenStill`, `expectPhoneLayout`.
- Module colours: money teal, checklist butter, bills blush, spending mint, goals lilac, crypto ink; chart tones `teal`, `blush-deep`, `lilac-deep`, `butter-deep`, `mint-deep`, `slate`, `ink`.

### What phase 1 leaves for later phases

- Checklist is today's Days page restyled: one-off items, carry-over, a plain-text note (shown with `whitespace-pre-line`). Phase 2 adds templates, schedules, fill from template, markdown notes and the ensure-today job; the greeting, today and note tiles keep their ids and data types (`TodayTile.items` stays a flat `DayItemView[]`).
- Monthly bills is computed for the current month only from `bills` (`checklistFor`), with no month switcher. Phase 3 replaces it with stored month lists, the bills template, `PeriodSwitcher` months, notes and the seven Analytics charts (reusing `spendingPace`, `sameDayLastMonth`, `expensesBetween`, `computeLimits`), and keeps `BillsTile`'s shape.
- Goals is phase 4: the module, the nav entry at order 40 and the tile at order 50.
