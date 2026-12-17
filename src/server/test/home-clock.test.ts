import { DEFAULT_SETTINGS } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { effectiveTimeZone } from '../src/auth/settings';
import { clockTile } from '../src/modules/home/tiles';
import { moduleDepsOf } from '../src/modules/runtime';
import { testDeps } from './helpers';
import type { Scope } from '../src/modules/scope';

/** This tile reads shared data only, so no user's scope is needed. */
const SHARED_SCOPE = { userId: 'nobody' } as Scope;

const load = async (env: Record<string, string>, timeZone: string | null = null) => {
  const settings = { ...DEFAULT_SETTINGS, timeZone };
  return clockTile.load(moduleDepsOf(await testDeps({ env }), []), {
    today: '2026-12-08',
    currency: 'USD',
    scope: SHARED_SCOPE,
    settings,
    timeZone: effectiveTimeZone(settings, env),
  });
};

describe('the clock tile', () => {
  it('answers the zone in APP_TZ', async () => {
    expect(await load({ APP_TZ: 'Asia/Tbilisi' })).toEqual({ timeZone: 'Asia/Tbilisi' });
  });

  it('answers Baku when APP_TZ is unset or empty', async () => {
    expect(await load({})).toEqual({ timeZone: 'Asia/Baku' });
    expect(await load({ APP_TZ: '' })).toEqual({ timeZone: 'Asia/Baku' });
  });

  it("answers the user's own zone over APP_TZ", async () => {
    expect(await load({ APP_TZ: 'Asia/Tbilisi' }, 'America/New_York')).toEqual({ timeZone: 'America/New_York' });
  });
});
