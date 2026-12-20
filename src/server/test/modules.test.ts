import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../src/errors';
import { DEFAULT_SETTINGS, TILE_IDS } from '@magnetary/shared';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import * as schema from '../src/db/schema';
import type { Scope } from '../src/modules/scope';
import { Router } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { startModuleJobs } from '../src/jobs';
import { serverModules } from '../src/modules';
import { homeModule } from '../src/modules/home';
import { loadTiles } from '../src/modules/home/routes';
import { assertModules, bootModules, moduleDepsOf, seedModules } from '../src/modules/runtime';
import type { ServerModule } from '../src/modules/types';
import { loggedInAgent, resetDb, testDeps } from './helpers';

const dummy = (o: Partial<ServerModule> = {}): ServerModule => ({
  id: 'dummy',
  router: () => Router().get('/ping', (_q, r) => void r.json({ pong: true })),
  ...o,
});

const depsFor = async (modules: readonly ServerModule[]) => moduleDepsOf(await testDeps(), modules);

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mounting', () => {
  it('mounts a module router under /api/<id> behind the session check', async () => {
    const app = createApp(await testDeps(), [dummy()]);
    const res = await (await loggedInAgent(app)).get('/api/dummy/ping');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ pong: true });
    expect((await request(app).get('/api/dummy/ping')).status).toBe(401);
  });

  it('answers 404 not_found for a path the module does not have', async () => {
    const agent = await loggedInAgent(createApp(await testDeps(), [dummy()]));
    const res = await agent.get('/api/dummy/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not_found' });
  });
});

describe('assertModules', () => {
  it.each<[string, ServerModule[], string]>([
    ['a repeated id', [dummy(), dummy()], 'Module id "dummy" is used twice.'],
    ['a reserved id', [dummy({ id: 'auth' })], 'Module id "auth" is reserved.'],
    ['an id that is not kebab-case', [dummy({ id: 'My_Module' })], 'Module id "My_Module" must be kebab-case.'],
    [
      'a tile id two modules share',
      [
        dummy({ id: 'a', tiles: [{ id: 'x', load: async () => null }] }),
        dummy({ id: 'b', tiles: [{ id: 'x', load: async () => null }] }),
      ],
      'Tile id "x" is used twice.',
    ],
  ])('rejects %s', (_name, modules, message) => {
    expect(() => assertModules(modules)).toThrow(message);
  });

  it('accepts distinct kebab-case ids', () => {
    expect(() => assertModules([dummy({ id: 'a' }), dummy({ id: 'my-module-2' })])).not.toThrow();
  });

  it('keeps the real registry valid', () => {
    expect(() => assertModules(serverModules)).not.toThrow();
  });

  it('makes createApp throw for an invalid registry', async () => {
    const deps = await testDeps();
    expect(() => createApp(deps, [dummy(), dummy()])).toThrow('Module id "dummy" is used twice.');
  });
});

describe('seed and boot', () => {
  const recorder = (calls: string[]) =>
    ['a', 'b'].map((id): ServerModule => ({
      id,
      seed: async () => void calls.push(`${id}:seed`),
      onBoot: async (_deps, ctx) => void calls.push(`${id}:boot:${ctx.jobsEnabled}`),
    }));

  it('seeds every module, then boots every module, in registry order', async () => {
    const calls: string[] = [];
    const deps = await depsFor(recorder(calls));
    await seedModules(deps);
    await bootModules(deps, { jobsEnabled: false });
    expect(calls).toEqual(['a:seed', 'b:seed', 'a:boot:false', 'b:boot:false']);
  });

  it('rejects when a seed or a boot hook fails', async () => {
    const failing = (hook: 'seed' | 'onBoot') => [
      dummy({ id: 'a', [hook]: async () => Promise.reject(new Error('boom')) }),
      dummy({ id: 'b' }),
    ];
    await expect(seedModules(await depsFor(failing('seed')))).rejects.toThrow('boom');
    await expect(bootModules(await depsFor(failing('onBoot')), { jobsEnabled: true })).rejects.toThrow('boom');
  });

  it("stops at the first failure and runs the later modules' hooks not at all", async () => {
    const calls: string[] = [];
    const modules = [
      dummy({ id: 'a', seed: async () => Promise.reject(new Error('boom')) }),
      dummy({ id: 'b', seed: async () => void calls.push('b:seed') }),
    ];
    await expect(seedModules(await depsFor(modules))).rejects.toThrow('boom');
    expect(calls).toEqual([]);
  });

  it('gives modules their deps and the registry', async () => {
    const seen: unknown[] = [];
    const modules = [dummy({ id: 'a', seed: async (deps) => void seen.push(deps) })];
    const deps = await depsFor(modules);
    await seedModules(deps);
    expect(seen[0]).toBe(deps);
    expect(deps.modules).toBe(modules);
    expect(deps.env).toEqual({});
  });
});

