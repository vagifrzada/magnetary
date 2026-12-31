# Where Magnetary stands

Last updated 2026-12-31. Read this before picking the work up in a new session. `CLAUDE.md` describes how the code is
built; this file covers what state the work is in, what must not be broken and how the owner likes to work.

## Read first: data and git

- **The owner's data has no backup.** The only copy is the Docker volume `magnetary_pgdata`. Never run
  `docker compose down -v` and never delete that volume. `npm run down` is safe because it keeps the volume.
- **The images on trades** are only in the Docker volume `magnetary_files` (RustFS); never delete that one either.
  `make backup` saves the database and these files.
- **Backup before the accounts migration**: `backups/magnetary-2026-12-15.dump` (`pg_dump -Fc`, restore-checked on
  2026-12-15; `backups/` is gitignored). Restore with `pg_restore -U magnetary -d <db>` inside the postgres container.
- **Tests that empty tables** must go through `src/server/test/db-guard.ts`. It only allows `magnetary_test*` databases on
  localhost.
- **Never change the owner's real data while checking something.** Look at it, but don't press
  delete, archive or clear buttons on it. To try a destructive action, use a test database or ask first.
- **Git**
  - Branch `develop`. Everything below is committed: items 1–19 in aeeaf9a and before, the tests that cover them
    in the commit after it, and in the commit after that (2026-12-15) the clock tile redesign (ink tile, the day as 24
    coins), the All bills total in the display currency, separate Add expense and Add income buttons (in the top bar on
    a desktop; the quick add sheet lost its Expense | Income switch), a collapsible desktop sidebar and kind emojis on
    the Transactions rows. User accounts phases 1–3 (below) are in 80d8b12 (2026-12-16). In c9d1e87 (2026-12-16): the redesigned Add
    expense and Add income sheets (wide two-column dialog, searchable categories with Create on the spot), several categories per
    expense or income, the first main (`extra_category_ids`), and tags as their own feature (`tags` table,
    `transactions.tag_ids`, Settings → Tags; migrations `0023` and `0024`).
  - In the commit after 031b854 (2026-12-18): categories of kind `both` (one category usable for expenses and income; the
    kind is editable in Settings, 409 `kind_in_use`; migration `0025`).
  - In the commit after 99665c7 (2026-12-18): the Mac app (`src/desktop/`, Tauri 2), bearer-token login and CORS on the server, the
    web platform layer (`src/web/src/lib/platform.ts`). Design `docs/superpowers/specs/2026-12-18-desktop-app-design.md`,
    plan `docs/superpowers/plans/2026-12-18-desktop-app.md`.
  - Commit only when the owner asks. The message is one plain sentence saying what changed and why, with no
    AI-attribution trailers.
  - The remote is `origin` on GitHub (since 2026-12-16); push only when the owner asks.
  - `main` is production; merge into it only when the owner asks.
- **Keys**
  - `ALCHEMY_API_KEY` lives in the root `.env`. Never print it; check it only by its length and shape.
  - The app never takes a private key or a seed phrase, only public addresses.

## How the owner likes to work

- Keep answers short.
- Build what is asked without check-ins. There are no browser tests (Playwright and the e2e suite were removed on
  2026-12-14); don't add any, and don't run review or fix-loop marathons.
- Keep tests minimal: don't write new tests for each change. Only fix the existing tests a change breaks.
- **The owner uses the Mac app**, and from 2026-12-30 the web app on their iPhone (see iPhone below). `src/web` stays the
  app's screens, and the Docker app stays the server the Mac app talks to (Caddy on :7887 passes `/api` on, and family
  invite and reset links are its web pages).
- The loop: implement, run typecheck and the test files the change touches, rebuild the server with `npm run up` when
  the server changed, then `make desktop-install` as a background task (the owner asked for that) and tell the owner
  the Mac app is updated.
- Deployment to the VPS is on hold until the owner asks; features come first.

## Work committed after 51e94fb

Grouped by feature, oldest first.

1. **Renamed to Magnetary and moved into Docker.**
   - Board became Magnetary everywhere.
   - `Dockerfile`, `docker-compose.yml` and `docker/Caddyfile` were added (Caddy serves the web app; the owner wants Caddy, not nginx); `docker-compose.dev.yml` is gone.
   - `npm run up` builds the app, migrates on boot and serves it on :7887.
