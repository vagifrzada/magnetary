import { CHECKLIST_TILES } from './checklist';
import { CRYPTO_TILES } from './crypto';
import { EXPENSES_TILES } from './expenses';
import { GOALS_TILES } from './goals';
import { HOME_TILES } from './home';
import { MONEY_TILES } from './money';
import { QUOTES_TILES } from './quotes';
import { TRADING_TILES } from './trading';
import { WEATHER_TILES } from './weather';

export * from './checklist';
export * from './crypto';
export * from './expenses';
export * from './goals';
export * from './home';
export * from './llm';
export * from './money';
export * from './quotes';
export * from './trading';
export * from './weather';

export type TileId =
  | (typeof MONEY_TILES)[keyof typeof MONEY_TILES]
  | (typeof CRYPTO_TILES)[keyof typeof CRYPTO_TILES]
  | (typeof EXPENSES_TILES)[keyof typeof EXPENSES_TILES]
  | (typeof CHECKLIST_TILES)[keyof typeof CHECKLIST_TILES]
  | (typeof GOALS_TILES)[keyof typeof GOALS_TILES]
  | (typeof QUOTES_TILES)[keyof typeof QUOTES_TILES]
  | (typeof HOME_TILES)[keyof typeof HOME_TILES]
  | (typeof WEATHER_TILES)[keyof typeof WEATHER_TILES]
  | (typeof TRADING_TILES)[keyof typeof TRADING_TILES];

/** Every tile id a module provides; both registries are tested against it. */
export const TILE_IDS: readonly TileId[] = [
  ...Object.values(CHECKLIST_TILES),
  ...Object.values(MONEY_TILES),
  ...Object.values(CRYPTO_TILES),
  ...Object.values(EXPENSES_TILES),
  ...Object.values(GOALS_TILES),
  ...Object.values(QUOTES_TILES),
  ...Object.values(HOME_TILES),
  ...Object.values(WEATHER_TILES),
  ...Object.values(TRADING_TILES),
];
