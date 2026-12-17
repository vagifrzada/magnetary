import { HOME_TILES, type ClockTile } from '@magnetary/shared';
import type { TileProvider } from '../types';

/**
 * The big clock ticks in the browser, so its only data is the zone to read the time in: the user's own, else `APP_TZ`
 * (Baku by default).
 * It lives in the home module because the clock belongs to no other module's data, only to the dashboard.
 */
export const clockTile: TileProvider<ClockTile> = {
  id: HOME_TILES.clock,
  async load(_deps, { timeZone }) {
    return { timeZone };
  },
};
