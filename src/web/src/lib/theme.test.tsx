import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyStoredTheme, setThemePreference, useResolvedTheme, useThemePreference } from './theme';
import { resetThemedPage, stubColorScheme } from './themeFixtures';

const KEY = 'magnetary.theme';
const theme = () => document.documentElement.dataset.theme;
const bar = () => document.head.querySelector('meta[name="theme-color"]')!.getAttribute('content');

let device: ReturnType<typeof stubColorScheme>;

beforeEach(() => {
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = '#0E3B43';
  document.head.append(meta);
});

afterEach(() => {
  device.restore();
  resetThemedPage();
});

describe('applyStoredTheme', () => {
  it('follows a dark device when nothing is saved, and a light one', () => {
    device = stubColorScheme('dark');
    applyStoredTheme();
    expect(theme()).toBe('dark');

    device.restore();
    device = stubColorScheme('light');
    applyStoredTheme();
    expect(theme()).toBe('light');
  });

  it('puts the saved choice on the page whatever the device says', () => {
    device = stubColorScheme('dark');
    window.localStorage.setItem(KEY, 'light');

    applyStoredTheme();

    expect(theme()).toBe('light');
  });

  it('treats a saved value it does not know as following the device', () => {
    device = stubColorScheme('dark');
    window.localStorage.setItem(KEY, 'sepia');

    applyStoredTheme();

    expect(theme()).toBe('dark');
    expect(renderHook(() => useThemePreference()).result.current[0]).toBe('system');
  });

  it('tints the browser bar with the resolved theme', () => {
    device = stubColorScheme('dark');
    applyStoredTheme();
    expect(bar()).toBe('#10151C');

    setThemePreference('light');
    expect(bar()).toBe('#0E3B43');
  });

  it('follows the device live while the choice is system, and stops following once it is forced', () => {
    device = stubColorScheme('light');
    applyStoredTheme();
    expect(theme()).toBe('light');

    device.set('dark');
    expect(theme()).toBe('dark');
    device.set('light');
    expect(theme()).toBe('light');

    setThemePreference('dark');
    device.set('light');
    expect(theme()).toBe('dark');
  });
});

describe('setThemePreference', () => {
  it('saves the choice and sets it on the page at once', () => {
    device = stubColorScheme('light');

    setThemePreference('dark');

    expect(window.localStorage.getItem(KEY)).toBe('dark');
    expect(theme()).toBe('dark');
  });

  it('resolves system against the device, and saves it so a reload follows the device', () => {
    device = stubColorScheme('dark');
    setThemePreference('light');

    setThemePreference('system');

    expect(window.localStorage.getItem(KEY)).toBe('system');
    expect(theme()).toBe('dark');
  });
});

describe('the theme hooks', () => {
  it('read back the saved choice and update when it changes', () => {
    device = stubColorScheme('light');
    window.localStorage.setItem(KEY, 'dark');
    const { result } = renderHook(() => ({ pref: useThemePreference(), resolved: useResolvedTheme() }));
    expect(result.current.pref[0]).toBe('dark');

    act(() => result.current.pref[1]('system'));

    expect(result.current.pref[0]).toBe('system');
    expect(result.current.resolved).toBe('light');
  });

  it('report the theme on the page, so a device change while on system reaches a mounted component', () => {
    device = stubColorScheme('light');
    applyStoredTheme();
    const { result } = renderHook(() => useResolvedTheme());
    expect(result.current).toBe('light');

    act(() => device.set('dark'));

    expect(result.current).toBe('dark');
  });
});
