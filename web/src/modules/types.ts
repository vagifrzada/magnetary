import type { DisplayCurrency } from '@magnetary/shared';
import type { ComponentType, ReactNode } from 'react';
import type { RouteObject } from 'react-router';

export type NavIcon = (props: { className?: string }) => ReactNode;
/** A page inside a nav entry, listed under it in the desktop sidebar. `to` may carry a query (`/expenses?tab=analytics`). */
export type NavChild = { label: string; to: string };
export type NavEntry = { label: string; to: string; order: number; icon: NavIcon; children?: NavChild[] };
export type MoreEntry = { label: string; to: string; order: number };
export type TileSize = 'wide' | 'half' | 'tall';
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
  tiles?: TileSpec[];
};

/** Declares a tile over its own data type; the registry holds it as a `TileSpec` over `unknown`. */
export function defineTile<T>(spec: TileSpec<T>): TileSpec {
  return spec as TileSpec;
}
