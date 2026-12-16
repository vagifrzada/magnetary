import { CHECKLIST_TILES, type GreetingTile, noteExcerpt, type NoteTile, type TodayTile } from '@magnetary/shared';
import type { TileProvider } from '../types';
import { dayFor } from './service';

const greetingTile: TileProvider<GreetingTile> = {
  id: CHECKLIST_TILES.greeting,
  async load(_deps, { today, scope }) {
    const { items } = await dayFor(scope, today, today);
    return { date: today, open: items.filter((item) => !item.done).length, total: items.length };
  },
};

const todayTile: TileProvider<TodayTile> = {
  id: CHECKLIST_TILES.today,
  async load(_deps, { today, scope }) {
    const { items } = await dayFor(scope, today, today);
    return { date: today, items };
  },
};

const noteTile: TileProvider<NoteTile> = {
  id: CHECKLIST_TILES.note,
  async load(_deps, { today, scope }) {
    const { note } = await dayFor(scope, today, today);
    return { date: today, ...noteExcerpt(note) };
  },
};

export const CHECKLIST_TILE_PROVIDERS: readonly TileProvider[] = [greetingTile, todayTile, noteTile];
