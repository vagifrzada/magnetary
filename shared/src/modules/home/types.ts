import type { DisplayCurrency } from '../../money';

/** One tile's answer: its data, or the error code that kept it from loading (the other tiles are unaffected). */
export type TileResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export type HomeView = {
  today: string;
  currency: DisplayCurrency;
  /** By tile id; only tiles of registered modules appear. */
  tiles: Record<string, TileResult>;
};
