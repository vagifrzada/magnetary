# Where Magnetary stands

Last updated 2026-12-13. Read this before picking the work up in a new session. `CLAUDE.md` describes how the code is
built; this file covers what state the work is in, what must not be broken and how the owner likes to work.

## Read first: data and git

- **The owner's data has no backup.** The only copy is the Docker volume `magnetary_pgdata`. Never run
  `docker compose down -v` and never delete that volume. `npm run down` is safe because it keeps the volume.
- **Tests that empty tables** must go through `server/test/db-guard.ts`. It only allows `magnetary_test*` databases on
  localhost.
- **Never change the owner's real data while checking something.** Look at it, and take screenshots, but don't press
  delete, archive or clear buttons on it. To try a destructive action, use a test database or ask first.
- **Git**
  - Branch `develop`. Everything below is committed, in the commit that added this file.
  - Commit only when the owner asks. The message is one plain sentence saying what changed and why, with no
    AI-attribution trailers.
  - There is no remote, so never push.
  - `main` is production; merge into it only when the owner asks.
- **Keys**
  - `ALCHEMY_API_KEY` lives in the root `.env`. Never print it; check it only by its length and shape.
  - The app never takes a private key or a seed phrase, only public addresses.

## How the owner likes to work

- Keep answers short.
- Build what is asked without check-ins. Don't write Playwright suites and don't run review or fix-loop marathons.
- The loop: implement, run the unit tests (`npm test -w server`, `npm test -w web`, `npm test -w shared`), run
  `npm run typecheck`, rebuild with `npm run up`, then tell the owner it is live at http://localhost:8080.
- **Quick visual checks**
  - Write a throwaway headless-Chromium script outside the repo, such as `/tmp/<name>/look.cjs`, loading
    `@playwright/test` from `web/package.json` through `createRequire`.
  - Log in through `POST /api/auth/login` with the owner's password, take a screenshot and look at it.
  - Use these only for looking, never for clicking destructive buttons.
- Deployment to the VPS is on hold until the owner asks; features come first.

## Work committed after 51e94fb

Grouped by feature, oldest first.

1. **Renamed to Magnetary and moved into Docker.**
   - Board became Magnetary everywhere.
   - `Dockerfile`, `docker-compose.yml` and `docker/Caddyfile` were added (Caddy serves the web app; the owner wants Caddy, not nginx); `docker-compose.dev.yml` is gone.
   - `npm run up` builds the app, migrates on boot and serves it on :8080.
2. **Desktop first.**
   - `SideNav` with sub-pages.
   - Sheets open as centred dialogs (`useDesktop`).
   - Privacy mode (`PrivacyToggle`, `web/src/lib/privacy.ts`).
3. **Crypto on Alchemy.**
   - Solana now goes through Alchemy (the Helius fixtures were renamed or removed).
   - Token logos: migration `0009`, `TokenIcon`.
4. **Checklist.**
   - **No repeat:** a template with schedule kind `'none'` (migration `0010`) never fills a day by itself; only Fill
     from template uses it.
   - **Sub-items:** migration `0011` adds `sub_items` as jsonb on template items and day items, up to 30 per item.
     Ticking a to-do ticks all of its sub-items; a sub-item can be ticked on its own.
   - **Editing:** the pencil on a row opens `EditTodoSheet` (that day's text and sub-items). Templates use
     `EditItemSheet` (once `RenameItemSheet`) and `ItemsEditor`.
   - **Deleting one to-do:** the trash on a row deletes it with one tap, with no confirmation. A template's to-do is
     dropped from that day only; a to-do of the day's own is deleted.
   - **Delete checklist:** the button at the top right of the To-dos card opens `ConfirmDialog`, then calls
     `DELETE /api/checklist/days/:date/items` (`clearDay` in `server/src/modules/checklist/service.ts`).
     - Each to-do goes as its own trash would take it, so templates are untouched and other days still get theirs.
     - Fill from template brings them back.
   - **Reordering:** a mouse drag starts after moving 5 px; a touch drag starts after holding 250 ms
     (`ReorderList`).
   - The sidebar sub-page is called "To-dos" (it was "Days").
5. **Wallet insights**, on the wallet page under the header.
   - Server: `GET /api/crypto/wallets/:id/insights?currency=` (`server/src/modules/crypto/insights.ts`).
   - Web: `web/src/modules/crypto/insights/`.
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
     `web/src/components/parts.tsx`, `WalletCard` in `CryptoSection.tsx`).
   - `ConfirmDialog` (`web/src/components/ConfirmDialog.tsx`) is the confirmation box to reuse for any delete that
     can't be undone. Today only Delete checklist uses it; the other confirmations still use the two-tap `useAsked`.

Last full run: server 1205, web 1317 and shared 191 tests pass, and typecheck is clean. The app was rebuilt
with `npm run up` after the last change.

## Things worth knowing

- **The owner's Dec 12 and Dec 13 checklists are empty.** They were cleared on 2026-12-13 at 01:39 (UTC+4),
  probably while the owner tried the first version of the clear button. Dec 13 only has "Test".
  Fill from template restores them if the owner asks.
- **Follow-ups the last full review parked.** None of them block anything.
  - The webkit e2e flake in `magnetary.spec.ts` (`expectFocusInClear` on the note field).
  - Goals `reorderGoals` locks rows without `ORDER BY id`.
  - Overlapping day-note saves can show an older note.
  - Storing a future month during a bill edit can copy the old bill.
  - A paid future month row that is later unpaid keeps its old copy.
  - Queueing rapid taps with a TanStack mutation `scope`.
  - `remark-gfm` needs iOS 16.4 or newer.
- **Wallet ideas not built yet.** These need new Alchemy calls; the owner chose 1 to 5 of the list, which use the
  existing data.
  - 6, staked SOL: it isn't counted today, so Solana totals read low.
  - 7, token approvals: the contracts allowed to spend the Ethereum tokens.
  - 8, gas spent: in ETH and dollars.
  - 9, Ethereum NFTs: Alchemy's Solana NFT service kept answering 503.
  - 10, Alchemy prices in place of DefiLlama.
