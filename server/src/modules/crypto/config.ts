import type { ModuleEnv } from '../types';

export type CryptoConfig = {
  /** Alchemy serves both families: Solana and the EVM chains. */
  alchemyApiKey: string | null;
  /** `{slug}` is replaced by the chain's Alchemy network name (`solana-mainnet`, `eth-mainnet`). */
  alchemyUrlTemplate: string;
  llamaUrl: string;
};

/** The crypto module's own keys and provider URLs. A key left out or empty is null, and its provider reports it missing. */
export function cryptoConfig(env: ModuleEnv): CryptoConfig {
  return {
    alchemyApiKey: env.ALCHEMY_API_KEY || null,
    alchemyUrlTemplate: env.ALCHEMY_URL_TEMPLATE || 'https://{slug}.g.alchemy.com/v2',
    llamaUrl: env.LLAMA_URL || 'https://coins.llama.fi',
  };
}
