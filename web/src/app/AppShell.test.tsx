import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyBoardRoutes, jsonResponse, mockApi } from '../test-utils';
import {
  emptyAccountsAndSettingsRoutes,
  NO_ACCOUNTS,
  NO_BILLS,
  NO_CATEGORIES,
} from './emptyPageRoutes';
import { routes } from './router';

function renderApp(path = '/') {
  mockApi({
    'GET /api/auth/me': jsonResponse(200, { ok: true }),
    ...emptyBoardRoutes(),
    ...emptyAccountsAndSettingsRoutes(),
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AppShell', () => {
  it('shows the currency switch on the left and today in Baku on the right of the top bar', async () => {
    renderApp();

    const topBar = await screen.findByRole('banner');
    const switchGroup = within(topBar).getByRole('group', { name: 'Display currency' });
    const date = within(topBar).getByText('Tue, Dec 8');
    expect(
      switchGroup.compareDocumentPosition(date) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('updates the date in the top bar when the phone resumes on the next day', async () => {
    renderApp();
    const topBar = await screen.findByRole('banner');
    expect(within(topBar).getByText('Tue, Dec 8')).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-12-09T05:00:00Z'));
    document.dispatchEvent(new Event('visibilitychange'));

    expect(await within(topBar).findByText('Wed, Dec 9')).toBeInTheDocument();
  });

  it('keeps the chosen currency when moving between pages', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'AZN' }));
    await user.click(screen.getByRole('link', { name: 'Days' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Days' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('has a bottom nav with Board, Transactions, Days, Accounts and More', async () => {
    renderApp();

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Board', 'Transactions', 'Days', 'Accounts']);
    expect(within(nav).getByRole('button', { name: 'More' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('marks the current page in the nav', async () => {
    renderApp('/transactions');

    await screen.findByRole('heading', { level: 1, name: 'Transactions' });
    expect(screen.getByRole('link', { name: 'Transactions' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Board' })).not.toHaveAttribute('aria-current');
  });

  it('moves between pages from the nav', async () => {
    const user = userEvent.setup();
    const router = renderApp();

    await user.click(await screen.findByRole('link', { name: 'Accounts' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accounts');
    expect(await screen.findByText(NO_ACCOUNTS)).toBeInTheDocument();
  });

  it('opens Settings from More and shows its empty lists', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('link', { name: 'Settings' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(await screen.findByText(NO_CATEGORIES)).toBeInTheDocument();
    expect(await screen.findByText(NO_BILLS)).toBeInTheDocument();
  });

  it('opens Spending and Settings from More and closes the menu after choosing', async () => {
    const user = userEvent.setup();
    const router = renderApp();
    const more = await screen.findByRole('button', { name: 'More' });
    expect(screen.queryByRole('link', { name: 'Spending' })).not.toBeInTheDocument();

    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Spending' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Spending' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/spending');
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument(),
    );
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the More menu on Escape and returns focus to the button', async () => {
    const user = userEvent.setup();
    renderApp();
    const more = await screen.findByRole('button', { name: 'More' });

    await user.click(more);
    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Spending' })).not.toBeInTheDocument(),
    );
    expect(more).toHaveFocus();
  });

  it('closes the More menu when the user taps outside it', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'More' }));
    await user.click(screen.getByTestId('more-backdrop'));

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Spending' })).not.toBeInTheDocument(),
    );
  });

  it('has an empty polite status region where toasts appear', async () => {
    renderApp();

    await screen.findByRole('banner');
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
  });

  it('shows an Add expense button that does nothing yet', async () => {
    const user = userEvent.setup();
    const router = renderApp();

    const button = await screen.findByRole('button', { name: 'Add expense' });
    await user.click(button);

    expect(router.state.location.pathname).toBe('/');
    expect(button).toBeInTheDocument();
  });
});