describe('startModuleJobs', () => {
  type Registered = { expression: string; fn: () => Promise<void>; options: { timezone: string } };
  const recorder = () => {
    const registered: Registered[] = [];
    const schedule: NonNullable<Parameters<typeof startModuleJobs>[1]['schedule']> = (expression, fn, options) => {
      registered.push({ expression, fn, options });
    };
    return { registered, schedule };
  };

  it('registers every job in the time zone, then runs each atStart once in registry order', async () => {
    const calls: string[] = [];
    const { registered, schedule } = recorder();
    const modules = [
      dummy({
        id: 'a',
        jobs: [
          {
            name: 'one',
            cron: '1 * * * *',
            run: async () => void calls.push('a:one:run'),
            atStart: async () => void calls.push('a:one:start'),
          },
          { name: 'two', cron: '2 * * * *', run: async () => void calls.push('a:two:run') },
        ],
      }),
      dummy({
        id: 'b',
        jobs: [
          {
            name: 'three',
            cron: '3 * * * *',
            run: async () => {},
            atStart: async () => void calls.push('b:three:start'),
          },
        ],
      }),
    ];
    await startModuleJobs(await depsFor(modules), { timezone: 'Asia/Baku', schedule });
    expect(registered.map((r) => r.expression)).toEqual(['1 * * * *', '2 * * * *', '3 * * * *']);
    expect(registered.every((r) => r.options.timezone === 'Asia/Baku')).toBe(true);
    // Nothing ran on registration, and each atStart ran once, after every schedule was registered.
    expect(calls).toEqual(['a:one:start', 'b:three:start']);
    await registered[1]!.fn();
    expect(calls).toEqual(['a:one:start', 'b:three:start', 'a:two:run']);
  });

  it('logs a failing run or atStart as [jobs] dummy/<name> failed: and still resolves', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls: string[] = [];
    const { registered, schedule } = recorder();
    const run = new Error('run boom');
    const start = new Error('start boom');
    const modules = [
      dummy({
        jobs: [
          { name: 'bad-run', cron: '1 * * * *', run: async () => Promise.reject(run) },
          { name: 'bad-start', cron: '2 * * * *', run: async () => {}, atStart: async () => Promise.reject(start) },
          {
            name: 'later',
            cron: '3 * * * *',
            run: async () => {},
            atStart: async () => void calls.push('later:start'),
          },
        ],
      }),
    ];
    await expect(startModuleJobs(await depsFor(modules), { timezone: 'Asia/Baku', schedule })).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith('[jobs] dummy/bad-start failed:', start);
    expect(calls).toEqual(['later:start']);
    await expect(registered[0]!.fn()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith('[jobs] dummy/bad-run failed:', run);
  });

  it('rejects when registering a schedule throws', async () => {
    const schedule = () => {
      throw new Error('bad zone');
    };
    const modules = [dummy({ jobs: [{ name: 'one', cron: '1 * * * *', run: async () => {} }] })];
    await expect(startModuleJobs(await depsFor(modules), { timezone: 'Mars/Olympus', schedule })).rejects.toThrow(
      'bad zone',
    );
  });
});

describe('the real registry', () => {
  it('mounts every real module router at its own /api/<id>', async () => {
    const markers = serverModules
      .filter((m) => m.router)
      .map((m): ServerModule => ({
        ...m,
        router: () => Router().get('/__marker', (_q, r) => void r.json({ module: m.id })),
      }));
    const agent = await loggedInAgent(createApp(await testDeps(), markers));
    for (const { id } of markers) {
      const res = await agent.get(`/api/${id}/__marker`);
      expect([id, res.status, res.body]).toEqual([id, 200, { module: id }]);
    }
  });
});

describe('per-user data', () => {
  // The only tables every user shares. Everything else is somebody's and must say whose.
  const SHARED_TABLES = [
    'fx_rates',
    'token_meta',
    'crypto_day_prices',
    'daily_quotes',
    'weather_reports',
    'users',
    'sessions',
    'auth_links',
  ];

  it('gives every table outside the shared list a user_id that is never null', () => {
    const missing = Object.values<unknown>(schema)
      .filter((value): value is PgTable => is(value, PgTable))
      .filter((table) => !SHARED_TABLES.includes(getTableName(table)))
      .filter((table) => {
        const column = Object.values(getTableColumns(table)).find((c) => c.name === 'user_id');
        return !column?.notNull;
      })
      .map(getTableName);
    expect(missing).toEqual([]);
  });
});

