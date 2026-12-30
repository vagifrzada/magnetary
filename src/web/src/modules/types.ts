import type { DisplayCurrency } from '@magnetary/shared';
import type { FetchQueryOptions, QueryClient } from '@tanstack/react-query';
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
  /** Only true on its own day (today's to-dos): left out when Home shows an earlier day's figures offline. */
  sameDay?: boolean;
  Component: ComponentType<TileProps<T>>;
};
/**
 * A change offline mode may queue while the server is unreachable (`src/web/src/offline/`). Its hook spreads
 * `queueable('<module>.<action>', …)` into `useMutation` and uses `fn` as its `mutationFn`, so a change queued before
 * the app quit is sent after a restart from here. Variables must be plain JSON and carry everything `fn` needs.
 */
export type OfflineMutation<V = never> = {
  fn: (variables: V) => Promise<unknown>;
  /** Names the change in the Waiting to sync and Couldn’t sync lists, in the current language ('Expense 12.50 ₼'). */
  describe: (variables: V) => string;
  /** Text worth keeping when the change is refused (a note's body), shown under Couldn’t sync so nothing typed is lost. */
  keep?: (variables: V) => string | undefined;
};
export type PreloadContext = { client: QueryClient; currency: DisplayCurrency; today: string };
/** What a module wants on the phone before it is needed offline; its hooks use the same queries. */
export type Preload = (
  context: PreloadContext,
  // Each query has its own data type, which the loading ahead never looks at.
) => FetchQueryOptions<any, any, any, any>[] | Promise<FetchQueryOptions<any, any, any, any>[]>;
export type WebModule = {
  id: string;
  nav?: NavEntry;
  routes: RouteObject[];
  more?: MoreEntry[];
  settings?: SettingsSection[];
  tiles?: TileSpec[];
  /** The changes offline mode may queue, by id (`'<module id>.<action>'`, the id the hook passes to `queueable`). */
  offline?: Record<string, OfflineMutation>;
  /** Loads the module's `preload.ts`, a file of its own so it never holds up the first screen. */
  preload?: () => Promise<Preload>;
};

/** Declares a queueable change over its own variables; the registry holds it over `never`. */
export function defineOfflineMutation<V>(spec: OfflineMutation<V>): OfflineMutation {
  return spec as unknown as OfflineMutation;
}

/** Declares a tile over its own data type; the registry holds it as a `TileSpec` over `unknown`. */
export function defineTile<T>(spec: TileSpec<T>): TileSpec {
  return spec as TileSpec;
}
