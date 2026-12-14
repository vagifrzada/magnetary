import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserRouter, createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setUnauthorizedHandler } from '../lib/api';
import { SOL_WALLET, walletsServer } from '../modules/crypto/cryptoFixtures';
import { emptyTransactionsRoutes } from '../modules/money/transactions/fixtures';
import { emptyHomeRoutes, jsonResponse, mockApi } from '../test-utils';
import { emptyAccountsAndSettingsRoutes, NO_ACCOUNTS, NO_CATEGORIES } from './emptyPageRoutes';
import { redirectToLoginOnUnauthorized, routes } from './router';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an error no page handles', () => {
  it('shows Something went wrong with a Reload button that loads the page again', async () => {
    const user = userEvent.setup();
    // React and React Router report the caught error on the console; that is expected here.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // A browser loads the page again on history.go(0); jsdom cannot, so the call is caught here.
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    function Broken(): never {
      throw new Error('boom');
    }
    // The app's own root route, with a page that throws in place of the real ones.
    const router = createBrowserRouter([
      { errorElement: routes[0]!.errorElement, children: [{ path: '/', element: <Broken /> }] },
    ]);
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Something went wrong.' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload' }));

    expect(go).toHaveBeenCalledWith(0);
    router.dispose();
  });
});

describe('router', () => {
  it.each([
    ['/', 'Home', []],
    ['/transactions', 'Transactions', []],
    ['/checklist', 'Checklist', []],
    ['/expenses', 'Expenses', []],
    ['/accounts', 'Accounts', [NO_ACCOUNTS]],
    ['/settings', 'Settings', []],
    ['/settings/appearance', 'Appearance', []],
  ])('shows %s as a page headed %s when logged in', async (path, heading, emptyLines) => {
    mockApi({
      'GET /api/auth/me': jsonResponse(200, { ok: true }),
      ...emptyHomeRoutes(),
      ...emptyTransactionsRoutes(),
      ...emptyAccountsAndSettingsRoutes(),
    });

    renderAt(path);

    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    for (const line of emptyLines) expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it('shows the categories page under /settings/categories, with a link back to the hub', async () => {
    mockApi({
      'GET /api/auth/me': jsonResponse(200, { ok: true }),
      ...emptyHomeRoutes(),
      ...emptyAccountsAndSettingsRoutes(),
    });

    renderAt('/settings/categories');

    expect(await screen.findByRole('heading', { level: 2, name: 'Categories & limits' })).toBeInTheDocument();
    expect(await screen.findByText(NO_CATEGORIES)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Settings/ })).toHaveAttribute('href', '/settings');
  });

  it.each(['/days', '/spending', '/board', '/no-such-page'])(
    'shows Page not found with a link to Home at %s',
    async (path) => {
      const user = userEvent.setup();
      mockApi({
        'GET /api/auth/me': jsonResponse(200, { ok: true }),
        ...emptyHomeRoutes(),
      });
      const router = renderAt(path);

      expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
      expect(screen.getByText('There’s nothing at this address.')).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: 'Go to Home' }));

      expect(router.state.location.pathname).toBe('/');
      expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    },
  );

  it('shows a wallet’s page under /accounts/wallets/:id inside the app shell', async () => {
    const wallets = walletsServer([SOL_WALLET]);
    mockApi({
      'GET /api/auth/me': jsonResponse(200, { ok: true }),
      ...emptyHomeRoutes(),
      ...wallets.routes,
    });

    renderAt(`/accounts/wallets/${SOL_WALLET.id}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Main Solana' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });

  it.each(['/transactions', '/days'])('sends a visitor without a session from %s to the login page', async (path) => {
    mockApi({ 'GET /api/auth/me': jsonResponse(401, { error: 'unauthorized' }) });

    const router = renderAt(path);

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

  it('shows an error state with a retry button when the server cannot be reached', async () => {
    mockApi({ 'GET /api/auth/me': new TypeError('Failed to fetch') });

    renderAt('/accounts');

    expect(await screen.findByRole('heading', { name: 'Can’t reach the server' })).toBeInTheDocument();
    expect(screen.getByText('Check your connection and try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('shows the same error state when the session check answers with a 500', async () => {
    mockApi({ 'GET /api/auth/me': jsonResponse(500, { error: 'internal' }) });

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Can’t reach the server' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('shows the app after Try again when the server answers this time', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockApi({
      'GET /api/auth/me': () =>
        ++calls === 1 ? jsonResponse(503, { error: 'down' }) : jsonResponse(200, { ok: true }),
    });
    renderAt('/accounts');

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Can’t reach the server' })).not.toBeInTheDocument();
  });

  it('keeps the error state when Try again fails again', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({ 'GET /api/auth/me': jsonResponse(500, { error: 'internal' }) });
    renderAt('/');

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('heading', { name: 'Can’t reach the server' })).toBeInTheDocument();
  });

  it('sends the visitor to the login page when Try again finds the session expired', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockApi({
      'GET /api/auth/me': () =>
        ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(401, { error: 'unauthorized' }),
    });
    const router = renderAt('/');

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('goes to the login page when a later request is rejected with a 401', async () => {
    mockApi({
      'GET /api/auth/me': jsonResponse(200, { ok: true }),
      ...emptyHomeRoutes(),
      'GET /api/ping': jsonResponse(401, { error: 'unauthorized' }),
    });
    const router = renderAt('/');
    redirectToLoginOnUnauthorized(router);
    await screen.findByRole('heading', { level: 1, name: 'Home' });

    await expect(api('/api/ping')).rejects.toMatchObject({ status: 401 });

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('does not navigate again when a 401 arrives on the login page', async () => {
    mockApi({ 'GET /api/ping': jsonResponse(401, { error: 'unauthorized' }) });
    const router = renderAt('/login');
    redirectToLoginOnUnauthorized(router);
    const navigate = vi.spyOn(router, 'navigate');
    await screen.findByLabelText('Password');

    await expect(api('/api/ping')).rejects.toMatchObject({ status: 401 });

    expect(navigate).not.toHaveBeenCalled();
  });
});
