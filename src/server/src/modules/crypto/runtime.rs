//! The price client and the sync queue, built once and shared by the routes and the jobs.

use std::sync::Arc;

use futures::FutureExt;
use sqlx::PgPool;

use super::evm::EvmProvider;
use super::http::{Client, Fetch};
use super::prices::PriceClient;
use super::queue::SyncQueue;
use super::solana::SolanaProvider;
use super::sync::Syncer;
use crate::clock::Clock;
use crate::config::Env;
use crate::deps::Http;

pub struct CryptoRuntime {
    pub queue: SyncQueue,
    pub prices: PriceClient,
    #[cfg(feature = "test-hooks")]
    pub syncer: Arc<Syncer>,
}

impl CryptoRuntime {
    pub fn new(db: &PgPool, clock: Clock, http: &Http, env: &Env) -> CryptoRuntime {
        let providers = Providers::new(&Fetch::over(http), env, Some(db.clone()));
        let prices = providers.prices.clone();
        let Providers { solana, evm, .. } = providers;
        let syncer = Arc::new(Syncer { db: db.clone(), clock, solana, evm, prices: prices.clone() });
        #[cfg(feature = "test-hooks")]
        let test_syncer = syncer.clone();
        let queue = SyncQueue::new(move |wallet| {
            let syncer = syncer.clone();
            async move { syncer.sync_wallet(wallet).await }.boxed()
        });
        CryptoRuntime {
            queue,
            prices,
            #[cfg(feature = "test-hooks")]
            syncer: test_syncer,
        }
    }
}

/// Everyone the module calls. Alchemy serves both families: Solana and the EVM chains. The intervals stay well under
/// the providers' free tiers.
pub struct Providers {
    pub prices: PriceClient,
    pub solana: SolanaProvider,
    pub evm: EvmProvider,
}

impl Providers {
    /// A key left out is reported by the provider that needs it.
    pub fn new(fetch: &Fetch, env: &Env, cache: Option<PgPool>) -> Providers {
        let key = env.get("ALCHEMY_API_KEY");
        let alchemy = env.get("ALCHEMY_URL_TEMPLATE").unwrap_or_else(|| "https://{slug}.g.alchemy.com/v2".to_string());
        let llama = env.get("LLAMA_URL").unwrap_or_else(|| "https://coins.llama.fi".to_string());
        let prices = PriceClient::new(Client::new(fetch, 300), llama);
        Providers {
            solana: SolanaProvider {
                rpc: Client::new(fetch, 150),
                url: alchemy.replacen("{slug}", "solana-mainnet", 1),
                key: key.clone(),
                prices: prices.clone(),
            },
            evm: EvmProvider {
                transfers: Client::new(fetch, 450),
                rpc: Client::new(fetch, 100),
                url_template: alchemy,
                key,
                cache,
            },
            prices,
        }
    }
}