2. **Desktop first.**
   - `SideNav` with sub-pages.
   - Sheets open as centered dialogs (`useDesktop`).
   - Privacy mode (`PrivacyToggle`, `src/web/src/lib/privacy.ts`).
3. **Crypto on Alchemy.**
   - Solana now goes through Alchemy (the Helius fixtures were renamed or removed).
   - Token logos: migration `0009`, `TokenIcon`.
4. **Checklist.**
   - **No repeat:** a template with schedule kind `'none'` (migration `0010`) never fills a day by itself; only Fill
     from template uses it.
   - **Sub-items:** migration `0011` adds `sub_items` as jsonb on template items and day items, up to 30 per item.
     Ticking a to-do ticks all of its sub-items; a sub-item can be ticked on its own. Since 2026-12-14 a sub-item can
     have sub-items of its own, two levels under the to-do (three with it, as the owner chose; `MAX_SUB_DEPTH`). No
     migration: old template items' plain-string sub-items are read as nodes.
   - **Editing:** the pencil on a row opens `EditTodoSheet` (that day's text and sub-items). Templates use
     `EditItemSheet` (once `RenameItemSheet`) and `ItemsEditor`.
   - **Deleting one to-do:** the trash on a row deletes it with one tap, with no confirmation. A template's to-do is
     dropped from that day only; a to-do of the day's own is deleted.
   - **Archive checklist** (2026-12-19; it was Delete checklist): the button at the top right of the To-dos card
     archives the day at once (`POST /api/checklist/days/:date/archive`, `archived_for`, migration `0026`). The to-dos
     fold under the list as "Archived checklist (n)" with Restore, and Delete, which asks in `ConfirmDialog` and then
     removes them as each trash would (templates untouched, other days still get theirs). The owner wanted the archive
     on the day itself, not a separate page. Fill from template brings a template's archived to-dos back.
   - **Reordering:** a mouse drag starts after moving 5 px; a touch drag starts after holding 250 ms
     (`ReorderList`).
   - The sidebar sub-page is called "To-dos" (it was "Days").
5. **Wallet insights**, on the wallet page under the header.
   - Server: `GET /api/crypto/wallets/:id/insights?currency=` (`src/server/src/modules/crypto/insights.ts`).
   - Web: `src/web/src/modules/crypto/insights/`.
   - The charts:
     - worth over time against net in;
     - allocation donut;
     - money in and out for the last 12 months;
     - result by token: average buy price, net in, worth and gain, including tokens sold out;
     - activity feed, with explorer links.
   - **Result by token** adds up to the wallet's ROI exactly. This was checked live on all three wallets.
   - **How worth over time is worked out**
     - Holdings are walked back from today's amounts and priced at DefiLlama's daily price.
     - Daily prices are cached in `crypto_day_prices` (migration `0012`). A missing price is cached too, as null.
     - With no daily price, the price at the nearest transfer is used, and the chart says it is estimated
       (`worthEstimated`).
     - The chart has at most 90 points, on a grid fixed to the epoch so the cache stays reusable.
   - Money is converted at today's rate, as the wallet header does.
   - `Clock` gained `dayOf(moment)`, the date in the app's time zone.
6. **Look and feel.**
   - A global hover tint on everything clickable (`theme.css`, only under `@media (hover: hover)`).
   - `BackLink` is a white pill with a chevron, used on the wallet page.
   - The Accounts page shows wallets and bank accounts as cards (`CARD_GRID`, `AddCard` in
     `src/web/src/components/parts.tsx`, `WalletCard` in `CryptoSection.tsx`).
   - `ConfirmDialog` (`src/web/src/components/ConfirmDialog.tsx`) is the confirmation box to reuse for any delete that
     can't be undone. The archived checklist's Delete uses it; the other confirmations still use the two-tap `useAsked`.

7. **After the Caddy switch.**
   - The category chips in Add expense tint on hover.
   - **Refresh all** beside the Crypto heading on Accounts calls `POST /api/crypto/wallets/refresh`. It queues every
     wallet that isn't archived, as each one's Refresh would, and answers the wallet list.

8. **Expenses redesign.**
   - `/expenses` is now the month's spending: a total card, category filter chips and every expense by day.
   - Monthly bills has its own page, `/expenses/monthly-bills`. Bills are listed under their spending category and
     filter by status and category.
   - Analytics moved to `/expenses/analytics`. The old `?tab=` addresses redirect.
   - All bills (`/expenses/bills`) shows one white card per spending category, with a monthly total per currency and
     "+ Add a bill" that opens the sheet with that category filled in.
   - A separate bill "group" field was built and then dropped at the owner's request: group by category, never a
     second field. Migrations `0013_bill_groups` (add) and `0014_drop_bill_groups` (drop) both stay.
   - The owner finds the pink (blush) bill tiles unprofessional: bill views are white now, the Bill tag is mist.
   - The owner's Claude Max and Spotify bills were removed from December's list before this, so December shows none;
     January lists them again.

9. **Delete archived categories and one button style.**
   - Archived categories in Settings have Delete next to Unarchive. If transactions or bills still use one, the
     dialog makes the owner pick an active category of the same kind to move them to; the server moves them and
     deletes in one database transaction. Money's category routes import `expenses/schema` (allowed in the module
     contract test).
   - All secondary buttons share one style (see CLAUDE.md, Shapes); New category sits right of its heading.

