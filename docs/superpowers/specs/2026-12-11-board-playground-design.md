# Board 2, "Playground": modules, templates, goals, analytics and a new look

Date: 2026-12-11. Status: approved by the owner on 2026-12-11 ("just implement everything at once … I've replied to
all questions"). Everything marked "my call" was decided by the author under that approval; the owner can revisit any
of them.

This builds on the first design, `docs/superpowers/specs/2026-12-08-budget-tracker-design.md`, which stays the authority
for everything this document doesn't change: money as integer minor units, accounts and transactions, categories and
limits, currencies, auth, crypto wallets, exchange rates, net worth snapshots, and the anti-goals. Where the two
disagree, this one wins: visual design, screens and navigation, the monthly bills checklist, the daily board, and
"left to spend" on Home.

## Context: intent and why

The owner calls Board their personal playground: the place where they track expenses, checklists, goals and notes, and
where more services will plug in over time. Plan 1 (money, days, bills) and Plan 2 (crypto wallets) are built and
merged into `main`. Having used it, the owner finds the UI "too boring" and wants it beautiful. They also want the
code and architecture to stay scalable as services are added: "build a contract / interface that all services follow
hence be compatible with our system."

## Goals (owner-stated)

- **A new look**: direction "A. Playground" (bright, coloured tiles, chunky type), picked from three mockups.
- **A module contract** that every area and every future service follows.
- **Home dashboard** with useful information, built from tiles.
- **Monthly expenses**: a template of bills; each month gets a checklist from it and the owner ticks each bill when
  paid. Bills and month lists can be created, edited, archived and viewed individually. Each month has a markdown note.
- **Daily checklist**: one flat checklist per day, created, edited and viewed; templates the owner builds and can
  archive; a day can be filled from a template. Each day has a markdown note next to its checklist.
- **Templates fill lists automatically on a schedule** (every day, weekdays, weekends; bills monthly or yearly). Each
  template can be switched off; when switched back on it starts from tomorrow (`today + 1 day`).
- **Goals**: a new page with weekly, monthly and yearly goals, created there. A goal can be ticked done, and can
  optionally have a target number with progress.
- **Expense analytics** with charts: all seven charts in the mockup (below).
- Home: the bills tile is titled **"Monthly bills (December)"**; the **"Left to spend" tile is removed**.

## Non-goals (this round)

- Reordering or hiding Home tiles (each tile stands alone, so it can come later).
- Goals that follow an account balance by themselves; goal templates or recurring goals.
- A notes page separate from days and months. Notes are a field of a day and of a month.
- Any new external service. The contract must make one easy to add, but none is added now.
- Deployment (Plan 3 stays deferred).

## Anti-goals

The first design's anti-goals all still hold, and two more:
- A template change rewrites history: a past day or month changes because a template was edited, switched off or
  archived.
- A new module needs edits scattered across the app shell, the router, the nav and the server entry point. Adding a
  module touches its own folder plus one registry line per side.

## Constraints

- TypeScript everywhere, single quotes, 120 columns (owner's choice for this project). Same stack: Express 5, Drizzle,
  Postgres 17, React 19, Vite, Tailwind 4, Motion, TanStack Query, React Router.
- Single user, phone first. The "Add expense" button stays one tap away on every page.
- Branches: `main` is production and `develop` is for development; work happens on `develop` (or branches off it).
  Git is local only: never push.
- Tests never call the network. Everything that empties tables goes through `server/test/db-guard.ts`.
- Migrations: no migration that can run in the same batch as `0002` may use the `'wallet'` enum value.
- The parked fix from Plan 2 (an archived wallet's chains stay `queued`, so pages poll every 2 s) lands in phase 1.

## Approaches

- **A. Restyle and add features in place.** Fastest, but no real contract: every new service is wired by hand. Rejected
  because it misses the owner's main architectural ask.
- **B. A module contract on the current stack.** Every area becomes a self-contained module that declares its nav
  entry, pages, Home tiles, server routes, tables and jobs; a registry loads what is registered. A shared toolkit covers
  what Checklist, Bills and Goals have in common. **The owner picked B.**
- **C. Plugins as separate packages or services loaded at runtime.** Scales furthest but is heavy for a one-person app
  and would rebuild what works. Rejected.

## Build order (my call, put to the owner with approach B)

Four phases, each its own implementation plan:
1. The module contract, the registries, the Playground look, the new nav and Home; existing features moved into
   modules; the parked archived-wallet fix.
2. Checklist: templates, schedules, fill from template, markdown day notes.
3. Expenses: bill templates and schedules, stored month lists, monthly notes, Analytics.
4. Goals.

## The module contract

A module is one folder per side with one entry file, and one line in each registry:

- `server/src/modules/<id>/` exports a `ServerModule`; `server/src/modules/index.ts` lists them.
- `web/src/modules/<id>/` exports a `WebModule`; `web/src/modules/index.ts` lists them.
- `shared/src/modules/<id>/` holds that module's zod schemas and API types.

```ts
// Server side (shape, not final names)
type ServerModule = {
  id: string; // kebab-case, unique; its API lives under /api/<id>
  router?: (deps: ModuleDeps) => express.Router; // mounted at /api/<id>, behind auth
  jobs?: JobSpec[]; // { name, cron, run(deps) }, scheduled in APP_TZ, off with BOARD_JOBS=off
  onBoot?: (deps: ModuleDeps) => Promise<void>; // seeding, crash recovery
  tiles?: TileProvider[]; // { id, load(deps, ctx) } → the tile's data for Home
};

// Web side
type WebModule = {
  id: string;
  nav?: { label: string; to: string; order: number; icon: Icon }; // bottom nav or the More menu
  routes: RouteObject[];
  tiles?: TileSpec[]; // { id, order, size: 'wide' | 'half' | 'tall', Component }
  more?: { label: string; to: string }[]; // entries in the More menu
};
```

- `ModuleDeps` is today's `AppDeps` (db, clock, fetchImpl, …). The tables stay in Drizzle; each module keeps its
  tables in its own schema file, and `server/src/db/schema.ts` re-exports them so `drizzle-kit` sees one schema.
- **Home is built from tiles.** `GET /api/home?currency=` asks every registered tile provider for its data in one
  round trip, and the web renders each module's tile component in the order given. A tile that fails shows a small
  "Couldn't load" state; it never breaks the others.
- **Integrations are modules too.** A service module brings its client (taking `fetchImpl`), its env keys (optional:
  without a key the module is present but idle), its sync jobs and fixtures for tests, the way Crypto does today.
  Crypto is moved into a module first and serves as the worked example.
- **A contract test** loads both registries and checks: unique ids, every router mounted under its own `/api/<id>`,
  unique tile ids with a matching provider and component, at most five bottom-nav entries.
- Modules after phase 1: `money` (accounts, transactions, net worth, currency, settings for categories and limits),
  `crypto`, `checklist`, `expenses`, `goals`, and `home` (the dashboard shell).
- Modules may read each other only through exported service functions, never another module's tables directly. Two
  recorded exceptions (my call): a module's schema file may import another module's schema for foreign keys, and
  Crypto reads and writes `accounts` rows of type `wallet`, because a wallet is an `accounts` row.
  Money's `insertTransaction` stays the single way to write a transaction (Expenses uses it to pay a bill).

## Shared toolkit: templates, schedules, notes, archiving

Checklist, Bills and Goals share these, as a library each module calls; each module keeps its own tables.

- **Schedule**: one of: every day, weekdays, weekends, chosen weekdays (Checklist); monthly on day N, yearly on month M
  day N (Bills). Day 31 in a short month means its last day (as bills do today).
- **On/off switch** per template (and per bill), with `activeFrom`. Switching on sets `activeFrom = today + 1 day`.
  Switching off stops new lists; existing lists stay as they are.
- **Lists are stored, not computed.** A period's list (a day's items, a month's bills) is created from the templates
  whose schedule matches that period, copying each item. Later template edits only affect lists created afterwards.
- **When lists are created** (my call): when the period starts, by a job just after midnight in `APP_TZ`, and again
  whenever the current period is read (so a missed job heals itself). A list is never created for a past period, so
  history is never back-filled from today's templates. Creation is idempotent: unique on (template item, period).
- **For monthly and yearly templates**, "starts from tomorrow" means the first period that begins tomorrow or later
  (my call): switching a monthly template on Dec 11 starts with January.
- **Creating is not switching on** (my call). A newly created bill joins the current month's list straight away,
  whatever its due day, so a subscription added on Dec 11 can be ticked in December. A newly created daily template
  joins today's list if its schedule matches today. Adding an item to an existing template is an edit: it joins lists
  created afterwards only (use "Fill from template" or a one-off item for today).
- **Ensuring a period is idempotent and fills gaps**: at period start, and on every read of the current period, each
  switched-on template item whose schedule matches gets its row unless it already has one. Removing a template item
  from one day or month marks that row as dropped instead of deleting it, so it never comes back.
- **Future periods are previews** (my call). A day or month that hasn't started is computed from the templates and
  not stored; it shows what will come, marked as a preview. Acting on it (ticking a bill early, adding a one-off item,
  filling from a template) creates that period's stored list at that moment; the period-start ensure later adds any
  template switched on in between. So rent due Jan 1 can be paid on Dec 28.
- **Notes** are markdown, stored as text, edited in a plain textarea with a preview, and rendered with a safe renderer
  (no raw HTML, links open in a new tab). Today's plain day notes are valid markdown already.
- **Archiving** (my call on what it means): archived templates, template items, bills and goals are hidden from the
  normal views, keep all their history, and can be restored from an "Archived" group. Past days and months are history:
  they are never archived or deleted, and can always be opened.

## Checklist module (daily checklist)

- **One flat list per day**: no headings per template (owner). Items from templates and items added by hand sit in one
  list, in one order the owner can drag.
- **Templates**: create, edit (name, items, schedule, on/off), archive and restore, view one. A template's items can be
  reordered.
- **Automatic**: each day's list fills from every switched-on template whose schedule matches that day.
- **Fill from template** (owner): on any day from today on, pick a template and its items are added to that day, even
  if its schedule doesn't match or it's switched off. Items already added from that template that day are skipped.
- **Carry-over** (my call): one-off items left unfinished move on to the next day, tagged "from Dec 10", as today.
  Template items don't carry over: they belong to their day and come back on their own.
- **Day note** in markdown, next to the checklist.
- **Pages**: Checklist (today by default, with a date switcher to browse past days), Templates, one template.
- **Migration**: today's `day_items` become one-off items; `day_notes` become markdown notes unchanged.

## Expenses module (monthly bills and analytics)

The page has two tabs: **Monthly bills** and **Analytics**, both with a month switcher (‹ December 2026 ›).

**Monthly bills**
- The **bills template** is the owner's list of recurring bills (my call: one list, where each bill has its own schedule
  and on/off switch, rather than several named bill templates). Today's `bills` become its items; today's `active`
  becomes the on/off switch.
- Bills can be created, edited, archived and restored, and opened individually (a bill's page shows its details and
  every month it was paid).
- Each month's list is **stored**, created from the bills due that month. On a month's list the owner can add a
  one-off bill for that month only, or drop a bill from that month only, without touching the template.
- **Ticking** a bill opens the existing confirm (amount and account filled in) and records the expense through Money's
  `insertTransaction`; unticking deletes it, as today. One expense per bill per month stays enforced.
- Each month has a **markdown note**.
- **Migration**: lists are created for every month that already has a paid bill, so past months read the same as
  before, plus the current month.

**Analytics** (all kept by the owner), for the chosen month, in the display currency:
1. **Spending pace**: this month's running total against last month's, and the projected month end at this pace.
2. **Where it went**: a donut by category, flagging categories over their limit.
3. **Last six months**: total spent per month; the current month shows how far along it is.
4. **Day by day**: a calendar shaded by daily spending, with the costliest weekday.
5. **Bills against everyday spending**: the month's bill payments versus all other expenses.
6. **Income against spending**: income and spending per month, and the share of income kept.
7. **Biggest this month**: the largest expenses with category, date and account.

Only `expense` rows count as spending, as before. Charts are drawn by hand in SVG or with one small chart library;
the builder picks (see below).

## Goals module

- Three tabs: **This week**, **This month**, **This year**, each with a period switcher. Weeks start on Monday.
- A goal has a title, its period, an optional **target number with a unit** (for example 2,500 and "$", or 4 and
  "books") and the current number, which the owner updates by hand. Every goal can be **ticked done**; a numeric goal
  shows a progress bar too.
- Create, edit, tick, update progress, reorder, archive and restore.
- Unfinished goals stay in their period as history (my call); a "Move to next week/month/year" action copies one over.
- No goal templates and no account-linked goals this round.

## Home

Tiles, in this order (fixed for now), each opening its module's page:
1. **Greeting** with how many to-dos are left today ("Morning. Four things left today.").
2. **Net worth** (Money): the total, this month's change (today's value minus the last snapshot of last month), and a
   30-day line drawn from the nightly snapshots.
3. **Today** (Checklist): the day's flat list; items can be ticked right on the tile.
4. **Monthly bills (December)** (Expenses): how many are paid, how much is still due, and which is next (when every
   bill this month is paid, "next" looks into next month's preview).
5. **Goals** (Goals): this week's ticked count and the numeric goal furthest along.
6. **Spending pace** (Expenses): a small version of the pace chart (my call, in place of "Left to spend").
7. **Spent in December** (Expenses): categories with their limits, and the change against last month.
8. **Crypto** (Crypto): total value and each wallet's return, the existing all-time ROI % (my call: no new per-wallet
   history table this round).
9. **Today's note** (Checklist): its first lines.

"Left to spend" is removed from Home (owner). Category limits stay (tiles 7 and the Analytics donut).

## Navigation

Bottom nav: **Home, Expenses, Checklist, Goals, More**. More holds Accounts (with Crypto), Transactions and Settings
(categories and limits). The "Add expense" button stays on every page. The old Board, Days and Spending pages are
replaced by Home, Checklist and Expenses → Analytics.

## Visual design: "Playground" (owner-chosen)

Replaces "Caspian".
- **Palette**: page `#EEF0F5` (cool mist), ink `#18202B`, deep teal `#0E3B43` (money, primary actions), butter
  `#FFD95C` (checklist), blush `#F6B8C4` (bills), lilac `#C9BFFF` (goals), mint `#BDEBD8` (spending, positive change),
  white tiles. Pomegranate `#B4233C` stays for over-limit and negatives. Charts use deeper tones of the same hues.
  Text on every tile colour must pass WCAG AA; `check-contrast.ts` is updated to the new surfaces.
- **Type**: Bricolage Grotesque, chunky weights for headings and numbers, if it passes `check-font.ts` (every
  Azerbaijani letter, tabular figures). If not, the builder picks another characterful grotesk that does, and says why.
  Tabular figures on every amount.
- **Layout**: big rounded tiles (radius about 26–30 px) in a two-column grid on Home, each module in its own colour.
  No grey drop shadows, no all-caps labels.
- **Motion**: kept from the first design: numbers roll when the currency changes, checks draw when ticked, list items
  animate in and out, sheets slide up. All off under `prefers-reduced-motion`. The woven carpet bars are retired
  (my call: direction A has plain rounded bars).
- **Copy**: sentence case, plain verbs, one name per action through its flow, empty states that say what to do.
- The mockups the owner saw are in `.superpowers/brainstorm/` (visual-direction, dashboard, analytics).

## Verification

- Every phase keeps `npm run typecheck`, `npm test` and `npm run e2e` green; e2e covers each new page on all three
  projects (chromium, reduced motion, webkit).
- The contract test passes, and adding a dummy module in a test registers its route, nav entry and tile with no other
  edits.
- Template rules have unit tests: schedules (including day 31 and leap years), switching on starts tomorrow, past
  periods never back-filled, edits don't change existing lists, idempotent creation.
- Screens are critiqued from phone-sized screenshots against the mockups; `check-contrast.ts` and `check-font.ts` pass.

## Left to the builder

- Final names and exact shapes in the contract; how tiles load (one Home call is the requirement, the internals are
  free).
- The chart approach (hand-drawn SVG or a small library), as long as charts follow the palette, use tabular figures,
  have text alternatives and respect reduced motion.
- The markdown renderer (safe by default, small).
- Table layouts and migration steps, within the rules above.
- Icons for the nav and tiles.
