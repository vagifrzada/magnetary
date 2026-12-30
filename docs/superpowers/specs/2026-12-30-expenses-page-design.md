# The Expenses page, redesigned

2026-12-30. The owner found `/expenses` dull. They saw three clickable mocks (a repaint, the month as a picture, and a pile of
coins) and chose the month as a picture.

## Why it was dull

One number on a big teal card, white chips for the categories and identical rows with the amount far away on the right:
no color, and nothing that shows how the month went.

## Approaches

- **The month as a picture (chosen).** The days as bars, the categories in color beside the list. Says the most.
- **Repaint.** The old layout with colored category tiles. Quick, but it pushes the list down and says little more.
- **Coins.** Categories as coins sized by what they cost. The most playful, but amounts are hard to compare.

## What it does

- **Teal card**: the total (it rolls when a filter changes), the count, the month against the one before by the same day
  (the same words as Home and Analytics, hidden under a filter), and one bar a day with the weeks set apart.
- **Bars**: a tap keeps that day, another lets it go. With a category chosen, its share of every bar is lit. A day over
  twice the next dearest (rent) gets a cut bar with its amount on top, so it doesn't flatten the others.
- **Where it went**: a strip of all categories, then a row for each, biggest first, which filters the page. A category
  with a limit shows what is left of it, in the limit's own currency; left out while a day or a type is chosen, since a
  limit is for the whole month.
- **The list**: All | Everyday | Bills, then a white tile per day with the date in its margin and a badge in the category's
  color on each row.
- **Colors** follow a category's place in Settings, so they stay the same from month to month. There are seven tones; past
  seven categories they repeat, and the name always stands beside the color.

Every address (`?day=`, `?category=`, `?type=`, `?tx=`) works as before. Monthly bills, All bills, Analytics and the server
are unchanged.
