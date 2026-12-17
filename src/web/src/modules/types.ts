import type { DisplayCurrency } from '@magnetary/shared';
import type { ComponentType, ReactNode } from 'react';
import type { RouteObject } from 'react-router';

export type NavIcon = (props: { className?: string }) => ReactNode;
/** A page inside a nav entry, listed under it in the desktop sidebar. `to` may carry a query (`/expenses?tab=analytics`). */
export type NavChild = { label: string; to: string };
export type NavEntry = { label: string; to: string; order: number; icon: NavIcon; children?: NavChild[] };
/** `icon` draws the entry in the desktop sidebar (alone when it is collapsed). */
export type MoreEntry = { label: string; to: string; order: number; icon?: NavIcon };
/** A card on the Settings hub that opens its own page (`/settings/<section>`). */
export type SettingsSection = {
  id: string;
  label: string;
  /** One line under the label. */
  description: string;
  to: string;
  order: number;
  icon: NavIcon;
};
/**
 * `wide` spans two columns, `half` one, `tall` one column and two rows. `hero` is wide and, on a desktop, takes the top
 * right corner two rows tall, so the first two wide tiles stack beside it (net worth beside the greeting and the quote).
 * `panel` is wide, and on a desktop two rows tall (the weather).
 */
export type TileSize = 'wide' | 'half' | 'tall' | 'hero' | 'panel';
export type TileProps<T> = { data: T; currency: DisplayCurrency; today: string };
export type TileSpec<T = unknown> = {
  id: string;
  /** Names the tile in its error and loading states. */
  title: string;
  order: number;
  size: TileSize;
  Component: ComponentType<TileProps<T>>;
};
export type WebModule = {
  id: string;
  nav?: NavEntry;
  routes: RouteObject[];
  more?: MoreEntry[];
  settings?: SettingsSection[];
  tiles?: TileSpec[];
};

/** Declares a tile over its own data type; the registry holds it as a `TileSpec` over `unknown`. */
export function defineTile<T>(spec: TileSpec<T>): TileSpec {
  return spec as TileSpec;
}
