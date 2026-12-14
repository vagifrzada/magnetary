# Personal Board: Budget + Daily Checklist: Design

Status: approved by the owner on 2026-12-08. Implementation plan: `docs/superpowers/plans/2026-12-08-budget-tracker.md`.

## Context: intent and why

The owner wants one **personal board**: a private place to keep their budget under control and plan each day.
Today the money is spread across manually tracked bank accounts (Kapital Bank and others), cash, and several
Solana and EVM wallets. Income is in USD, and spending is mostly in AZN. Nothing shows the whole picture, and
daily to-dos and monthly bills live nowhere in particular (monthly subscriptions sit in
`~/Workspace/vault/Main/personal/subscription-list.md`).

The board answers:
1. **How much do I have?** Net worth across accounts and wallets, in USD or AZN.
2. **Where does it go?** Every expense in a category, paid from a chosen account.
3. **How much can I still spend?** Category limits, this month's bills checklist, and what's left.
4. **What am I doing today?** The day's checklist and a note.

## Goals (owner-stated)
- **Manual accounts**: create bank and cash accounts by hand and set their balance by hand. No real bank connection.
- **Expenses and payments** record the **source account** they're paid from.
- **Crypto wallets**: give an address and a chain, and the app pulls holdings from the chain and shows their value.
- **Currency selector at the top** of the app: every amount shows in the chosen currency (USD or AZN).
- **Category limits** set in USD or AZN, chosen per category.
- **Spending by category**, with trends. **Net worth** over time. **Per-wallet ROI** in a crypto section.
- **Daily notes**: a to-do checklist for the day ("what I'm going to do today") plus a note.
- **Monthly expenses as a checklist**: each month's bills appear as a list you tick off when paid.

## Non-goals (v1)
- Any real bank connection or statement import. Tracking starts fresh on launch day.
- Matching wallet transfers to bank entries automatically (review inbox). The owner chose the **simple** model (below).
- Exchanges, DeFi, staking and NFTs (plain tokens only). Per-token cost basis. Yearly income cap.
- Offline entry, multiple users, push notifications, a native app.
- Telegram quick-entry bot. That's **phase 2**.

## Anti-goals
- Adding an expense or ticking a to-do takes long enough on the phone that the owner stops using it.
- Balances quietly drift from reality.
- Money moved between crypto and bank counted as spending or income.
- The app ever asks for a private key or seed phrase.
- Data reachable without logging in.

