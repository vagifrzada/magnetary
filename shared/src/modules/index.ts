import { CRYPTO_TILES } from './crypto';
import { MONEY_TILES } from './money';

export * from './checklist';
export * from './crypto';
export * from './expenses';
export * from './goals';
export * from './home';
export * from './money';

/** Every tile id a module provides; both registries are tested against it. */
export const TILE_IDS: readonly string[] = [...Object.values(MONEY_TILES), ...Object.values(CRYPTO_TILES)];
