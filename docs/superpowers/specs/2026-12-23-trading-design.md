# Trading: design

Date: 2026-12-23. Status: built the same day. The owner asked for a trading module to see "the profit I'm making, day by
day, calendar basically" for crypto futures, and to plan and build it without questions, so every choice below is ours.

## Why

The owner trades crypto futures and wants to know, honestly and at a glance, whether they are making money: today, this
month and over time. The calendar is the main screen.

## Goals

1. **Calendar.** A month of days, each green or red with its profit, a total per week and the month's total.
2. **Logging takes seconds.** Only the result is required besides the coin and the side; or one number for a whole day.
3. **Useful figures.** Win rate, profit factor, average win and loss, best and worst day, running total, biggest drop,
   results by coin, by side and by weekday, for a month, a year or all time.
4. **Discipline.** A monthly target and a daily loss limit that says stop, and a note per day on what happened.
5. **Home tile.** The month so far, today, and the month's days as small green and red squares.

## Non-goals

- **Exchange sync.** It needs the exchange's name and a stored API key, a secret the app has no safe place for yet. The
  natural next step once the owner names the exchange (read-only key, encrypted at rest).
- **Net worth.** Trading results are a journal: they never create a transaction and never change an account or net worth.
  Money taken out of the exchange is logged with Add income as before.
- Entry and exit prices and open positions on a result.
- Offline queueing: with offline mode on, a trading change fails at once with its own message.

## Approaches

1. **One table of results, a trade or a whole day (chosen).** One form, one list, and days logged either way add up.
2. Only one number per day. Fastest, but no win rate, coins or sides.
3. Import from the exchange. Best in the end, but blocked on the exchange and the key (above).

## Rules (the contract, tested in `src/server/src/modules/trading/stats.rs`)

- Amounts are in USD (USDT and USDC count as USD), kept as cents. **Net = result − fees.** Every figure uses net.
- **A result** is one row: a trade (coin and side, optionally margin and leverage) or a whole day (no coin, no side).
  A whole day counts as one result in the win rate, profit factor and averages, but not by coin or by side.
- A coin is stored as its base: `btcusdt`, `BTC/USDT:USDT` and `BTC-PERP` are all `BTC`.
- **Win** is net above zero, **loss** below; zero is neither. Win rate = wins / (wins + losses). Profit factor = sum of
  wins / sum of losses, null without a loss. Averages round half away from zero.
- **A day** is the sum of its results: green above zero, red below. Days without results are not trading days and break no
  run. A flat day ends a run.
- **Weeks** are the calendar's rows, Monday first, with only the month's own days in the total.
- **Biggest drop** = the largest fall of the running total from an earlier high (the start, zero, included), measured at
  the end of each day.
- **Return** = the month's net / the capital in the plan. It is only shown for a month, and only with a capital set.
- **Daily loss limit:** a day whose net is at or past minus the limit is marked.
- The day is the person's own today; a result can't be dated in the future (400 `future_date`).
- Totals are summed in USD and converted once, at today's rate, to the display currency (like wallets). A trade's own
  row stays in USD.

## API (`/api/trading`)

- `GET /months/:month?currency=`: the month in one answer (days, weeks, results, notes, summary, plan, usual coins).
- `GET /stats?kind=month|year|all&period=&currency=`
- `POST /trades`, `PATCH /trades/:id`, `DELETE /trades/:id` (creates are idempotent by id, as everywhere)
- `PUT /days/:date/note { body }`, `PUT /plan { capital, monthTarget, dayLossLimit }` (each may be null)

Tables (migration `0029`): `trades`, `trading_notes`, `trading_plans`, all per user.

## Screens

- `/trading` (`?month=`, `?day=`): the month's figures, the calendar with week totals, and the chosen day beside it (below it on a
  phone): its results, Add trade, the loss limit warning and the day's note. Plan opens the targets.
- `/trading/stats` (`?tab=year|all`, `?period=`): figures, running total, month by month, weekdays, coins, long and short.
- Trading was a More entry with a switch between its pages until 2026-12-28 (see Daily risk).