## Constraints
- **TypeScript on both the server and the web app (owner's explicit choice for this project, overriding the global JS rule); single-quoted strings everywhere.**
- Single user. Self-hosted on one of the owner's Contabo VPS hosts (rootless Docker, behind a Cloudflare Tunnel).
  The owner runs or approves every prod step.
- Free tiers of external data APIs where possible.

## Approaches considered
| | Approach | Verdict |
|---|---|---|
| **A** | **Web app installable on the phone, on the owner's VPS** | **Chosen** (owner) |
| B | A plus a Telegram bot from the start | Phase 2 (owner) |
| C | Runs only on the Mac | Ruled out: no phone entry |
| D | Native mobile app | Ruled out: heavy to build |

Stack options:
| | Stack | Verdict |
|---|---|---|
| A1 | A single Next.js app + SQLite, with jobs running inside it | Proposed first, then replaced by the owner's choice |
| A2 | NestJS API + Next.js + Postgres | Not chosen: too heavy for one user |
| **A3** | **Express (Node.js, TypeScript) + PostgreSQL + React SPA** | **Chosen (owner)** |

## Functional design

### Currency selector
- A switch in the top bar: **USD / AZN**. Every total, balance, limit and chart converts to the chosen currency, and the choice is remembered.
- Every row keeps its original currency. Conversion uses the official **CBAR** daily rate for the row's date
  (the current rate for live balances). They're fetched through **valyuta.com**, which passes on CBAR's rate and works from
  servers abroad. **cbar.az resets connections from outside Azerbaijan**, and the VPS is in France (see the
  landed-cost-az skill). CBAR's own XML is the fallback, which works from the Mac.

### Accounts
- **Manual** (`bank`, `cash`): name, currency, and an opening balance. You can create as many as you want.
- **Set balance**: type the real number, and the app records the difference as a correction in the system category
  **Unrecorded**, so the history still adds up (my call).
- **Crypto wallet**: address + chain (Solana or Ethereum for now; other EVM chains can be added later), plus a label. Its balance always comes from the chain.

### Transactions
- Quick add: amount → category (recent ones first) → **paid from** (account; remembers the last one used) → save.
  Optional fields: note, date, "paid in another currency" (stores the original amount and currency, my call).
- Kinds: `expense`, `income`, `transfer` (between two manual accounts), `correction`.
- **Crypto ↔ bank, simple model (owner):** wallets are for viewing only. Cash-out money arriving in a bank account is
  entered as **"From crypto"**, and money sent from the bank to crypto as **"To crypto"**. Both are external
  transfers and never count as income or spending.
  Crypto income can be entered by hand against a wallet so it shows in reports, but it never changes the wallet balance (the chain is the source of truth).
- Wallet activity never counts toward spending or limits.

### Categories and limits
- Default categories (my call, editable): Groceries, Eating out, Transport, Housing & utilities, Subscriptions,
  Health, Shopping, Entertainment, Travel, Gifts, Fees & taxes, Other. Income: Salary, Business, Crypto income,
  Other income. System: Unrecorded.
- Optional **monthly limit for each category, in USD or AZN** (owner). Warnings at 80% and 100% (my call).

### Monthly bills checklist (owner)
- Recurring bills: name, amount, currency, category, default account, cadence (monthly or yearly), due day.
- Each month the app builds **this month's checklist** from them. Yearly bills appear in the month they're due.
- **Ticking a bill** opens a short confirm with the amount and account already filled in. Saving creates the expense.
  Unticking deletes that expense.
- Unpaid bills feed the "coming up" list and **left to spend**:
  `Σ over limited categories (limit − spent − unpaid bills still due this month)`. Negative amounts count, so overspending is never hidden.
- Initial bills come from `subscription-list.md` (my proposal): Claude $100/mo, Spotify $7.50/mo, plus yearly domains and VPS
  (the owner fills in their amounts).

### Daily board (owner)
- Each day has a **checklist** (add, tick, reorder, delete) and a free-text **note**.
- **Unfinished items carry over** to the next day, tagged "from Dec 7" (my call), so nothing gets lost.
- Browse past days by date.

### Crypto section
- Wallet list: label, chain, value in the selected currency, per-wallet ROI ($ and %), last synced. Clicking a wallet opens its token holdings.
- Data: **Helius** for Solana (its own API key, separate from chimpit.fun's), an EVM provider (Alchemy preferred; builder verifies
  free tier and chains), and **DefiLlama** for current and historical prices. Builder verifies all of them against current docs.
- **Per-wallet ROI**: `net_in = Σ USD in at arrival − Σ USD out at departure`; `ROI $ = current value − net_in`;
  `ROI % = ROI $ / Σ USD in`. Gas is not counted as out: it already lowers the balance, so it shows as a loss through
  the value. A transfer between two tracked wallets counts as out of one and in to the other at the same price, so the
  sender keeps its gain and the receiver gets a real cost basis. (Changed from the first draft, which counted gas as out
  and ignored transfers between tracked wallets; approved 2026-12-11.)
- Spam filter: tokens with no price are hidden, and you can hide or unhide tokens by hand.
- Sync every 6 hours plus a Refresh button. The first sync loads the full history, slowly enough to stay inside free limits, and resumes if interrupted.

### Net worth
- A daily snapshot of total, bank + cash, and crypto. The dashboard shows a line chart and the change this month.

### Screens
1. **Board (home)**: currency switch, net worth, **today's checklist and note**, **this month's bills checklist**,
   category limit bars, and left to spend. The "+ Add expense" button is always visible.
```
[USD ▾]                                   Mon, Dec 8
Net worth $12,430 ▲3.1%     Banks $4,200 · Crypto $8,230
── Today ───────────────────────────────────────────
[x] Call supplier
[ ] Renew domain            ← from Dec 7
[ ] Gym
Note: …
── December bills ── 1 of 4 paid ───────────────────
[x] Claude      100 USD    Kapital USD
[ ] Spotify     7.50 USD   due Dec 12
[ ] Rent        900 AZN    due Dec 15
── Limits ──────────────────────────────────────────
Groceries  420/500 AZN ████████░░ 84% ⚠
Left to spend until Dec 31: $376
                                    [ + Add expense ]
```
2. **Transactions**: list with filters (month, account, category, kind), edit and delete.
3. **Spending**: monthly breakdown by category and trends.
4. **Accounts**: manual accounts (Set balance) and **Crypto** (wallets, holdings, ROI).
5. **Days**: past daily checklists and notes.
6. **Settings**: categories and limits, recurring bills.

## Visual design: "Caspian" (owner-chosen)
The owner asked for it to be beautiful and animated. The direction is rooted in Baku and the Caspian, not a stock dashboard template.
- **Palette**: Caspian `#0E3B43` (net worth band, primary actions), sea glass `#DCEBE8` (page background),
  pomegranate `#B4233C` (over the limit, negatives), saffron `#E0A526` (the 80% warning), ink `#14212B` (text).
  Surfaces and tints are derived from these. The builder checks contrast (WCAG AA) for text on every surface.
- **Type**: one sturdy grotesk that has **every Azerbaijani letter** (ə ğ ı ş ç ö ü). Builder: verify coverage
  before choosing, and don't default to Inter or Roboto. Tabular figures for every amount, and the net worth number large.
- **Signature element (the one bold thing)**: category limit bars are drawn as a **woven carpet-row pattern**
  (◆◇ motif). They fill in teal, turn saffron at 80% and pomegranate at 100%. When the board first opens in a session the
  bars **knit in row by row** once. That's the only animation that plays on load.
- **Animation in response to actions** (Motion): switching USD ↔ AZN rolls every number to its new value
  like an odometer. Ticking a to-do or bill draws the check and the row settles. Adding or removing list items
  animates in and out (AnimatePresence). Reordering to-dos animates into place (layout animation). Quick add slides up as a
  bottom sheet. Fully disabled under `prefers-reduced-motion`.
- **Restraint**: no fade-up on every section, no identical card grid with gray shadows, no all-caps labels.
  The net worth band and the woven bars carry the identity, and everything else stays quiet.
- **Copy**: sentence case and plain verbs that keep the same name through each flow ("Add expense" → "Expense added",
  "Set balance", "Mark paid"). Empty states tell you what to do ("No to-dos yet. Add the first one for today.").
- Implementation follows the frontend-design skill, critiquing screenshots of the real screens on a phone-sized viewport.

## Technical shape
Owner's choices: **PostgreSQL**, a **simple Express server in Node.js + TypeScript**, and a **React** frontend.
TypeScript for the server is the owner's explicit choice for this project and overrides their global "JavaScript only" rule here.

My calls inside that:
- **One repo with npm workspaces**: `server/` (Express API), `web/` (React + Vite SPA), and `shared/` (zod schemas and
  types used by both, so the API and the UI agree on shapes). Zod and TanStack Query, as the owner already uses in chimpit.fun.
- **ORM: Drizzle** (light, TypeScript-first, SQL-like, migrations through drizzle-kit). TypeORM, used in chimpit, is heavier than a small Express app needs.
- **Money** is stored as integer minor units (`bigint`), and crypto amounts as `numeric` plus decimals.
- **Background jobs** run inside the Express process (node-cron): wallet sync (6 h), prices, CBAR rates (daily),
  the net worth snapshot (daily). There is no separate worker. The monthly bills checklist is computed when requested, not by a job.
- **One app container**: in production Express serves the API under `/api` and also the built React files.
  Docker Compose runs `app` + `postgres` (with a volume). A nightly `pg_dump`, with the off-host target approved by the owner.
- **Auth**: single-user login (argon2/bcrypt hash), an httpOnly secure session cookie with sessions kept in Postgres,
  behind the Cloudflare Tunnel.
- **Frontend**: React + Vite in **TypeScript** (owner), Tailwind, **Motion** for animations (`motion` package, `import { motion } from 'motion/react'`,
  the successor to the framer-motion that chimpit uses), and a chart library (builder's call). Mobile-first and
  installable on the phone (manifest + service worker). Respects `prefers-reduced-motion`.
- The host and subdomain are picked by the owner at deploy time.

## Build order
1. Foundation: repo, schema, login, currency switch + CBAR rates, manual accounts with Set balance, categories,
   transactions, quick add with "paid from", transfers, From/To crypto.
2. Daily board: checklist, note, carry-over, past days.
3. Monthly bills checklist, category limits (USD or AZN), left to spend, home board.
4. Spending screen and net worth snapshots and chart.
5. Crypto: wallets (address + chain), sync, prices, holdings, per-wallet ROI, spam filter.
6. Install-on-phone polish, then deploy (the owner runs or approves each prod step).
7. Phase 2: Telegram quick-entry bot.

## Left to the builder
EVM provider and chain list, exact job intervals, chart library, UI components, migration setup,
how Refresh reports progress.

## Verification
- Unit tests (Vitest, TDD) for: account balance, Set-balance correction, currency conversion at the row's date,
  left to spend (with unpaid bills and negatives), bills checklist generation (monthly and yearly), tick and untick
  creating and deleting the expense, to-do carry-over, From/To crypto excluded from income and spending,
  and per-wallet ROI (gas, transfers between tracked wallets).
- Chain and price clients tested against recorded fixtures, with no live calls in tests.
- Manual end-to-end check (`npm run dev` on a phone-sized viewport): create Kapital and Cash accounts, set a balance,
  add expenses paid from each, switch USD/AZN at the top and check the totals, set a limit in USD and another in AZN,
  tick a bill, add today's to-dos and leave one open, then check it carries over to the next day. Add one real Solana and one
  Ethereum public address and compare holdings and value with an explorer.
- Playwright smoke test of quick add and ticking a to-do on a mobile viewport.
