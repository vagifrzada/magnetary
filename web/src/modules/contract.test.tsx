import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RouteObject } from 'react-router';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoutes } from '../app/router';
import { emptyBoardRoutes, jsonResponse, mockApi } from '../test-utils';
import { webModules } from './index';
import type { WebModule } from './types';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Every path a list of routes declares, nested ones included. */
function paths(routes: RouteObject[]): string[] {
  return routes.flatMap((route) => [...(route.path === undefined ? [] : [route.path]), ...paths(route.children ?? [])]);
}

const declaredPaths = webModules.flatMap((module) => paths(module.routes));

const MODULES_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Every file under a folder, as full paths. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
  );
}

/** Test files and test fixtures may reach into other modules; the app's own code may not. */
const isCode = (file: string) =>
  /\.tsx?$/.test(file) && !/\.test\./.test(file) && !/fixtures\./i.test(path.basename(file));

describe('web module contract', () => {
  it('gives every module a unique kebab-case id', () => {
    const ids = webModules.map((module) => module.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
    expect(ids).not.toContain('auth');
    expect(ids).not.toContain('health');
  });

  it('has at most four module nav entries, so the bar holds five with More', () => {
    expect(webModules.filter((module) => module.nav !== undefined).length).toBeLessThanOrEqual(4);
  });

  it('points every nav and More entry at a route a module declares', () => {
    const targets = webModules.flatMap((module) => [
      ...(module.nav === undefined ? [] : [module.nav.to]),
      ...(module.more ?? []).map((entry) => entry.to),
    ]);

    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) expect(declaredPaths).toContain(target);
  });

  it('declares each route path once', () => {
    expect(new Set(declaredPaths).size).toBe(declaredPaths.length);
  });

  it('keeps modules apart: a module file imports another module only through its public file', () => {
    const modules = readdirSync(MODULES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const violations: string[] = [];

    for (const own of modules) {
      for (const file of filesUnder(path.join(MODULES_DIR, own)).filter(isCode)) {
        const source = readFileSync(file, 'utf8');
        for (const [, specifier] of source.matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']*)'/g)) {
          const target = path.relative(MODULES_DIR, path.resolve(path.dirname(file), specifier!));
          const [other] = target.split(path.sep);
          if (other !== undefined && other !== own && modules.includes(other) && target !== `${other}/public`) {
            violations.push(`${path.relative(MODULES_DIR, file)} imports ${specifier}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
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
    mockApi({ 'GET /api/auth/me': jsonResponse(200, { ok: true }), ...emptyBoardRoutes() });
    const router = createMemoryRouter(createRoutes([...webModules, dummy]), { initialEntries: ['/'] });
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
    ).toEqual(['Accounts', 'Transactions', 'Dummy more', 'Settings']);
    await user.click(within(nav).getByRole('link', { name: 'Dummy' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dummy page' })).toBeInTheDocument();
  });
});
