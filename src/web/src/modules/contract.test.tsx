import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TILE_IDS } from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RouteObject } from 'react-router';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoutes } from '../app/router';
import { emptyHomeRoutes, ME_FIXTURE, emptyHomeView, jsonResponse, mockApi } from '../test-utils';
import { barEntries, barMoreEntries, settingsSections, tileSpecs } from './context';
import { webModules } from './index';
import { defineTile, type WebModule } from './types';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Every path a list of routes declares, nested ones included. */
function paths(routes: RouteObject[]): string[] {
  return routes.flatMap((route) => [...(route.path === undefined ? [] : [route.path]), ...paths(route.children ?? [])]);
}

const declaredPaths = webModules.flatMap((module) => paths(module.routes));
/** The pages the app shell itself declares (`createRoutes`), outside every module. */
const SHELL_PATHS = ['/settings', '/settings/appearance'];

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every file under a folder, as full paths. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
  );
}

/** Test files and test fixtures may reach into other modules; the app's own code may not. */
const isCode = (file: string) =>
  /\.tsx?$/.test(file) && !/\.test\./.test(file) && !/fixtures\./i.test(path.basename(file));

/**
 * The relative imports of `files` (paths from `web/src`) that point into another module's folder. A file in a module
 * may reach another module only through its `public` file. Files outside every module (the app, the registry) may also
 * use a module's `index`. `checked` counts the cross-module imports looked at, so a scan that matches nothing shows.
 */
