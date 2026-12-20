import type { UserSettings, DisplayCurrency } from '@magnetary/shared';
import type { Router } from 'express';
import type { Clock } from '../clock';
import type { Db } from '../db/client';
import type { Llm } from '../llm';
import type { Scope } from './scope';

export type ModuleEnv = Readonly<Record<string, string | undefined>>;

export type ModuleDeps = {
  db: Db;
  clock: Clock;
  /** For outbound calls; tests pass one that throws. */
  fetchImpl: typeof fetch;
  /** The process environment. A module reads only its own keys and stays idle without them. */
  env: ModuleEnv;
  /**
   * The model behind the `LLM_*` keys, null without `LLM_PROVIDER`. Features reach it only through the llm module's
   * `scopedLlm`, which checks the person's switch and monthly limit and counts their use.
   */
  llm: Llm | null;
  /** Every registered module, in registry order (Home reads their tiles). */
  modules: readonly ServerModule[];
};

export type BootContext = { jobsEnabled: boolean };

export type JobSpec = {
  /** Unique within its module; failures log as `[jobs] <module>/<name> failed:`. */
  name: string;
  /** A node-cron expression, run in APP_TZ. */
  cron: string;
  run(deps: ModuleDeps): Promise<void>;
  /** Runs once when the jobs start, after every schedule is registered, in registry and array order. */
  atStart?(deps: ModuleDeps): Promise<void>;
};

/**
 * `today` is `scope.clock.today()`; a tile of personal data reads through `scope`. `settings` are the user's own
 * (`readSettings`), and `timeZone` is the zone in effect: theirs, else `APP_TZ`.
 */
export type TileContext = {
  today: string;
  currency: DisplayCurrency;
  scope: Scope;
  settings: UserSettings;
  timeZone: string;
};

export type TileProvider<T = unknown> = { id: string; load(deps: ModuleDeps, ctx: TileContext): Promise<T> };

export type ServerModule = {
  id: string;
  /** Mounted at /api/<id>, behind the session check. */
  router?(deps: ModuleDeps): Router;
  /** Idempotent shared defaults. Runs on every boot before onBoot, and from `npm run seed`. */
  seed?(deps: ModuleDeps): Promise<void>;
  /** Idempotent defaults for one user: when the user is created, and for every active user on boot. */
  seedUser?(scope: Scope): Promise<void>;
  /** Crash recovery and other start-up work. Runs on every boot, whatever MAGNETARY_JOBS says. */
  onBoot?(deps: ModuleDeps, ctx: BootContext): Promise<void>;
  jobs?: readonly JobSpec[];
  tiles?: readonly TileProvider[];
};

export const RESERVED_MODULE_IDS: readonly string[] = ['auth', 'health', 'admin', 'account'];
