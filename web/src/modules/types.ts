import type { DisplayCurrency } from '@board/shared';
import type { ComponentType, ReactNode } from 'react';
import type { RouteObject } from 'react-router';

export type NavIcon = (props: { className?: string }) => ReactNode;
export type NavEntry = { label: string; to: string; order: number; icon: NavIcon };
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
