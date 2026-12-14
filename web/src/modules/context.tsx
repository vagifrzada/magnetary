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

export function moreEntries(modules: readonly WebModule[]): MoreEntry[] {
  return modules.flatMap((module) => module.more ?? []).sort(byOrder);
}

export function settingsSections(modules: readonly WebModule[]): SettingsSection[] {
  return modules.flatMap((module) => module.settings ?? []).sort(byOrder);
}

export function tileSpecs(modules: readonly WebModule[]): TileSpec[] {
  return modules.flatMap((module) => module.tiles ?? []).sort(byOrder);
}
