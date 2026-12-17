import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({ DATABASE_URL: 'postgres://x', ...extra });

describe('loadConfig APP_TZ', () => {
  it('defaults to Asia/Baku', () => {
    expect(loadConfig(env()).appTz).toBe('Asia/Baku');
  });

  it('accepts a valid time zone', () => {
    expect(loadConfig(env({ APP_TZ: 'Europe/London' })).appTz).toBe('Europe/London');
  });

  it('throws a clear error for an unknown time zone', () => {
    expect(() => loadConfig(env({ APP_TZ: 'Mars/Olympus' }))).toThrow(
      'APP_TZ "Mars/Olympus" is not a valid time zone.',
    );
  });
});

describe('loadConfig MAGNETARY_JOBS', () => {
  it('turns jobs off only for MAGNETARY_JOBS=off', () => {
    expect(loadConfig(env()).jobsEnabled).toBe(true);
    expect(loadConfig(env({ MAGNETARY_JOBS: '' })).jobsEnabled).toBe(true);
    expect(loadConfig(env({ MAGNETARY_JOBS: 'on' })).jobsEnabled).toBe(true);
    expect(loadConfig(env({ MAGNETARY_JOBS: 'off' })).jobsEnabled).toBe(false);
  });
});
