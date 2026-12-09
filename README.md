# Board

A private board for money and days, made for a phone. It answers four questions: how much do I have,
where does it go, how much can I still spend this month, and what am I doing today.

- Bank and cash accounts kept by hand, with Set balance when the real balance drifts.
- Expenses and income, each paid from an account, and transfers between accounts.
- Every amount in USD or AZN, switched at the top, using the Central Bank of Azerbaijan's daily rates.
- Category limits in USD or AZN, the month's bills as a checklist, and what is left to spend.
- A to-do list and a note for each day; unfinished to-dos carry over.
- Spending by category, month by month, and net worth over time.

It is an npm-workspaces monorepo: `shared/` (money and date helpers, schemas, API types), `server/`
(Express 5 API on PostgreSQL through Drizzle) and `web/` (React with Vite, Tailwind and Motion).

## Run it locally

You need Node.js 22 or newer and Docker.

```sh
npm i
npm run db:up                  # PostgreSQL 17 in Docker on 127.0.0.1:5433
cp .env.example .env
npm run hash-password -w server -- 'your password'
```

Put the printed hash into `.env` in single quotes, so its `$` signs stay as they are:
`BOARD_PASSWORD_HASH='$2b$12$...'`. Then:

```sh
npm run db:migrate -w server
npm run seed -w server         # the default categories and monthly bills
npm run dev                    # API on :4000, web on :5173
```

Open http://localhost:5173 and log in with your password. To try it at phone size, use the
browser's device toolbar.

### Settings

All settings live in `.env` (see `.env.example`). Variables already set in the shell win over the
file.

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | The app's database. |
| `TEST_DATABASE_URL` | The database the server tests use. |
| `E2E_DATABASE_URL` | The database `npm run e2e` empties and fills. Default `board_test_e2e` on localhost. |
| `BOARD_PASSWORD_HASH` | The bcrypt hash of your login password. |
| `APP_TZ` | The time zone that decides what "today" is. Default `Asia/Baku`. |
| `PORT` | The API port. Default `4000`. |
| `COOKIE_SECURE` | `true` behind HTTPS, `false` on localhost. |
| `BOARD_JOBS` | Set to `off` to skip the scheduled jobs: the daily rates sync from the Central Bank (10:15) and the net worth snapshot (23:55). The end-to-end run uses it so it never calls out to the internet. While the database has no rates at all (a first run that started offline), the sync is retried every 5 minutes until it works. |

### Passwords and sessions

A login lasts 90 days. Changing the password ends every session: put the new hash in
`BOARD_PASSWORD_HASH`, restart the server, and everybody (including you) logs in again with the new
password. Each session remembers a short fingerprint of the hash it was made under, and the server
rejects a session whose fingerprint no longer matches. The next login deletes those old sessions, so
putting an old hash back does not bring them to life.

To log everybody out without changing the password (a lost phone, say):

```sh
npm run revoke-sessions -w server   # empties the sessions table of DATABASE_URL
```

## Tests

```sh
npm test              # unit and API tests for shared, server and web
npm run typecheck
```

The server tests need the Docker database up (`npm run db:up`). They use `TEST_DATABASE_URL`, which
is created and migrated on first run.

### End-to-end on a phone

```sh
npm run db:up
npx playwright install chromium webkit   # once
npm run e2e
```

`npm run e2e` resets its own database (`board_test_e2e`, created if missing), stores fixed exchange
rates for today, builds the web app and starts it on port 5273 with the API on port 4100 and
`BOARD_JOBS=off`. It then runs the specs in `web/e2e/` on an iPhone 13 screen three times: Chromium,
Chromium with reduced motion, and WebKit. Both servers stop when the run ends.

The reset script empties every table, so it refuses any database whose name does not start with
`board_test` or whose host is not `localhost` or `127.0.0.1`. The run reads `E2E_DATABASE_URL` and never
`TEST_DATABASE_URL`, so the server tests' database stays untouched. To use another database, set it, for
example `E2E_DATABASE_URL=postgres://board:board@localhost:5433/board_test_mine npm run e2e`.

The run logs in with a test-only password. It saves a screenshot of every step to
`web/e2e/screenshots/<project>/`, which git ignores.

### Design checks

```sh
npx tsx web/scripts/check-contrast.ts   # text colours meet WCAG AA; no saffron text
npx tsx web/scripts/check-font.ts       # the font has the Azerbaijani letters and tabular figures
```

## What comes next

Crypto wallets (an address and a chain, holdings pulled from the chain, per-wallet ROI) arrive in
plan 2. Deploying to a server comes in plan 3.
