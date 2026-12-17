import { describe, expect, it } from 'vitest';
import { cryptoConfig } from '../src/modules/crypto/config';

describe('cryptoConfig', () => {
  it('defaults the key to null and the URLs to the live providers', () => {
    expect(cryptoConfig({})).toEqual({
      alchemyApiKey: null,
      alchemyUrlTemplate: 'https://{slug}.g.alchemy.com/v2',
      llamaUrl: 'https://coins.llama.fi',
    });
  });

  it('reads the key and the URL overrides', () => {
    expect(
      cryptoConfig({
        ALCHEMY_API_KEY: 'a',
        ALCHEMY_URL_TEMPLATE: 'http://127.0.0.1:2/{slug}',
        LLAMA_URL: 'http://127.0.0.1:3',
      }),
    ).toEqual({
      alchemyApiKey: 'a',
      alchemyUrlTemplate: 'http://127.0.0.1:2/{slug}',
      llamaUrl: 'http://127.0.0.1:3',
    });
  });

  it('treats an empty key or URL as missing', () => {
    const config = cryptoConfig({ ALCHEMY_API_KEY: '', ALCHEMY_URL_TEMPLATE: '', LLAMA_URL: '' });
    expect(config.alchemyApiKey).toBeNull();
    expect(config.alchemyUrlTemplate).toBe('https://{slug}.g.alchemy.com/v2');
    expect(config.llamaUrl).toBe('https://coins.llama.fi');
  });
});