10. **Edit and delete accounts** (2026-12-14).
    - A bank or cash card has a pencil and a trash icon at its top right (an archived card only the trash). The
      pencil opens the edit sheet: name, type, currency (a change relabels, never converts) and balance. Set balance
      lives there now (no separate button or sheet): a new balance books the difference in Unrecorded.
    - The trash deletes the account and its transactions after a `ConfirmDialog`. A transfer's other side becomes a correction in Unrecorded, so the other balance stays.
      Bills that named the account keep none (migration `0015_expenses_account_set_null`).
    - Delete wallet on the wallet page removes the wallet, its tokens and history; Rename stays, nothing else is
      editable.
11. **Browser tests removed** (2026-12-14) at the owner's request: Playwright, `src/web/e2e`, `npm run e2e`, the e2e
    reset script and the crypto stub server are gone. The old plans in `docs/superpowers/` still describe them as
    history.

12. **Ticking a bill keeps its pay sheet** (2026-12-14): one-tap paying was tried and reverted, because the owner
    sometimes pays a different amount. Don't remove `PayBillSheet`.

13. **Bills whose amount varies** (2026-12-14): Amount can be left empty when adding or editing a bill or a one-off
    (utilities). It shows as "Varies", and Mark paid asks for the amount paid. Migration
    `0016_expenses_bill_amount_optional`.

14. **Toasts** (2026-12-14): a success shows a green check, a failure ("Couldn’t …") a rose exclamation mark,
    instead of the old butter dot.

15. **Nested sub-items** (2026-12-14): see Checklist above. Typed as an outline with Tab/Shift+Tab or the indent and
    outdent buttons; the day shows each level indented with its own done count.

16. **Quote of the day** (2026-12-14): a new `quotes` module puts a quote under the greeting on Home (the owner wants
    no shuffle button). The first version shipped 126 hard-coded quotes; the owner disliked that, so it now takes
    ZenQuotes' free `/api/today` (no key; only `q` and `a` kept; the owner removed the attribution link their free tier asks for), stored per day in
    `daily_quotes` (migration `0018_quotes_daily`). Quotable was considered and is dead. On a desktop net worth is now the `hero` tile, top right and two
    rows tall, beside the greeting and the quote.

17. **Reordering sub-items** (2026-12-14): in the day list (nested `ReorderList`, saved as the whole `subItems`
    list through the existing PATCH, so ticks follow by text) and in the edit sheets (`SubItemsField`: six-dot grip,
    Alt+↑/↓, hidden Move up/down); since 2026-12-20 also in the new-template editor and the template page's item list.
    The race where a sub-item tick during an unfinished reorder save hit the wrong sub-item is gone (2026-12-20): a
    day's to-do changes share one mutation `scope` and reach the server in order.
    `ReorderList` wraps its rows in Motion's `LayoutGroup`: without it, rows after a to-do whose sub-items changed kept
    a stale offset (measured while a leaving sub-item still took room) and overlapped Add a to-do.

