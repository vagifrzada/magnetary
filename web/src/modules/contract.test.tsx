import { render, screen } from '@testing-library/react';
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

  it('registers a dummy module’s nav entry and page with no other edits', async () => {
    const user = userEvent.setup();
    const dummy: WebModule = {
      id: 'dummy',
      nav: { label: 'Dummy', to: '/dummy', order: 35, icon: () => <svg aria-hidden="true" /> },
      routes: [{ path: '/dummy', element: <h1>Dummy page</h1> }],
    };
    mockApi({ 'GET /api/auth/me': jsonResponse(200, { ok: true }), ...emptyBoardRoutes() });
    const router = createMemoryRouter(createRoutes([...webModules, dummy]), { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);

    await user.click(await screen.findByRole('link', { name: 'Dummy' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dummy page' })).toBeInTheDocument();
  });
});
