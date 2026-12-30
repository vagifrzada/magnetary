# Magnetary on the iPhone

2026-12-30. Status: approved by the owner on 2026-12-30 (the laptop is the server; a VPS may come later). Built the same day; the setup on the owner's
iPhone is still to do.

## What the owner asked

- See and check the data on an iPhone.
- As private as possible, and no VPS: the app stays hosted on the Mac.
- The phone works on its own while the laptop is off or away, and syncs when the laptop is back.
- Trading is done on the Mac only. On the phone it is for looking.

## Approaches

| Approach | For | Against |
| --- | --- | --- |
| **Home Screen web app + the offline mode we have (recommended)** | Same screens, no store, no fee, updates by itself | Syncs only while it is open |
| iPhone app (Tauri) with the same offline mode | Could sync a little in the background | $99 a year or a new signing every 7 days; the same screens |
| VPS or a cloud relay | Always reachable | The data leaves home, which the owner doesn't want |

A Telegram or Discord bot was ruled out: it can't work offline and the data would pass through their servers.

## The design

**The Mac stays the only server.** The phone holds a copy and a queue of changes. There is no second database.

**Reaching it.** Tailscale on the Mac and the iPhone. `tailscale serve --bg 7887` gives a private HTTPS address that only
the owner's devices can open; Funnel, its public version, stays off. iOS needs that HTTPS to keep an app offline. Docker
goes on listening on 127.0.0.1 only. The Mac is given a plain name in Tailscale first, as the names in HTTPS
certificates are public (the name only, never the data).

**What gets built**

1. **An app on the Home Screen.** A web manifest and icons: full screen, its own name and icon.
2. **Opens with the Mac off.** A service worker keeps the app's own files on the phone and opens from them. A new version
   is fetched in the background and used the next time the app opens. It never touches `/api`.
3. **Offline mode on in the browser, off in the Mac app.** The Mac app sits beside the server and doesn't need it.
4. **A time limit on requests.** 2 seconds for the check at opening (4 on a phone with nothing saved yet), 10 for ordinary requests, none for uploads and the
   assistant. A sleeping Mac then means offline, not a hanging screen. Coming back to the app checks again at once.
5. **Loading ahead.** After each sync, at most every 15 minutes, the phone fetches Home, this month and the last two
   (spending, bills, analytics), accounts, categories and tags, goals, wallets, trading's calendar and stats, and the
   to-dos from yesterday to 14 days ahead. Trades' images are not fetched.
6. **A new day while away.** Home's data is kept by date, so tomorrow it would be empty. Offline it shows the last one,
   marked with when it was synced.
7. **Late changes land on the right day (server).**
   - A bill paid offline keeps the day it was paid, not the day it synced.
   - Ticking a template's to-do on a day the Mac slept through is refused today, as past days are never filled. A change
     to such a day, up to 30 days back, will store that day's list first. Only a change does this, never a read.
8. **A pass over the phone layout**, page by page, since only the Mac app has been used since 2026-12-19.

**Works offline:** expenses, income and transfers, categories and tags; to-dos and day notes; goals; paying and removing
bills, one-off bills and month notes. **View only:** trading, accounts, wallets, templates, settings.

## Limits

- iOS doesn't let web apps sync in the background: open the app once when back home.
- Until then new changes are only on the phone. Removing the app's icon or logging out loses them.
- Totals, charts, exchange rates and crypto prices are the Mac's work, so they stay as of the last sync.
- The time of day in "When you tick" is the time of the sync for ticks made offline.
- A one-off to-do left undone carries over to the next day only after a sync.
- A login lasts 90 days on the phone. Queued changes wait for the next login.
- The copy on the phone is protected by the phone's own passcode and encryption, not by a second lock.

## Not in this

VPS, push notifications, widgets, logging trades on the phone, a bot, access for family.

## How it is checked

- The tests the changes touch, plus one server test each for the bill's date and the late to-do.
- By hand, which offline mode never had: on the iPhone, stop the server container, add an expense, tick a to-do, write a
  note, reopen the app, start the server, and see each arrive once. This uses a test account, not the owner's data.
- `make backup` first.

## The owner's part

Install Tailscale on the Mac and the iPhone, log in to both with one account, turn on HTTPS in its settings, then open the
address in Safari and choose Add to Home Screen.