## Images on a result (added 2026-12-24)

- Asked for: images or screenshots on a trade, stored in RustFS, with Cloudflare R2 as a likely later home.
- Up to 10 per result (a trade or a whole day), PNG, JPEG or WebP, 10 MB each. Added in the result's form by pasting,
  dropping or choosing; shown small under the result and large on a tap.
- Sent the moment it is picked, before the result is saved (changed 2026-12-25; it was on Save at first), so Save is over at
  once and saves the result and its images together or not at all. The server deletes one that no result took within a day.
- Files pass through the API rather than going from the page to the bucket by signed addresses. The bucket stays private and
  unreachable from outside, one check decides whose a file is, and the page does the same whatever the storage is. The cost is
  that the server carries the bytes, which is nothing for a family's screenshots.
- One small S3 client (`rusty-s3` signs, the server's own HTTP client sends) instead of the AWS SDK.

## Position calculator (added 2026-12-25)

The page was redesigned on 2026-12-30: `2026-12-30-calculator-design.md`. The math below still holds.

- Asked for: the owner's own calculator (`~/Workspace/crypto/futures-calculator.html`) as a section of Trading. That page was
  the spec, so nothing was asked and its formulas were not touched.
- A third page, `/trading/calculator`, between the calendar and the stats. All the math is in the web app: it stores nothing
  and has to answer on every key press.
- Tied to the rest of Trading: the plan's capital is the balance unless one is typed, the plan's daily loss limit warns
  when this trade's loss would pass it, and the coins traded most are shortcuts.
- **Saved setups** are on the server, unlike in the original, which kept them in the browser: they are a record of real
  trades, so they belong in the backup. Only what was typed and the costs are stored, and the figures are worked out again.
  Log result opens the trade form with the setup's coin, side, margin and leverage. The setup stays until it is deleted.
- The last inputs and the settings (balance, fees, order types) stay on the device.
- Made compact the same day, at the owner's request, without the original's math section and with Reset at the top.
- Left out: the number format switch (the app writes 1,492.54 everywhere; a comma can still be typed) and the phone's bar
  with the size.

## Balance (added 2026-12-27)

- Asked for: the current balance in Trading, with the profit of the week, the month and the year.
- **Balance = where it starts + every result after fees.** It starts from the plan's capital until it is set by hand.
- **Set balance** takes what the exchange shows, in USD, and only moves the start (`trading_plans.balance_start_minor`,
  migration `0034`), so a deposit, a withdrawal or a fee that was never logged is never counted as profit. From then on
  the capital in the plan is only what the return is measured against.
- Considered: logging each deposit and withdrawal (a full history, but more typing, and small gaps stay), and nothing new
  (editing the capital, which would also change the return of past months). The owner chose Set balance.
- A result added, changed or deleted moves the balance whatever its date, also one dated before the balance was set.
- **Week, month and year** are the ones today is in, Monday first, whichever month the calendar shows.
- Shown in a teal card above the calendar (the month's own profit tile became white) and as a line on the Home tile. The
  calculator works from it unless a balance is typed there; zero or less counts as none.
- API: `balance` in `GET /months/:month`, and `PUT /balance { balance }`. Still apart from the accounts and net worth.

## Daily risk (added 2026-12-28)

- Asked for: the daily loss limit as a percentage (10% now), worked out from the balance and shown on the Trading page.
- **Limit = percent × the balance the day opens with**, rounded to the cent. The day's own results never move its limit, so
  a loss doesn't shrink it while trading, and each new day follows the balance.
- Past days are marked by their own opening balance. It is worked back from where the balance starts now, so after a deposit
  or a withdrawal (Set balance) older days are measured against a shifted balance; a full history would need them logged.
- A fixed amount still works: typing one clears the percent. No limit applies while the balance is unknown or not above zero.
- What is left today = the limit plus today's net, so a profit made today can be lost too, as the calculator already counted.
- Trading is a nav entry above Goals, with Calendar, Calculator, Stats and Plan under it. On a phone it takes the bottom bar's fourth
  place and Goals leads More.
