import { CHECKLIST_TILES } from './checklist';
import { CRYPTO_TILES } from './crypto';
import { EXPENSES_TILES } from './expenses';
import { GOALS_TILES } from './goals';
import { MONEY_TILES } from './money';

export * from './checklist';
export * from './crypto';
export * from './expenses';
export * from './goals';
export * from './home';
export * from './money';

export type TileId =
  | (typeof MONEY_TILES)[keyof typeof MONEY_TILES]
  | (typeof CRYPTO_TILES)[keyof typeof CRYPTO_TILES]
  | (typeof EXPENSES_TILES)[keyof typeof EXPENSES_TILES]
  | (typeof CHECKLIST_TILES)[keyof typeof CHECKLIST_TILES]
  | (typeof GOALS_TILES)[keyof typeof GOALS_TILES];

/** Every tile id a module provides; both registries are tested against it. */
export const TILE_IDS: readonly TileId[] = [
  ...Object.values(CHECKLIST_TILES),
  ...Object.values(MONEY_TILES),
  ...Object.values(CRYPTO_TILES),
  ...Object.values(EXPENSES_TILES),
  ...Object.values(GOALS_TILES),
];
