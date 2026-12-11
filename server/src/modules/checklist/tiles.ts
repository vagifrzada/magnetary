import { CHECKLIST_TILES, type GreetingTile, type NoteTile, type TodayTile } from '@board/shared';
import type { TileProvider } from '../types';
import { dayFor } from './service';

/** The first lines of a note shown on its tile. */
const EXCERPT_LINES = 3;
const EXCERPT_CHARS = 160;

/**
 * The first three non-empty lines of a note, trimmed and joined with a newline, cut to 160 characters at the last
 * space (and ended with …) when longer. `more` is true when anything was left out.
 */
export function noteExcerpt(body: string): { excerpt: string; more: boolean } {
  const lines = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const joined = lines.slice(0, EXCERPT_LINES).join('\n');
  const leftOut = lines.length > EXCERPT_LINES;
  if (joined.length <= EXCERPT_CHARS) return { excerpt: joined, more: leftOut };
  // One character past the limit, so a space right at the limit ends the cut there.
  const head = joined.slice(0, EXCERPT_CHARS + 1);
  const space = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'));
  return { excerpt: `${joined.slice(0, space > 0 ? space : EXCERPT_CHARS).trimEnd()}…`, more: true };
}

const greetingTile: TileProvider<GreetingTile> = {
  id: CHECKLIST_TILES.greeting,
  async load({ db }, { today }) {
    const { items } = await dayFor(db, today, today);
    return { date: today, open: items.filter((item) => !item.done).length, total: items.length };
  },
};

const todayTile: TileProvider<TodayTile> = {
  id: CHECKLIST_TILES.today,
  async load({ db }, { today }) {
    const { items } = await dayFor(db, today, today);
    return { date: today, items };
  },
};

const noteTile: TileProvider<NoteTile> = {
  id: CHECKLIST_TILES.note,
  async load({ db }, { today }) {
    const { note } = await dayFor(db, today, today);
    return { date: today, ...noteExcerpt(note) };
  },
};

export const CHECKLIST_TILE_PROVIDERS: readonly TileProvider[] = [greetingTile, todayTile, noteTile];
