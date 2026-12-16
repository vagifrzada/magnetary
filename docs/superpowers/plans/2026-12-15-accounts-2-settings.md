# Accounts phase 2: profile and settings

**Spec:** `docs/superpowers/specs/2026-12-15-accounts-design.md` (Phase 2). Built in three parallel lanes in one
working tree, no commits, no per-task reviews (owner's rule). Lane A and B run server tests on their own database
(`TEST_DATABASE_URL=postgres://magnetary:magnetary@127.0.0.1:5433/magnetary_test_a` and `…_test_b`).

## Contracts (already written, do not change their shape without a ledger line)

- `shared/src/settings.ts`: `UserSettings { currency, theme, timeZone: string | null, weather: WeatherPlace | null,
  home: { hidden, order } }`, `DEFAULT_SETTINGS`, `SettingsPatch` (strict, top-level keys replaced whole),
  `readSettings(data)` (lenient: a bad or missing key falls back to its default), `SettingsView { settings, timeZone,
  defaults: { timeZone, weatherPlace } }`, `WeatherPlace { name, latitude, longitude, timeZone }`, `isTimeZone`.
- `shared/src/auth.ts`: `MeView = { user } & SettingsView`; `ProfilePatch { name?, email? }` (at least one);
  `PasswordChange { current, next }`; `SessionView { id, device, createdAt, lastUsedAt, current }`, `SessionsView`.
- `shared/src/modules/weather/places.ts`: `PlacesQuery { q }` (2–100), `PlaceOption = WeatherPlace & { label }`,
  `PlacesView { places }`.
- `server/src/modules/types.ts`: `TileContext = { today, currency, scope, settings: UserSettings, timeZone }`.

## Error codes

| Code | Status | When |
|---|---|---|
| `email_taken` | 409 | profile email another user has |
| `wrong_password` | 400 | password change with a wrong current password (never 401: the web sends 401s to /login) |
| `too_many_attempts` | 429 | 5 wrong current passwords for one user in 15 minutes |
| `current_session` | 409 | `DELETE /api/account/sessions/:id` on the session making the request |
| `not_found` | 404 | another user's or an unknown session id |
| `weather_unavailable` | 502 | the geocoding call failed |

## Lane A: server core (auth, account, settings, zones, jobs, Home)

1. Migration `0022_sessions_devices`: `sessions.user_agent text` (null), `sessions.last_used_at timestamptz not null
   default now()`. Login, join and reset store `req.get('user-agent')` (cut to 300 characters).
2. `server/src/auth/settings.ts`: `loadSettings(db, userId): Promise<UserSettings>`, `saveSettings(db, userId,
   patch): Promise<UserSettings>` (top-level merge, upsert `user_settings`, `updated_at`), `settingsView(settings,
   env): SettingsView` (zone = `settings.timeZone ?? env.APP_TZ ?? 'Asia/Baku'`; defaults from `APP_TZ` and
   `WEATHER_PLACE || 'Baku'`).
3. `zonedClock(base: Clock, tz): Clock` in `server/src/clock.ts` (the base's `now()`, read in `tz`), and
   `Clock.minuteOfDay(): number` (minutes since midnight in the clock's zone) for the snapshot job.
4. `requireAuth` reads the user's chosen zone (left join `user_settings`) into `req.auth.timeZone: string | null`, and
   bumps `last_used_at` when it is over an hour old. `scopeOf` gives a zoned clock when the user has a zone;
   `userScope`/`forEachUser` do the same per user.
5. `/api/auth/me` answers `{ user, ...settingsView }`. `/api/account`: `PATCH /profile`, `POST /password` (204, ends
   every other session), `GET /sessions` (newest first; `device` from `server/src/auth/device.ts`
   `deviceLabel(userAgent)`: "Chrome on macOS", "Safari on iPhone", … "Unknown device"), `DELETE /sessions/:id` (204),
   `DELETE /sessions` (all but this one, 204), `GET /settings` and `PATCH /settings` (`SettingsView`).
6. Home: `loadTiles` skips the providers of `settings.home.hidden` (absent from `tiles`); the context carries
   `settings` and `timeZone`; `home-clock` answers `ctx.timeZone`.
7. Jobs per user zone: checklist "ensure today" and expenses "ensure this month" every 15 minutes (`*/15 * * * *`,
   and at start), each user's period by their own clock. Net worth snapshot every 5 minutes: a user whose clock reads
   23:55 or later and who has no snapshot for their today gets one (the start run keeps today's behavior).
8. Tests: fix what breaks. New, focused: `server/test/account.test.ts` (email change and `email_taken`; password
   wrong/right, other session ended, this one kept; sessions list and `current`; another user's session id → 404;
   settings merge, a bad zone or an unknown tile → 400; `/me` carries settings; a user in `America/New_York` gets a
   different `today` from Home than a Baku user at the same moment), `shared/test/settings.test.ts` (`readSettings`
   leniency), and one snapshot-timing case in `money-jobs.test.ts`.

## Lane B: weather city

1. `server/src/modules/weather/geocoding.ts`: `searchPlaces(fetchImpl, q): Promise<PlaceOption[]>` from
   `https://geocoding-api.open-meteo.com/v1/search?name=<q>&count=8&language=en&format=json`. A reply without
   `results` is `[]`; an item with a bad zone or coordinates is skipped; the label joins name, admin1 and country
   without repeats. Record one real reply for "Baku" as a fixture (`server/test/fixtures/`), the only live call.
2. Weather gets a `router`: `GET /api/weather/places?q=` → `PlacesView`, 502 `weather_unavailable` on failure.
3. The tile reads `ctx.settings.weather ?? the env place`. The forecast for a user's place asks Open-Meteo in the
   place's own zone. When nothing is stored for the user's place yet (just picked), the tile fetches and stores it
   once (a failure gives `weather: null`).
4. The 30-minute job refreshes every distinct place: the env default plus each active user's place (one failure is
   logged, the rest go on).
5. Tests: fix `weather.test.ts`; add geocoding parsing against the fixture, the tile using a user's place, and the
   job refreshing each distinct place once.

## Lane C: web

1. `web/src/lib/me.tsx`: `useMe()` stays; add `useSettings(): SettingsView` and `useSaveSettings()` (PATCH, then the
   router revalidator). `ME_FIXTURE` gains default settings.
2. `web/src/lib/today.ts` drops the hard-coded `Asia/Baku`: `setAppTimeZone(zone)` (the session gate sets it from
   `me.timeZone` before drawing), helpers renamed `zoneDate`, `zoneHour`, `msUntilMidnight`. A zone change reloads
   every query.
3. Currency and theme come from the settings and save to the server (theme keeps its localStorage copy for the first
   paint; the server's value overwrites it when `me` arrives). Once per browser and user
   (`magnetary.settingsSeeded.<userId>`), a non-default local currency or theme is sent up while the server still
   has the default.
4. Settings: Profile (name, email, password, signed-in devices with Log out and Log out everywhere else), Region
   (`/settings/region`, order 12: time zone search from `Intl.supportedValuesOf('timeZone')` with a Default option;
   weather city search through `/api/weather/places`, with Use default), Home (`/settings/home`, order 14: every tile
   with a switch, in a `ReorderList`).
5. Home sorts the tiles the user placed in their order, then the rest by their own `order`, and leaves hidden ones out.
6. Tests: fix what breaks; one Home test for hidden and order.
