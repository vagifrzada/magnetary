# Trading with the assistant: screenshot to calculator, and reviews

2026-12-29. Asked for by the owner, who approved the outline with two changes: they type the ticker themselves, and the
review is its own page under Trading, for a day, a week, a month or a year.

## Why

- Sizing a trade means copying entry, stop and target off a chart by hand, right when speed matters.
- The notes on trades hold lessons (waiting for confirmation, trading against the trend) that nobody adds up.

## Screenshot to calculator

- Paste, drop or choose a chart on `/trading/calculator`. It fills in long or short, the entry, the stop and the target
  (all as prices); the page sizes the position as always. The coin, the money to lose and the leverage are never touched.
- A price whose label is not in the picture is never guessed. Its field is emptied, so a price of the last trade can't
  slip into this one, and the page says what to type. With no price at all nothing changes.
- The side follows the prices (a stop under the entry is a long), whatever the model says. A target on the wrong side of
  the entry is dropped. Several targets: the nearest is filled in, the others are one tap away.
- The picture is shown beside what was read, to check it. It is not stored.

## Review

- `/trading/review`: Day | Week | Month | Year (`?tab=`, `?period=`, the month by default) with the period switcher.
- The period's figures, then what works, what to fix (each point with its likely reason and the trades it comes
  from) and at most three rules to follow.
- **The app counts, the model explains.** Every figure is worked out by the server, each point's profit from the trades
  it names. The model is told to write no amounts. A point that names no real trade is dropped.
- It reads results, trade notes and day notes, not the images. Under 20 results it must call patterns early signs, and
  the page says so too.
- Made only on a tap (each one uses the monthly limit), stored one per period, and made again on a tap. When the
  results, the notes or the language changed since, the page says so.
- At most the latest 500 results of a period are sent; the figures still count all of them.

## Approaches

1. **One model for both, through the existing `scoped_llm`** (chosen): one key, one switch, one limit.
2. A separate OCR service for the prices: a second key and a second company that gets the data. Tested on the owner's
   own charts on 2026-12-29, `deepseek-flash` read every price right in about 2 seconds and gave none where the price
   scale was cropped off, so it isn't needed.
3. A chat about the trades: more to build and to type, and nothing to come back to.

## Not in this

Reading the images in a review, automatic reviews, reading the ticker, logging a trade from a screenshot.
