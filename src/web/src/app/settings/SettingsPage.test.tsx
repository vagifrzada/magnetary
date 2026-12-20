import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { MeProvider } from '../../lib/me';
import { createQueryClient } from '../../lib/queryClient';
import { ModulesProvider } from '../../modules/context';
import { webModules } from '../../modules';
import type { WebModule } from '../../modules/types';
import { jsonResponse, ME_FIXTURE, mockApi, requestsTo } from '../../test-utils';
import { AppearancePage } from './AppearancePage';
import { SettingsPage } from './SettingsPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const icon = () => <svg aria-hidden="true" />;

/** A module that only contributes Settings sections, so the hub's order can be checked against the shell's own. */
const extra: WebModule = {
  id: 'extra',
  routes: [],
  settings: [
    { id: 'zeta', label: 'Zeta section', description: 'Comes first.', to: '/settings/zeta', order: 5, icon },
    {
      id: 'alpha',
      label: 'Alpha section',
      description: 'Comes after Appearance.',
      to: '/settings/alpha',
      order: 15,
      icon,
    },
  ],
};

/** The hub with the real routes of the pages it opens replaced by stand-ins, except Appearance. */
function renderHub(modules: readonly WebModule[] = webModules) {
  const client = createQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/settings', element: <SettingsPage /> },
      { path: '/settings/appearance', element: <AppearancePage /> },
      { path: '/settings/categories', element: <h1>Categories page</h1> },
      { path: '/settings/zeta', element: <h1>Zeta page</h1> },
      { path: '/login', element: <p>Login page</p> },
    ],
    { initialEntries: ['/settings'] },
  );
  const view = render(
    <MeProvider me={ME_FIXTURE}>
      <QueryClientProvider client={client}>
        <ModulesProvider modules={modules}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </ModulesProvider>
      </QueryClientProvider>
    </MeProvider>,
  );
  return { ...view, client, router };
}

const cards = () => screen.getAllByRole('listitem').map((item) => within(item).getByRole('link'));

describe('the Settings hub', () => {
  it('lists the shell’s Profile, Appearance, Region and Home sections and each module’s sections, with what they open', () => {
    renderHub();

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(cards().map((card) => card.getAttribute('href'))).toEqual([
      '/settings/profile',
      '/settings/appearance',
      '/settings/region',
      '/settings/home',
      '/settings/assistant',
      '/settings/categories',
      '/settings/tags',
      '/settings/family',
    ]);
    expect(cards()[0]).toHaveTextContent('Profile');
    expect(cards()[1]).toHaveTextContent('Appearance');
    expect(cards()[1]).toHaveTextContent('Light, dark or follow your device.');
    expect(cards()[2]).toHaveTextContent('Region');
    expect(cards()[3]).toHaveTextContent('Home');
    expect(cards()[4]).toHaveTextContent('Assistant');
    expect(cards()[5]).toHaveTextContent('Categories and limits');
  });

  it('puts every section in order, the shell’s among the modules’', () => {
    renderHub([...webModules, extra]);

    expect(cards().map((card) => card.getAttribute('href'))).toEqual([
      '/settings/zeta',
      '/settings/profile',
      '/settings/appearance',
      '/settings/region',
      '/settings/home',
      '/settings/alpha',
      '/settings/assistant',
      '/settings/categories',
      '/settings/tags',
      '/settings/family',
    ]);
  });

  it('opens a section’s page from its card, and the page links back to the hub', async () => {
    const user = userEvent.setup();
    const { router } = renderHub();

    await user.click(screen.getByRole('link', { name: /Appearance/ }));

    expect(router.state.location.pathname).toBe('/settings/appearance');
    expect(await screen.findByRole('heading', { level: 1, name: 'Appearance' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    expect(router.state.location.pathname).toBe('/settings');
  });

  it('opens a module’s section page', async () => {
    const user = userEvent.setup();
    renderHub();

    await user.click(screen.getByRole('link', { name: /Categories and limits/ }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Categories page' })).toBeInTheDocument();
  });
});

describe('Log out', () => {
  const LOGOUT = 'POST /api/auth/logout';

  it('ends the session, forgets every loaded list and goes to the login page', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({ [LOGOUT]: jsonResponse(204) });
    const { client } = renderHub();
    client.setQueryData(['accounts'], [{ id: 'a' }]);
    expect(client.getQueryCache().getAll().length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(requestsTo(fetchMock, LOGOUT)).toHaveLength(1);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('goes to the login page when the session had already ended', async () => {
    const user = userEvent.setup();
    mockApi({ [LOGOUT]: jsonResponse(401, { error: 'unauthorized' }) });
    renderHub();

    await user.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });

  it('stays and says so when the server cannot be reached', async () => {
    const user = userEvent.setup();
    mockApi({ [LOGOUT]: new Error('offline') });
    renderHub();

    await user.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('Couldn’t log out. Try again.')).toBeInTheDocument();
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled();
  });
});
