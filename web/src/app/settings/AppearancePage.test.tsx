import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyStoredTheme } from '../../lib/theme';
import { resetThemedPage, stubColorScheme } from '../../lib/themeFixtures';
import { AppearancePage } from './AppearancePage';

let device: ReturnType<typeof stubColorScheme>;

beforeEach(() => {
  device = stubColorScheme('light');
});

afterEach(() => {
  device.restore();
  resetThemedPage();
});

function renderPage() {
  applyStoredTheme();
  render(
    <MemoryRouter>
      <AppearancePage />
    </MemoryRouter>,
  );
  return within(screen.getByRole('group', { name: 'Color theme' }));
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
});