describe('module boundaries', () => {
  // A module file may import another module only through its public file (and schema.ts files may import each other's
  // schema.ts for foreign keys). A deliberate exception is recorded here, with the reason. An entry is
  // { from: '<module id>', to: '<module id>/<file>' without .ts, why: '<reason>' } and lets every file of `from`
  // import `to`, for example { from: 'crypto', to: 'money/schema', why: '…' }.
  type CrossImport = { from: string; to: string; why: string };
  const ALLOWED_CROSS_IMPORTS: CrossImport[] = [
    { from: 'crypto', to: 'money/schema', why: 'a wallet is an accounts row of type wallet' },
    {
      from: 'money',
      to: 'expenses/schema',
      why: 'deleting a category counts and moves the bills that point at it, in the same database transaction',
    },
  ];

  const tsFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return tsFiles(path);
      return path.endsWith('.ts') ? [path] : [];
    });

  const importsOf = (source: string): string[] =>
    [...source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)'(\.[^']*)'/g)].map((match) => match[1]!);

  /** What the files under `<srcDir>/modules` import that the module rules forbid, as `<file> imports <target>`. */
  const violationsIn = (srcDir: string, allowed: readonly CrossImport[]): string[] => {
    const modulesDir = join(srcDir, 'modules');
    const found: string[] = [];
    const moduleDirs = readdirSync(modulesDir).filter((name) => statSync(join(modulesDir, name)).isDirectory());
    for (const a of moduleDirs) {
      for (const file of tsFiles(join(modulesDir, a))) {
        const from = relative(modulesDir, file).split(sep).join('/');
        for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
          const target = resolve(dirname(file), specifier).replace(/\.ts$/, '');
          const to = relative(modulesDir, target).split(sep).join('/');
          if (allowed.some((entry) => entry.from === a && entry.to === to)) continue;
          if (to === '../db/schema') {
            found.push(`${from} imports src/db/schema`);
            continue;
          }
          const [b, ...rest] = to.startsWith('..') ? [] : to.split('/');
          if (!b || b === a || !moduleDirs.includes(b)) continue;
          const path = rest.join('/');
          if (path === 'public' || (path === 'schema' && from === `${a}/schema.ts`)) continue;
          found.push(`${from} imports ${to}`);
        }
      }
    }
    return found.sort();
  };

  const realSrc = fileURLToPath(new URL('../src', import.meta.url));
  const fixtureSrc = fileURLToPath(new URL('./fixtures/module-boundaries', import.meta.url));

  it('keeps modules apart: a module file imports another module only through its public file', () => {
    expect(violationsIn(realSrc, ALLOWED_CROSS_IMPORTS)).toEqual([]);
  });

  it('records why each exception exists', () => {
    for (const entry of ALLOWED_CROSS_IMPORTS) expect(entry.why.length).toBeGreaterThan(0);
  });

  it('reports every kind of disallowed import in the fixture tree, and accepts a public import and a schema link', () => {
    expect(violationsIn(fixtureSrc, [])).toEqual([
      'alpha/aggregate-schema.ts imports src/db/schema',
      'alpha/dynamic.ts imports beta/internal',
      'alpha/internal-file.ts imports beta/internal',
      'alpha/module-index.ts imports beta',
      'alpha/re-export.ts imports beta/internal',
      'alpha/schema-from-routes.ts imports beta/schema',
      'alpha/side-effect.ts imports beta/internal',
    ]);
  });

  it('lets a recorded exception through and nothing else', () => {
    const allowed = [{ from: 'alpha', to: 'beta/internal', why: 'a test' }];
    expect(violationsIn(fixtureSrc, allowed)).toEqual([
      'alpha/aggregate-schema.ts imports src/db/schema',
      'alpha/module-index.ts imports beta',
      'alpha/schema-from-routes.ts imports beta/schema',
    ]);
  });
});

