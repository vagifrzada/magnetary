import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { DEFAULT_SETTINGS } from '@magnetary/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeProvider } from '../../lib/me';
import { applyStoredTheme } from '../../lib/theme';
import { resetThemedPage, stubColorScheme } from '../../lib/themeFixtures';
import { jsonResponse, ME_FIXTURE, mockApi, requestsTo } from '../../test-utils';
import { AppearancePage } from './AppearancePage';

let device: ReturnType<typeof stubColorScheme>;

const SAVED = { settings: DEFAULT_SETTINGS, timeZone: ME_FIXTURE.timeZone, defaults: ME_FIXTURE.defaults };
const SAVED_AZ = { ...SAVED, settings: { ...DEFAULT_SETTINGS, locale: 'az' as const } };
/** What the server answers a settings save with. */
let saved: typeof SAVED = SAVED;

beforeEach(() => {
  saved = SAVED;
  device = stubColorScheme('light');
});

afterEach(() => {
  device.restore();
  resetThemedPage();
  vi.unstubAllGlobals();
});

function renderPage() {
  applyStoredTheme();
  const fetchMock = mockApi({
    'PATCH /api/account/settings': () => jsonResponse(200, saved),
  });
  render(
    <MeProvider me={ME_FIXTURE}>
      <MemoryRouter>
        <AppearancePage />
      </MemoryRouter>
    </MeProvider>,
  );
  return Object.assign(within(screen.getByRole('group', { name: 'Color theme' })), { fetchMock });
}

const theme = () => document.documentElement.dataset.theme;

describe('AppearancePage', () => {
  it('offers System, Light and Dark, with System pressed when nothing is saved', () => {
    const group = renderPage();

    expect(group.getAllByRole('button').map((button) => button.textContent)).toEqual(['System', 'Light', 'Dark']);
    expect(group.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    expect(group.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  });

  it('starts on the saved choice', () => {
    window.localStorage.setItem('magnetary.theme', 'dark');

    const group = renderPage();

    expect(group.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(theme()).toBe('dark');
  });

  it('switches the page and saves the choice when a segment is pressed', async () => {
    const user = userEvent.setup();
    const group = renderPage();
    expect(theme()).toBe('light');

    await user.click(group.getByRole('button', { name: 'Dark' }));

    expect(theme()).toBe('dark');
    expect(window.localStorage.getItem('magnetary.theme')).toBe('dark');
    expect(group.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(group.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('makes System follow the device again, live', async () => {
    const user = userEvent.setup();
    const group = renderPage();
    await user.click(group.getByRole('button', { name: 'Light' }));
    device.set('dark');
    expect(theme()).toBe('light');

    await user.click(group.getByRole('button', { name: 'System' }));

    expect(theme()).toBe('dark');
    device.set('light');
    expect(theme()).toBe('light');
  });

  it('offers each language in its own name and saves the one chosen, then draws the page in it', async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderPage();
    const languages = within(screen.getByRole('group', { name: 'Language' }));
    expect(languages.getAllByRole('button').map((button) => button.textContent)).toEqual(['English', 'Azərbaycanca']);
    expect(languages.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    saved = SAVED_AZ;

    await user.click(languages.getByRole('button', { name: 'Azərbaycanca' }));

    expect(requestsTo(fetchMock, 'PATCH /api/account/settings')).toEqual([{ locale: 'az' }]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Görünüş' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Azərbaycanca' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('group', { name: 'Rəng teması' })).toBeInTheDocument();
  });
});
