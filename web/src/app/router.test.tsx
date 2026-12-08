import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setUnauthorizedHandler } from '../lib/api';
import { jsonResponse, mockApi } from '../test-utils';
import { redirectToLoginOnUnauthorized, routes } from './router';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('router', () => {
  it.each([
    ['/', 'Board'],
    ['/transactions', 'Transactions'],
    ['/days', 'Days'],
    ['/accounts', 'Accounts'],
    ['/spending', 'Spending'],
    ['/settings', 'Settings'],
  ])('shows %s as a page headed %s when logged in', async (path, heading) => {
    mockApi({ 'GET /api/auth/me': jsonResponse(200, { ok: true }) });

    renderAt(path);

    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  it('sends a visitor without a session from a protected page to the login page', async () => {
    mockApi({ 'GET /api/auth/me': jsonResponse(401, { error: 'unauthorized' }) });

    const router = renderAt('/transactions');

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('shows the login page without asking the server who is logged in', async () => {
    const fetchMock = mockApi({});

    renderAt('/login');

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still shows the app when the session check fails for another reason', async () => {
    mockApi({ 'GET /api/auth/me': new TypeError('Failed to fetch') });

    renderAt('/accounts');

    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
  });

  it('goes to the login page when a later request is rejected with a 401', async () => {
    mockApi({
      'GET /api/auth/me': jsonResponse(200, { ok: true }),
      'GET /api/board': jsonResponse(401, { error: 'unauthorized' }),
    });
    const router = renderAt('/');
    redirectToLoginOnUnauthorized(router);
    await screen.findByRole('heading', { level: 1, name: 'Board' });

    await expect(api('/api/board')).rejects.toMatchObject({ status: 401 });

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('does not navigate again when a 401 arrives on the login page', async () => {
    mockApi({ 'GET /api/board': jsonResponse(401, { error: 'unauthorized' }) });
    const router = renderAt('/login');
    redirectToLoginOnUnauthorized(router);
    const navigate = vi.spyOn(router, 'navigate');
    await screen.findByLabelText('Password');

    await expect(api('/api/board')).rejects.toMatchObject({ status: 401 });

    expect(navigate).not.toHaveBeenCalled();
  });
});
