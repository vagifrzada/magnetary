import { describe, expect, it } from 'vitest';
import { clockTile } from '../src/modules/home/tiles';
import { moduleDepsOf } from '../src/modules/runtime';
import { testDeps } from './helpers';

const load = async (env: Record<string, string>) =>
  clockTile.load(moduleDepsOf(await testDeps({ env }), []), { today: '2026-12-08', currency: 'USD' });

describe('the clock tile', () => {
  it('answers the zone in APP_TZ', async () => {
    expect(await load({ APP_TZ: 'Asia/Tbilisi' })).toEqual({ timeZone: 'Asia/Tbilisi' });
  });

  it('answers Baku when APP_TZ is unset or empty', async () => {
    expect(await load({})).toEqual({ timeZone: 'Asia/Baku' });
    expect(await load({ APP_TZ: '' })).toEqual({ timeZone: 'Asia/Baku' });
  });
});
