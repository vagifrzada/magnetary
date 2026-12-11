import type { ModuleEnv } from '../types';

export type CryptoConfig = {
  heliusApiKey: string | null;
  alchemyApiKey: string | null;
  heliusRpcUrl: string;
  /** `{slug}` is replaced by the chain's Alchemy network name. */
  alchemyUrlTemplate: string;
  llamaUrl: string;
};

/** The crypto module's own keys and provider URLs. A key left out or empty is null, and its provider reports it missing. */
export function cryptoConfig(env: ModuleEnv): CryptoConfig {
  return {
    heliusApiKey: env.HELIUS_API_KEY || null,
    alchemyApiKey: env.ALCHEMY_API_KEY || null,
    heliusRpcUrl: env.HELIUS_RPC_URL || 'https://mainnet.helius-rpc.com',
    alchemyUrlTemplate: env.ALCHEMY_URL_TEMPLATE || 'https://{slug}.g.alchemy.com/v2',
    llamaUrl: env.LLAMA_URL || 'https://coins.llama.fi',
  };
}
