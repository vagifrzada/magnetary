import type { Express } from 'express';
import type { AppDeps } from '../app';
import { activeUserIds, userScope, type Scope } from './scope';
import { RESERVED_MODULE_IDS, type BootContext, type ModuleDeps, type ServerModule } from './types';

const KEBAB_CASE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Throws when the registry breaks the contract: a repeated, reserved or badly spelled module id, or a repeated tile id. */
export function assertModules(modules: readonly ServerModule[]): void {
  const moduleIds = new Set<string>();
  const tileIds = new Set<string>();
  for (const { id, tiles = [] } of modules) {
    if (moduleIds.has(id)) throw new Error(`Module id "${id}" is used twice.`);
    if (RESERVED_MODULE_IDS.includes(id)) throw new Error(`Module id "${id}" is reserved.`);
    if (!KEBAB_CASE.test(id)) throw new Error(`Module id "${id}" must be kebab-case.`);
    moduleIds.add(id);
    for (const tile of tiles) {
      if (tileIds.has(tile.id)) throw new Error(`Tile id "${tile.id}" is used twice.`);
      tileIds.add(tile.id);
    }
  }
}

export function moduleDepsOf(
  deps: Pick<AppDeps, 'db' | 'clock' | 'fetchImpl' | 'env' | 'llm'>,
  modules: readonly ServerModule[],
): ModuleDeps {
  const { db, clock, fetchImpl, env } = deps;
  return { db, clock, fetchImpl, env, llm: deps.llm ?? null, modules };
}

/** Mounts each module's router at /api/<id>. The caller has already put the session check on /api. */
export function mountModules(app: Express, deps: ModuleDeps): void {
  for (const module of deps.modules) {
    if (module.router) app.use(`/api/${module.id}`, module.router(deps));
  }
}

/** One module at a time in registry order; a failure rejects, so a half-seeded server never starts. */
export async function seedModules(deps: ModuleDeps): Promise<void> {
  for (const module of deps.modules) await module.seed?.(deps);
}

/** Every module's `seedUser` for one user, in registry order. Joining passes a transaction's scope. */
export async function seedNewUser(deps: ModuleDeps, scope: Scope): Promise<void> {
  for (const module of deps.modules) await module.seedUser?.(scope);
}

/** `seedNewUser` for every active user; runs on boot after `seedModules`. */
export async function seedAllUsers(deps: ModuleDeps): Promise<void> {
  for (const userId of await activeUserIds(deps.db)) await seedNewUser(deps, userScope(deps, userId));
}

/** One module at a time in registry order; a failure rejects, so a half-booted server never starts. */
export async function bootModules(deps: ModuleDeps, ctx: BootContext): Promise<void> {
  for (const module of deps.modules) await module.onBoot?.(deps, ctx);
}
