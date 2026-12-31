# Position calculator, redesigned

2026-12-30. The owner found the calculator messy. Three first mocks were turned down as not clean enough; the fourth was
approved ("look clean, let's build this one"). Mocks: `.superpowers/mocks/calculator-2.html` (not in git).

## What the owner asked

- Copy the entry, stop loss and take profit prices.
- "Money you can lose" becomes "Amount you’re risking".
- The ticker: search, or create one.
- No Targets in R block.
- Much cleaner.

## The design

- Two tiles: what is typed (white) and the order (teal: position size, margin, quantity, Save setup). Under them the saved
  setups, one line each: name and day, loss, profit, Log result. A tap on the name loads it.
- Five lines: amount, leverage, entry price, stop loss, take profit.
- No unit switches. A value shows in every form it has, each one a field. The one typed is filled gray, the rest follow.
- Color says one thing on the white tile: mint for long, blush for short.
- A warning sits on the line it is about, never in a box of its own.
- One take profit, as before.
- Read a chart is a button beside the title; a chart can still be pasted or dropped anywhere on the page.

## Kept in the settings

`tickers`: the ones added by hand, newest first, at most 200. Coins with logged trades are listed without it.

## Changed on 2026-12-31

The owner found the page boring. What is on it did not change, only how it looks, and two things were added:

- A tile per value in place of lines: amount butter, leverage lilac, entry white, stop loss blush, take profit mint, each
  with a large figure. The order is a teal ticket with a tear-off stub for Save setup. So color now also tells the values
  apart, and a warning sits on white inside its tile.
- While a chart is read, the screenshot shows with a beam sweeping over it and "Parsing the chart…". It stays there
  afterwards to check the prices against, until Hide or another trade.
- The amount at risk starts as the plan's daily loss limit, each time the page opens and after Reset.