18. **Delete templates and items** (2026-12-14): an item has a trash (one tap) instead of Archive; a template has
    Delete template (asks first) beside Archive template, which stays. Soft delete: `deleted_at` on both tables
    (migration `0017_checklist_soft_delete`), so the days' stored copies keep their link and never start carrying
    over. Item archiving is gone from the API (`archived` in an item patch is a 400).

19. **Eight changes in parallel lanes** (2026-12-14; built without tests at the owner's request, then covered by
    focused tests once the owner asked for the important parts):
    - **Logo**: the owner chose the coin puller (a magnet lifting a coin); the other five concepts were deleted.
      Favicon, iOS icon and the sidebar mark are wired in (see CLAUDE.md, Logo).
    - **Bank and cash total** on Accounts (client sum of `displayMinor`, no API change).
    - **Clickable analytics**: every mark opens the filtered Spending page in a new tab; Spending gained `?day=`,
      `?type=bill|everyday`, `?tx=` and `?category=none`.
    - **Monthly bills rows** now match checklist rows (one meta line, `min-h-12`, same gaps).
    - **Settings hub** at `/settings` (Appearance, Categories and limits at `/settings/categories`, Log out);
      `WebModule.settings`. Stale test: `money/settings/SettingsPage.test.tsx` (its page was deleted).
    - **Checklist templates as cards**, template page with a header card. Stale: `TemplatesPage` tests (a new
      `GET /api/checklist/templates/:id` per card, two "Add template" buttons).
    - **All bills redesign**: summary row, category cards, a quick on/off switch per bill. Its "Every month" card adds
      every currency up in the display currency at today's rate (`?currency=` on the bills list), with the
      per-currency figures under it; category totals stay per currency. `BillPage.tsx` got the new look on 2026-12-20 (a header card with the
      amount, schedule, account, the switch and the card's own pencil and archive icons; payments in aligned columns).
    - **Cards** react as a whole on hover and carry pencil and trash (or archive) icons (see CLAUDE.md, Cards):
      account, wallet and template cards, All bills rows, Settings and Home. All bills is now full-width category
      sections with aligned columns. Stale tests: `BillsPage` (Restore is an icon, new summary labels), templates.
    - **Dark mode** (see CLAUDE.md, Visual design). Not checked on the real pages in a browser yet.
    - **Bill payments are dated the day they are paid** (2026-12-14 fix): before, a bill paid after its due day was
      dated on the due day, so the owner's bills paid on Dec 14 showed on Dec 1, 2 and 10. A row of a month that has
      ended still keeps its due date. `src/server/test/month-pay.test.ts` expects the old rule.
    - **Account pages**: a bank or cash card opens `/accounts/:id` with its month, balance line and rows.
    - **Dashboard Home**: a live clock tile (24-hour, the owner's choice; sunrise and sunset too) and a weather tile from
      Open-Meteo (Baku by default, °C and km/h; `WEATHER_*` in `.env`), migration `0019_weather_reports`, a new
      `panel` tile size and a dense grid.
    - `check-contrast.ts` still flags five `text-ink/40`–`/60` uses that predate this work (`SubItemsField.tsx`,
      `templates/ItemsEditor.tsx`, `crypto/insights/WorthChart.tsx`).

Last full run (2026-12-14, after the tests for item 19): shared 217, server 1297 and web 1490 tests pass, and typecheck
is clean. Tests found one real bug, fixed: `isPeriodKey('day', '2026-12-32')` threw, so `?day=2026-12-32` crashed
Spending. A one-off failure of `days.test.ts` "saves reorders of the same day that overlap" was traced to two server
test runs sharing `magnetary_test` at once (an agent's background runs overlapped a full run); a run now locks the
test database for its whole length, and a second one waits.

## User accounts, phase 1 (built 2026-12-15, committed in 80d8b12)

- Family members get their own logins and fully separate data: one tenant per person, `user_id` on every personal
  table, invite links from the owner, email and password, no sharing. Design:
  `docs/superpowers/specs/2026-12-15-accounts-design.md`; phase 1 plan:
  `docs/superpowers/plans/2026-12-15-accounts-1-users.md` (four phases: users and data separation, profile and
  settings, Azerbaijani UI, LLM insights later). The owner stressed that phase 3, the Azerbaijani UI, must not be
  forgotten.
- Built: migrations `0020_users` and `0021_sessions_drop_fingerprint`, email login, invite and reset links, the admin's
  Family page, `Scope` scoping in every module, per-user jobs and seeds (no default bills any more), a Profile page
  to rename yourself (pulled forward from phase 2 at the owner's request), and the tests `users-migration`,
  `family`, `isolation` and the schema check in `modules.test.ts`. Full run: shared 217, server 1317, web 1488;
  typecheck clean.
- The migration was run on a restored copy of the real dump: every account balance matched the figures taken before.
- Live since 2026-12-15: the owner set `MAGNETARY_OWNER_EMAIL`, the migration ran on the real data, the owner row got
  its email and password, and every balance and December's expenses matched the figures taken before. The owner logs
  in with that email and their old password; sessions from before were ended.

## User accounts, phase 2 (built 2026-12-15, committed in 80d8b12)

- Plan: `docs/superpowers/plans/2026-12-15-accounts-2-settings.md`. Each person's settings live on the server
  (`user_settings`): display currency, theme, time zone, weather city and Home's tiles (hidden and order). Profile
  changes name, email and password and lists signed-in devices (log out one or all others). Region picks the time zone
  and the weather city (Open-Meteo geocoding). Dates, Home, the clock and the jobs follow each person's zone: the
  to-do and bill fills run every 15 minutes, the net worth snapshot check every 5. Migration `0022_sessions_devices`.
- Owner feedback the same day: the time zone and weather are now automatic (the owner: "shouldn't be manually"). The
  zone comes from the device, the city from the IP (ipwho.is, `POST /api/account/locate` on every load), with Choose a
  city instead as a fallback. Profile has details and password side by side. Transaction notes show as a chip. A session
  from before 0022 fills in its browser on its next request.

## User accounts, phase 3: Azerbaijani (built 2026-12-16, committed in 80d8b12)

- Plan and word list: `docs/superpowers/plans/2026-12-16-accounts-3-azerbaijani.md`. Every screen in English or
  Azerbaijani (Settings → Appearance → Language; EN | AZ on the login page). New members start in English with
  English default categories (the owner's answers). Dates in Azerbaijani, numbers unchanged. The owner read the
  Azerbaijani in the app on 2026-12-20 and found it all fine.
- Phase 4, LLM spending insights, was postponed (owner, 2026-12-16) and brought back on 2026-12-20 as the LLM features (see below).

## Mac app (built and committed 2026-12-18, after 99665c7)

The owner wants Magnetary as a desktop app, centralized on one server so a later mobile
app sees the same data (a local database per device was considered and dropped). Tauri 2, Mac only for now: no
Windows build, no GitHub Actions (owner: paid), no tray icon, no auto-update until the VPS (the repo stays
private). Built with `npm run desktop:build`; it talks to `http://localhost:7887` until the VPS exists (Change on
the login page points it elsewhere). In Analytics a click opens Spending in the same window, ⌘-click in a new one.
- **Offline mode** (built 2026-12-20; on in the browser build since 2026-12-30, see iPhone below, and off in this app; the owner wants the switch in code, not in Settings). The owner first
  parked it (the server runs in Docker on the same Mac, so offline only means Docker is down), then asked for it the
  same day as a feature flag with isolated code. See CLAUDE.md (Desktop → Offline mode) and
  `docs/superpowers/plans/2026-12-20-offline-sync.md`.
- Rust came from Homebrew (`brew install rustup`, `rustup default stable`, both Mac targets added).

## LLM features, plan 1 (built 2026-12-20; on develop and main, pushed)

- Design `docs/superpowers/specs/2026-12-20-llm-design.md` (approved 2026-12-20; it replaces accounts phase 4), plan
  `docs/superpowers/plans/2026-12-20-llm-1-wrapper-and-text-draft.md`. Built: our own provider-agnostic wrapper
  (`src/server/src/llm/`, Gemini and OpenAI-compatible adapters, no LLM library), the `llm` module (Settings →
  Assistant switch, off by default; a monthly token limit per person in `llm_usage`, migration `0027`), and the
  Describe row in Add expense / Add income (`POST /api/money/drafts`).
- **There was no key until 2026-12-29** (see above), so everything was hidden: the Assistant page says it isn't set up. Nothing has been run
  against a live model before that. To use Gemini instead: set `LLM_PROVIDER=gemini`, `LLM_MODEL`, `LLM_API_KEY` in `.env`, run
  `npm run llm:probe -w src/server -- "What day is it?"`, then `npm run up`. The Google Cloud project behind the key
  must have billing on (the free tier lets Google use and read the data) and logging off or 7 days.
- **Never run a model locally** (no Ollama; the owner, 2026-12-20). Tests stay minimal: the only new one is the
  isolation rule in `modules.test.ts`.
- **Postponed by the owner on 2026-12-23**, the key included: don't start or suggest it until they raise it.
- Next plans in the spec: voice (waits for the paid key; includes the Azerbaijani speech check and a stable signing
  certificate so macOS remembers the mic permission), then the chat (answer only, forgotten on close), the reviews and
  the Home insight tile, then goal breakdown and note to to-dos.

## Checklist stats (built 2026-12-21; merged into main and pushed)

- Design `docs/superpowers/specs/2026-12-21-checklist-stats-design.md`, plan
  `docs/superpowers/plans/2026-12-21-checklist-stats.md`. Built: `day_items.completed_at` (migration `0028`, applied to
  the owner's database), `GET /api/checklist/stats`, the Checklist → Stats page (habits, day score, tick times) and
  the Home streak tile (`checklist-streak`, order 35).
- The owner chose the counting rule "strict, removal excused": a day never opened is a miss, removing a habit from a
  day (or archiving the day) is a rest day. They chose no "Track as habits" switch per template for now: every
  template item is a habit. Offered and not picked: one-off to-do stats, goals and note stats.
- Ticks before 2026-12-21 have no time, so When you tick and usual times fill up from now on. The new tests are
  the counting rules (now the unit tests in `src/server/src/modules/checklist/stats.rs`) and one line in `isolation.test.ts`.

## The server in Rust (built 2026-12-23, committed in 9c9febe)

- The owner asked for the whole backend in Rust, still dockerized. `src/server` is now a Rust crate (axum, sqlx); the
  TypeScript server is in git up to 89ef369. The web app, `src/shared`, the API and the database schema did not change, and
  the new server carries on from the same migrations table, so there is no data step.
- The old API tests were kept and call the real binary over HTTP. On a copy of the owner's data both servers gave the
  same answer to all 425 reads tried; only the order of the two sides of one transfer differed (money out now always comes
  first). One Opus reviewer compared both code bases: nothing serious, five minor findings, all fixed. The
  small differences it left (a slash at the end of a path, capitals, `OPTIONS`, impossible years, a stuck request at
  shutdown) are fixed too, and the assistant's requests match the old server's against a fake provider.
- Running in Docker on the owner's data since 2026-12-23 (backup before it: `backups/magnetary-2026-12-23-1508.dump`).
  Committed in 9c9febe and merged into `develop`.
- Running the app needs only Docker (the first build compiles for about 4 minutes, later ones reuse the cache). Changing the
  server or running its tests needs Rust on the Mac.
- Rolling back: check out the older commit and run `npm run up`.

## Trading (built 2026-12-23; merged into main and pushed)

- The owner asked for a trading module for crypto futures: the profit day by day, on a calendar, planned and built without
  questions. Design with every choice made for them: `docs/superpowers/specs/2026-12-23-trading-design.md`.
- Built: the `trading` module (migration `0029`), the calendar page with the day's results and note, the plan (capital,
  month target, daily loss limit), the stats page (month, year, all time) and the Home tile `trading-month` (order 75).
- It is a journal typed by hand, apart from accounts and net worth. The next step, if the owner wants it, is filling it from
  their exchange with a read-only API key; it needs the exchange's name and encrypted storage for the key.
- The new tests are the counting rules (unit tests in `src/server/src/modules/trading/`) and a few lines in
  `isolation.test.ts`.

## Income against spending shows the current month (2026-12-24; merged into main and pushed)

- The chart used to stop at the last finished month, so it was empty for the owner, whose data starts in December 2026. It
  now ends with the month on screen, the current one through today, with a "so far" sentence and no comparison.

## Images on trades (built 2026-12-24, changed 2026-12-25; merged into main and pushed)

- The owner asked for images and screenshots on a trade, stored in RustFS, maybe in Cloudflare R2 in production. The server
  only speaks S3 (`src/server/src/storage.rs`), so R2 is the `S3_*` keys in `.env`. Checked against a real RustFS 1.1.0;
  R2 itself has not been tried.
- Changed 2026-12-25: an image is uploaded when it is picked and Save only names it (migration `0031`),
  and the form keeps a copy in memory, as a screenshot dragged from its macOS thumbnail showed as a broken image once
  macOS deleted the file. The uploads themselves had all been stored whole.
- Also 2026-12-25: a tap on any day of the trading calendar opens one wide Trading day sheet, with the
  form on top and the day's total, results and note under Save, as the owner wanted every day to open.
- RustFS is pinned to 1.1.0: 1.0.7 and older have security holes fixed there (advisories of 2026-12-21).

## Position calculator (built 2026-12-25; merged into main and pushed)

- The owner's own futures calculator page is now Trading → Calculator (`/trading/calculator`), with the same formulas and
  saved setups on the server (migration `0032`). Choices made for them: the last section of
  `docs/superpowers/specs/2026-12-23-trading-design.md`.
- Setups saved in the old page are not moved over; they are in that page's browser storage.

## Trading with the assistant (built 2026-12-29; pushed on develop, not in main yet)

- The owner asked for two things: a chart's screenshot that fills the calculator (they type the coin themselves), and a
  Review page under Trading for a day, a week, a month or a year. Design:
  `docs/superpowers/specs/2026-12-29-trading-ai-design.md`; migration `0036`.
- **There is a key now**: the owner's own DeepSeek key, model `deepseek-flash`, in `.env`. Never print it. The
  assistant's switch (Settings → Assistant) is off until the owner turns it on; nothing is sent before that.
- The owner then asked for a switch per feature in Settings → Assistant, no line there about what is sent to DeepSeek,
  “Enable” instead of “Turn it on”, and Trading to open on Stats (the calendar is now `/trading/calendar`).
- Tried on the owner's own charts and notes (on a copy of the database, deleted after): every printed price was read
  right in about 2 seconds, and a month's review of 13 results took about 20.
- Most of the screenshots kept on trades are cropped without the price scale; the calculator can't read those.
- Backup from just before it: `backups/magnetary-2026-12-29-2256.dump` and `.files.tgz`.

## Daily risk and the Trading menu (built 2026-12-28; pushed on develop, not in main yet)

- The owner asked for the daily loss limit as a percentage of the balance, filled in by itself and shown on the Trading
  page, and for Trading above Goals in the sidebar with its pages as sub-sections. Migration `0035` turned the fixed
  limit into its share of the capital (20 of 200 USD: 10%). The plan is now a page, `/trading/plan`, not a sheet.
- Backup from just before it: `backups/magnetary-2026-12-28-0234.dump` and `.files.tgz`.
- Seen on the way, not fixed: `test/templates.test.ts` "creates one template when the same id is posted twice at the same
  time" fails about every other run (the second request answers 500), in checklist code this work did not touch.

## iPhone (built 2026-12-30; on develop, not in main yet)

The owner wanted to see their data on an iPhone, as privately as possible and without a VPS (maybe later). The laptop
stays the server; the phone gets the web app on its Home Screen, works on its own while the laptop is off and syncs when
both are awake and the app is open. Trading is only looked at on the phone. Design
`docs/superpowers/specs/2026-12-30-iphone-design.md`, plan `docs/superpowers/plans/2026-12-30-iphone.md`.

- Checked by hand on a separate copy with made-up data (its own Compose project), at 375 and 390 px in Chrome: opening
  with the server off or not answering, an expense, a to-do, a bill and a note made offline, reopening, and each arriving once.
- Set up on 2026-12-30: Tailscale on the Mac (brew cask `tailscale-app`, machine name `home`) and the iPhone, HTTPS
  certificates on, `tailscale serve --bg 7887` (tailnet only, no Funnel; `tailscale serve --https=443 off` undoes it)
  and `COOKIE_SECURE=true` in `.env`.
- The owner uses it on the iPhone since 2026-12-30; offline works there. Their first findings, fixed the same day: the add
  buttons touched the bottom bar, a held row could not be dragged by touch, and a change on one device only showed on the
  other after moving between pages (now live, `src/server/src/live.rs`; about 0.2 seconds between two browsers here).
  The touch drag was checked in Chrome with real touch input, not yet on the iPhone.
- Automatic backups were offered and not decided. The database's only live copy is still on this Mac.

## Position calculator (redesigned 2026-12-30; on develop, not in main yet)

- The owner found it messy, turned down three mocks and approved a fourth, much cleaner one: two tiles, five lines, no unit
  switches, a copy button on every price, a ticker search that also adds one (setting `tickers`, no migration), no targets
  in R. The math is unchanged. Design `docs/superpowers/specs/2026-12-30-calculator-design.md`.
- 2026-12-31 (not committed): the owner found it boring, so each value is now a tile of its own color and the order a
  ticket; a pasted chart shows a scanning animation while it is read; the amount at risk starts as the plan's daily loss
  limit, and the daily limit's warning compares that amount without the fees on top.
- 2026-12-31: the owner had all trading data wiped and started again from 150 USD. The old data is in
  `backups/magnetary-2026-12-31-1458.dump` and `.files.tgz`.

## Trading assistant's prompt (built 2026-12-30; on develop, not in main yet)

- The reviews now speak as a trading expert (crypto, gold and silver, commodities, technical analysis), in a form later
  assistants reuse: `modules/llm/assistant.rs` and `modules/trading/assistant.rs`. The owner plans more assistants.

## Expenses page (redesigned 2026-12-30; on develop, not in main yet)

- The owner found the page dull and picked "the month as a picture" from three mocks: a bar per day, the categories in color
  beside the list with their limits, and a tile per day. Web only. Design
  `docs/superpowers/specs/2026-12-30-expenses-page-design.md`.

## Trading balance (built 2026-12-27; pushed on develop, not in main yet)

- The owner asked to see the current balance in Trading, with the profit of the week, month and year: a card above the
  calendar, a line on the Home tile, and the calculator sizes from it. They chose Set balance for deposits and withdrawals
  (migration `0034`). Rules: the last section of `docs/superpowers/specs/2026-12-23-trading-design.md`.

## Speed (built 2026-12-26; pushed on develop, not in main yet; running in the owner's Docker app and Mac app)

- **Server**, measured on a made-up account with three years of data (old against new, 566 answers compared, none
  differ): Home 285 → 62 ms, a checklist day 77 → 8 ms, the week's stats 85 → 44 ms. A day reads only the rows it can show,
  Home loads the exchange rates once, and migration `0033` adds three indexes. The owner's own data is still small, so
  this is mostly headroom.
- **Web**, cold Home at 10 Mbps: 493 → 248 kB, first paint 564 → about 370 ms, tiles shown 765 → about 570 ms. Pages are
  files of their own, zod and markdown load only where they are used, and changing `?month=` and the like no longer waits
  for `/api/auth/me`.
- **Docker**: health checks run once a minute after the start instead of every 2 to 5 seconds, so the containers idle near
  0 % CPU (2 to 3.5 % each before), and Caddy sends files compressed at build time.
- What is left on every money request is reading the whole `fx_rates` table (about 7 ms once it holds three years).

## Things worth knowing

- **The owner's Dec 12 and Dec 13 checklists are empty.** They were cleared on 2026-12-13 at 01:39 (UTC+4),
  probably while the owner tried the first version of the clear button. Dec 13 only has "Test".
  Fill from template restores them if the owner asks.
- **Follow-ups the last full review parked.** All fixed by 2026-12-20 (goal reorder lock order, overlapping note
  saves, a future month stored during a bill edit, a paid future row unpaid later, rapid taps in order through
  mutation scopes; see CLAUDE.md) except one that doesn't matter on the Mac: `remark-gfm` needs iOS 16.4 or newer.
  - Known edge: a note save made while an earlier save of the same note is still in flight waits for it, so quitting
    the app in that instant can drop the last few typed characters.
- **Wallet ideas not built, and not planned** (the owner, 2026-12-23: ignore them). These need new Alchemy calls; the owner chose 1 to 5 of the list, which use the
  existing data.
  - 6, staked SOL: it isn't counted today, so Solana totals read low. The owner said to leave it for now (2026-12-20).
  - 7, token approvals: the contracts allowed to spend the Ethereum tokens.
  - 8, gas spent: in ETH and dollars.
  - 9, Ethereum NFTs: Alchemy's Solana NFT service kept answering 503.
  - 10, Alchemy prices in place of DefiLlama.
