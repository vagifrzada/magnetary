import { createContext, useContext, type ReactNode } from 'react';
import type { MoreEntry, NavEntry, SettingsSection, TileSpec, WebModule } from './types';

const ModulesContext = createContext<readonly WebModule[] | null>(null);

export function ModulesProvider({ modules, children }: { modules: readonly WebModule[]; children: ReactNode }) {
  return <ModulesContext value={modules}>{children}</ModulesContext>;
}

export function useModules(): readonly WebModule[] {
  const modules = useContext(ModulesContext);
  if (modules === null) throw new Error('useModules must be used inside ModulesProvider');
  return modules;
}

const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;

export function navEntries(modules: readonly WebModule[]): NavEntry[] {
  return modules.flatMap((module) => (module.nav ? [module.nav] : [])).sort(byOrder);
}

/** How many nav entries a phone's bottom bar holds beside More; the ones after them lead its More menu. */
const BAR_ENTRIES = 4;

export function barEntries(modules: readonly WebModule[]): NavEntry[] {
  return navEntries(modules).slice(0, BAR_ENTRIES);
}

export function barMoreEntries(modules: readonly WebModule[]): MoreEntry[] {
  return [...navEntries(modules).slice(BAR_ENTRIES), ...moreEntries(modules)];
}

export function moreEntries(modules: readonly WebModule[]): MoreEntry[] {
  return modules.flatMap((module) => module.more ?? []).sort(byOrder);
}

export function settingsSections(modules: readonly WebModule[]): SettingsSection[] {
  return modules.flatMap((module) => module.settings ?? []).sort(byOrder);
}

export function tileSpecs(modules: readonly WebModule[]): TileSpec[] {
  return modules.flatMap((module) => module.tiles ?? []).sort(byOrder);
}

/** The tiles the person placed, in the order they put them, then the rest by their own order. */
export function placeTiles(specs: readonly TileSpec[], placed: readonly string[]): TileSpec[] {
  return [
    ...placed.flatMap((id) => specs.find((spec) => spec.id === id) ?? []),
    ...specs.filter((spec) => !placed.includes(spec.id)),
  ];
}
