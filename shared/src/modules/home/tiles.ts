export const HOME_TILES = { clock: 'home-clock' } as const;

/** The big clock tile: the time zone the app runs in (`APP_TZ`), so the clock and the dates agree. */
export type ClockTile = { timeZone: string };
