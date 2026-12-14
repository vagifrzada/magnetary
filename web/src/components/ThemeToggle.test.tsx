import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyStoredTheme } from '../lib/theme';
import { resetThemedPage, stubColorScheme } from '../lib/themeFixtures';
import { ThemeToggle } from './ThemeToggle';

let device: ReturnType<typeof stubColorScheme>;

beforeEach(() => {
  device = stubColorScheme('light');
});

afterEach(() => {
  device.restore();
  resetThemedPage();
});

describe('ThemeToggle', () => {
  it('offers the dark theme on a light page and switches to it, saving the choice', async () => {
    const user = userEvent.setup();
    applyStoredTheme();
    render(<ThemeToggle />);

    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('magnetary.theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });

  it('switches back to light, and not back to following the device', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('magnetary.theme', 'dark');
    applyStoredTheme();
    render(<ThemeToggle />);

    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('magnetary.theme')).toBe('light');
  });

  it('shows the device’s theme when the choice is system, and follows it live', () => {
    device.restore();
    device = stubColorScheme('dark');
    applyStoredTheme();
    render(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();

    act(() => device.set('light'));

    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument();
  });
});
