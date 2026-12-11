import { describe, expect, it } from 'vitest';
import { cryptoConfig } from '../src/modules/crypto/config';

describe('cryptoConfig', () => {
  it('defaults the keys to null and the URLs to the live providers', () => {
    expect(cryptoConfig({})).toEqual({
      heliusApiKey: null,
      alchemyApiKey: null,
      heliusRpcUrl: 'https://mainnet.helius-rpc.com',
      alchemyUrlTemplate: 'https://{slug}.g.alchemy.com/v2',
      llamaUrl: 'https://coins.llama.fi',
    });
  });

  it('reads the keys and the URL overrides', () => {
    expect(
      cryptoConfig({
        HELIUS_API_KEY: 'h',
        ALCHEMY_API_KEY: 'a',
        HELIUS_RPC_URL: 'http://127.0.0.1:1',
        ALCHEMY_URL_TEMPLATE: 'http://127.0.0.1:2/{slug}',
        LLAMA_URL: 'http://127.0.0.1:3',
      }),
    ).toEqual({
      heliusApiKey: 'h',
      alchemyApiKey: 'a',
      heliusRpcUrl: 'http://127.0.0.1:1',
      alchemyUrlTemplate: 'http://127.0.0.1:2/{slug}',
      llamaUrl: 'http://127.0.0.1:3',
    });
  });

  it('treats an empty key or URL as missing', () => {
    const config = cryptoConfig({ HELIUS_API_KEY: '', ALCHEMY_API_KEY: '', HELIUS_RPC_URL: '', LLAMA_URL: '' });
    expect(config.heliusApiKey).toBeNull();
    expect(config.alchemyApiKey).toBeNull();
    expect(config.heliusRpcUrl).toBe('https://mainnet.helius-rpc.com');
    expect(config.llamaUrl).toBe('https://coins.llama.fi');
  });
});
