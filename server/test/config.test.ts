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
    expect(() => loadConfig(env({ APP_TZ: 'Mars/Olympus' }))).toThrow('APP_TZ "Mars/Olympus" is not a valid time zone.');
  });
});

describe('loadConfig crypto settings', () => {
  it('defaults the keys to null and the URLs to the live providers', () => {
    const config = loadConfig(env());
    expect(config.heliusApiKey).toBeNull();
    expect(config.alchemyApiKey).toBeNull();
    expect(config.heliusRpcUrl).toBe('https://mainnet.helius-rpc.com');
    expect(config.alchemyUrlTemplate).toBe('https://{slug}.g.alchemy.com/v2');
    expect(config.llamaUrl).toBe('https://coins.llama.fi');
  });

  it('reads the keys and the URL overrides', () => {
    const config = loadConfig(
      env({
        HELIUS_API_KEY: 'h',
        ALCHEMY_API_KEY: 'a',
        HELIUS_RPC_URL: 'http://127.0.0.1:1',
        ALCHEMY_URL_TEMPLATE: 'http://127.0.0.1:2/{slug}',
        LLAMA_URL: 'http://127.0.0.1:3',
      }),
    );
    expect(config).toMatchObject({
      heliusApiKey: 'h',
      alchemyApiKey: 'a',
      heliusRpcUrl: 'http://127.0.0.1:1',
      alchemyUrlTemplate: 'http://127.0.0.1:2/{slug}',
      llamaUrl: 'http://127.0.0.1:3',
    });
  });

  it('treats an empty key as missing', () => {
    const config = loadConfig(env({ HELIUS_API_KEY: '', ALCHEMY_API_KEY: '' }));
    expect(config.heliusApiKey).toBeNull();
    expect(config.alchemyApiKey).toBeNull();
  });
});

describe('loadConfig BOARD_JOBS', () => {
  it('turns jobs off only for BOARD_JOBS=off', () => {
    expect(loadConfig(env()).jobsEnabled).toBe(true);
    expect(loadConfig(env({ BOARD_JOBS: '' })).jobsEnabled).toBe(true);
    expect(loadConfig(env({ BOARD_JOBS: 'on' })).jobsEnabled).toBe(true);
    expect(loadConfig(env({ BOARD_JOBS: 'off' })).jobsEnabled).toBe(false);
  });
});