function scanCrossModuleImports(files: { file: string; source: string }[], modules: string[]) {
  const violations: string[] = [];
  let checked = 0;

  for (const { file, source } of files) {
    const [top, own] = file.split('/');
    const inModule = top === 'modules' && own !== undefined && modules.includes(own);
    for (const [, , specifier] of source.matchAll(/\b(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"]*)\1/g)) {
      const [root, other] = path.join(path.dirname(file), specifier!).split(path.sep);
      if (root !== 'modules' || other === undefined || other === own || !modules.includes(other)) continue;
      checked += 1;
      const target = path.join(path.dirname(file), specifier!).split(path.sep).join('/');
      if (target !== `modules/${other}/public` && !(!inModule && target === `modules/${other}`)) {
        violations.push(`${file} imports ${specifier}`);
      }
    }
  }

  return { violations, checked };
}

describe('web module contract', () => {
  it('gives every module a unique kebab-case id', () => {
    const ids = webModules.map((module) => module.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
    expect(ids).not.toContain('auth');
    expect(ids).not.toContain('health');
  });

  it('keeps four nav entries in the bottom bar and leads More with the rest', () => {
    expect(barEntries(webModules).map((entry) => entry.to)).toEqual(['/', '/expenses', '/checklist', '/trading']);
    expect(barMoreEntries(webModules)[0]!.to).toBe('/goals');
  });

  it('points every nav and More entry at a route a module or the shell declares', () => {
    const targets = webModules.flatMap((module) => [
      ...(module.nav === undefined ? [] : [module.nav.to]),
      ...(module.more ?? []).map((entry) => entry.to),
    ]);

    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) expect([...declaredPaths, ...SHELL_PATHS]).toContain(target);
  });

  it('points every settings section at a route a module declares, under /settings, with a unique id', () => {
    const sections = settingsSections(webModules);

    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(declaredPaths).toContain(section.to);
      expect(section.to).toMatch(/^\/settings\/[a-z-]+$/);
    }
    expect(new Set(sections.map((section) => section.id)).size).toBe(sections.length);
    expect(sections.map((section) => section.to)).not.toContain('/settings/appearance');
  });

  it('declares no module route over the shell’s settings pages', () => {
    for (const path of SHELL_PATHS) expect(declaredPaths).not.toContain(path);
  });

  it('declares each route path once', () => {
    expect(new Set(declaredPaths).size).toBe(declaredPaths.length);
  });

  it('keeps modules apart: code reaches another module only through its public file', () => {
    const modulesDir = path.join(SRC_DIR, 'modules');
    const modules = readdirSync(modulesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const files = ['app', 'modules']
      .flatMap((dir) => filesUnder(path.join(SRC_DIR, dir)))
      .filter(isCode)
      .map((file) => ({
        file: path.relative(SRC_DIR, file).split(path.sep).join('/'),
        source: readFileSync(file, 'utf8'),
      }));

    const { violations, checked } = scanCrossModuleImports(files, modules);

    expect(checked).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  describe('the boundary scan', () => {
    const modules = ['a', 'b'];
    const scan = (file: string, source: string) => scanCrossModuleImports([{ file, source }], modules);

    it('flags an import into another module’s inner file', () => {
      const result = scan('modules/a/x.ts', `import { y } from '../b/inner';`);

      expect(result.violations).toEqual([`modules/a/x.ts imports ../b/inner`]);
    });

    it('allows an import of another module’s public file, and of its own files', () => {
      const result = scan('modules/a/x.ts', `import { y } from '../b/public';\nimport { z } from './inner';`);

      expect(result).toEqual({ violations: [], checked: 1 });
    });

    it('flags a side-effect import, an export from, a dynamic import and a double-quoted specifier', () => {
      const result = scan(
        'modules/a/x.ts',
        [
          `import '../b/one';`,
          `export { y } from '../b/two';`,
          `const m = import('../b/three');`,
          `import { w } from "../b/four";`,
        ].join('\n'),
      );

      expect(result.violations).toEqual([
        'modules/a/x.ts imports ../b/one',
        'modules/a/x.ts imports ../b/two',
        'modules/a/x.ts imports ../b/three',
        'modules/a/x.ts imports ../b/four',
      ]);
    });

    it('holds the app to the same rule, but lets it use a module’s index', () => {
      expect(scan('app/AppShell.tsx', `import { Q } from '../modules/b/transactions/Q';`).violations).toEqual([
        'app/AppShell.tsx imports ../modules/b/transactions/Q',
      ]);
      expect(scan('app/AppShell.tsx', `import { Q } from '../modules/b/public';`).violations).toEqual([]);
      expect(scan('modules/index.ts', `import { bModule } from './b';`).violations).toEqual([]);
      expect(scan('modules/a/x.ts', `import { bModule } from '../b';`).violations).toEqual([
        'modules/a/x.ts imports ../b',
      ]);
    });
  });

  it('has a tile spec for every tile id in TILE_IDS and no other', () => {
    const ids = tileSpecs(webModules).map((spec) => spec.id);

    expect([...ids].sort()).toEqual([...TILE_IDS].sort());
  });

  it('shows a dummy module’s tile on Home with no other edits', async () => {
    const dummy: WebModule = {
      id: 'dummy',
      routes: [],
      tiles: [
        defineTile<{ word: string }>({
          id: 'dummy-tile',
          title: 'Dummy tile',
          order: 25,
          size: 'half',
          Component: ({ data }) => <p>{data.word}</p>,
        }),
      ],
    };
    const view = emptyHomeView('USD');
    mockApi({
      'GET /api/auth/me': jsonResponse(200, ME_FIXTURE),
      ...emptyHomeRoutes(),
      'GET /api/home?currency=USD': jsonResponse(200, {
        ...view,
        tiles: { ...view.tiles, 'dummy-tile': { ok: true, data: { word: 'hello from a new module' } } },
      }),
    });
    const router = createMemoryRouter(createRoutes([...webModules, dummy]), { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);

    const hello = await screen.findByText('hello from a new module');
    // Between net worth (20) and crypto (80), where its order puts it.
    const follows = (before: Element, after: Element) =>
      Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(await screen.findByRole('region', { name: 'Net worth' }), hello)).toBe(true);
    expect(follows(hello, await screen.findByRole('region', { name: 'Crypto' }))).toBe(true);
  });

  it('registers a dummy module’s nav entry, More entry and page with no other edits', async () => {
    const user = userEvent.setup();
    // Added after the real modules, so only the sort by `order` puts its entries in the middle.
    const dummy: WebModule = {
      id: 'dummy',
      nav: { label: 'Dummy', to: '/dummy', order: 15, icon: () => <svg aria-hidden="true" /> },
      more: [{ label: 'Dummy more', to: '/dummy', order: 25 }],
      routes: [{ path: '/dummy', element: <h1>Dummy page</h1> }],
    };
    mockApi({ 'GET /api/auth/me': jsonResponse(200, ME_FIXTURE), ...emptyHomeRoutes() });
    // The dummy stands in for Goals, the fourth nav entry: a fifth goes into More.
    const router = createMemoryRouter(createRoutes([...webModules.filter((module) => module.id !== 'goals'), dummy]), {
      initialEntries: ['/'],
    });
    render(<RouterProvider router={router} />);

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Home', 'Dummy', 'Expenses', 'Checklist']);
    const more = within(nav).getByRole('button', { name: 'More' });
    await user.click(more);
    const menu = document.getElementById(more.getAttribute('aria-controls')!)!;
    expect(
      within(menu)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Trading', 'Accounts', 'Transactions', 'Dummy more', 'Settings']);
    await user.click(within(nav).getByRole('link', { name: 'Dummy' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dummy page' })).toBeInTheDocument();
  });
});
