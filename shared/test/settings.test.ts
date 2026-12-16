import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, readSettings, SettingsPatch } from '../src/settings';

describe('readSettings', () => {
  it('gives the defaults for nothing, an empty object or a non-object', () => {
    expect(readSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(readSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps the keys that are valid and defaults the ones that are not', () => {
    expect(readSettings({ currency: 'AZN', theme: 'sepia', timeZone: 'Not/AZone' })).toEqual({
      ...DEFAULT_SETTINGS,
      currency: 'AZN',
    });
  });

  it('keeps the tiles that still exist in the home layout and drops the removed ones', () => {
    const home = { hidden: ['weather-now', 'removed-tile', 'weather-now'], order: ['home-clock', 'gone'] };
    expect(readSettings({ home }).home).toEqual({ hidden: ['weather-now'], order: ['home-clock'] });
  });

  it('turns the automatic weather place on unless a stored boolean says otherwise', () => {
    expect(readSettings({}).weatherAuto).toBe(true);
    expect(readSettings({ weatherAuto: false }).weatherAuto).toBe(false);
    expect(readSettings({ weatherAuto: 'no' }).weatherAuto).toBe(true);
  });

  it('reads a stored place and zone', () => {
    const weather = { name: 'Berlin', latitude: 52.52, longitude: 13.41, timeZone: 'Europe/Berlin' };
    expect(readSettings({ weather, timeZone: 'Europe/Berlin' })).toMatchObject({ weather, timeZone: 'Europe/Berlin' });
  });
});

describe('SettingsPatch', () => {
  it('refuses an empty patch, an unknown key, a bad zone and an unknown tile', () => {
    expect(SettingsPatch.safeParse({}).success).toBe(false);
    expect(SettingsPatch.safeParse({ language: 'en' }).success).toBe(false);
    expect(SettingsPatch.safeParse({ locale: 'de' }).success).toBe(false);
    expect(SettingsPatch.safeParse({ locale: 'az' }).success).toBe(true);
    expect(SettingsPatch.safeParse({ timeZone: 'Mars/Base' }).success).toBe(false);
    expect(SettingsPatch.safeParse({ home: { hidden: ['nope'], order: [] } }).success).toBe(false);
    expect(SettingsPatch.safeParse({ timeZone: null }).success).toBe(true);
    expect(SettingsPatch.safeParse({ weatherAuto: false }).success).toBe(true);
  });
});