describe('home tiles', () => {
  const ctx = {
    today: '2026-12-08',
    currency: 'USD',
    scope: { userId: 'user' } as Scope,
    settings: DEFAULT_SETTINGS,
    timeZone: 'Asia/Baku',
  } as const;
  const tile = <T>(id: string, load: () => Promise<T>): Pick<ServerModule, 'tiles'> => ({ tiles: [{ id, load }] });

  it('does not ask the providers of the tiles the user hid', async () => {
    const hidden = vi.fn(async () => 'never');
    const modules = [
      dummy({ id: 'shown', ...tile('home-clock', async () => 'here') }),
      dummy({ id: 'gone', ...tile('weather-now', hidden) }),
    ];
    const settings = { ...DEFAULT_SETTINGS, home: { hidden: ['weather-now' as const], order: [] } };
    expect(await loadTiles(await depsFor(modules), { ...ctx, settings })).toEqual({
      'home-clock': { ok: true, data: 'here' },
    });
    expect(hidden).not.toHaveBeenCalled();
  });

  it('turns a failing tile into an error for that tile only', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = new Error('boom');
    const modules = [
      dummy({ id: 'good', ...tile('good-tile', async () => ({ n: 1 })) }),
      dummy({ id: 'bad', ...tile('bad-tile', async () => Promise.reject(boom)) }),
      dummy({ id: 'rates', ...tile('rates-tile', async () => Promise.reject(new HttpError(503, 'rates_missing'))) }),
      dummy({ id: 'plain' }),
      dummy({ id: 'last', ...tile('last-tile', async () => 'still here') }),
    ];

    expect(await loadTiles(await depsFor(modules), ctx)).toEqual({
      'good-tile': { ok: true, data: { n: 1 } },
      'bad-tile': { ok: false, error: 'failed' },
      'rates-tile': { ok: false, error: 'rates_missing' },
      'last-tile': { ok: true, data: 'still here' },
    });
    // Only the unexpected failure is logged; a coded one is an answer.
    expect(errorLog.mock.calls).toEqual([['[home] tile bad-tile failed:', boom]]);
  });

  it('answers timeout for a tile that never settles, after 5 seconds, and not before', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const deps = await depsFor([
      dummy({ id: 'slow', ...tile('slow-tile', () => new Promise<never>(() => {})) }),
      dummy({ id: 'fast', ...tile('fast-tile', async () => 'quick') }),
    ]);
    vi.useFakeTimers();
    try {
      let result: Awaited<ReturnType<typeof loadTiles>> | undefined;
      void loadTiles(deps, ctx).then((tiles) => (result = tiles));

      await vi.advanceTimersByTimeAsync(4999);
      expect(result).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(result).toEqual({
        'slow-tile': { ok: false, error: 'timeout' },
        'fast-tile': { ok: true, data: 'quick' },
      });
      expect(errorLog).toHaveBeenCalledTimes(1);
      // A tile that answered in time leaves no timer behind.
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('serves a dummy module’s tile with no other edits', async () => {
    const seen: unknown[] = [];
    const dummyWithTile = dummy({
      tiles: [
        {
          id: 'dummy-tile',
          load: async (_deps, tileCtx) => {
            seen.push(tileCtx);
            return { hello: 'world' };
          },
        },
      ],
    });
    const agent = await loggedInAgent(createApp(await testDeps(), [homeModule, dummyWithTile]));

    const res = await agent.get('/api/home?currency=AZN');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      today: '2026-12-08',
      currency: 'AZN',
      tiles: {
        'home-clock': { ok: true, data: { timeZone: 'Asia/Baku' } },
        'dummy-tile': { ok: true, data: { hello: 'world' } },
      },
    });
    expect(seen).toEqual([
      {
        today: '2026-12-08',
        currency: 'AZN',
        scope: expect.objectContaining({ userId: expect.any(String) }),
        settings: DEFAULT_SETTINGS,
        timeZone: 'Asia/Baku',
      },
    ]);
  });

  it('has a provider for every tile id in TILE_IDS and no other', () => {
    const ids = serverModules.flatMap((module) => (module.tiles ?? []).map((provider) => provider.id));
    expect([...ids].sort()).toEqual([...TILE_IDS].sort());
    expect(serverModules.at(-1)?.id).toBe('home');
  });
});

describe('llm isolation', () => {
  // Every provider detail lives in src/llm. The rest of the server imports only its index or its types, and never names
  // a provider's host or request path, so swapping the provider is a .env change.
  const serverDir = fileURLToPath(new URL('..', import.meta.url));
  const llmDir = join(serverDir, 'src', 'llm');
  const PROVIDER_MARKS = ['generativelanguage.googleapis.com', '/chat/completions'];
  const ALLOWED = ['src/llm', 'src/llm/index', 'src/llm/types'];

  const filesIn = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (path === llmDir) return [];
      if (statSync(path).isDirectory()) return filesIn(path);
      return path.endsWith('.ts') ? [path] : [];
    });

  it('keeps every provider detail inside src/llm', () => {
    const offenders: string[] = [];
    for (const file of [...filesIn(join(serverDir, 'src')), ...filesIn(join(serverDir, 'scripts'))]) {
      const name = relative(serverDir, file).split(sep).join('/');
      const source = readFileSync(file, 'utf8');
      for (const [, specifier] of source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)'(\.[^']*)'/g)) {
        const target = relative(serverDir, resolve(dirname(file), specifier!).replace(/\.ts$/, ''))
          .split(sep)
          .join('/');
        if (target.startsWith('src/llm') && !ALLOWED.includes(target)) offenders.push(`${name} imports ${target}`);
      }
      for (const mark of PROVIDER_MARKS) if (source.includes(mark)) offenders.push(`${name} names ${mark}`);
    }
    expect(offenders).toEqual([]);
  });
});
