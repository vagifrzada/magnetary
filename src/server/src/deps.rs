//! What every handler, job and tile gets: the database, the clock, outbound HTTP, the environment and the model.

use std::ops::Deref;
use std::sync::Arc;

use reqwest::{Client, Method, RequestBuilder};
use sqlx::PgPool;

use crate::auth::AuthState;
use crate::clock::Clock;
use crate::config::Env;
use crate::live::Live;
use crate::llm::Llm;
use crate::modules::crypto::runtime::CryptoRuntime;
use crate::storage::Storage;

/// Cheap to clone; derefs to its fields (`deps.db`, `deps.clock`).
#[derive(Clone)]
pub struct Deps(Arc<Inner>);

pub struct Inner {
    pub db: PgPool,
    /// The app's clock, in `APP_TZ`. Code about a person uses their scope's clock instead.
    pub clock: Clock,
    pub http: Http,
    pub env: Env,
    /// The model behind the `LLM_*` keys, None without `LLM_PROVIDER`. Features reach it only through the llm module's
    /// `scoped_llm`, which checks the person's switch and monthly limit and counts their use.
    pub llm: Option<Llm>,
    /// The bucket behind the `S3_*` keys, None without `S3_ENDPOINT`.
    pub storage: Option<Storage>,
    pub secure_cookies: bool,
    /// Failed-login counters and the city lookup's cache.
    pub auth: AuthState,
    /// Each person's open devices, told when something of theirs changes.
    pub live: Live,
    /// The wallet sync queue and the price client.
    pub crypto: CryptoRuntime,
}

impl Deref for Deps {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}

impl Deps {
    /// Fails on a bad `LLM_*` or `S3_*` value, so a typo stops the server at boot instead of on first use.
    pub fn new(db: PgPool, clock: Clock, env: Env, secure_cookies: bool) -> Result<Deps, String> {
        let http = Http::new();
        Ok(Deps(Arc::new(Inner {
            llm: Llm::from_env(&env, &http)?,
            storage: Storage::from_env(&env, &http)?,
            crypto: CryptoRuntime::new(&db, clock, &http, &env),
            auth: AuthState::default(),
            live: Live::default(),
            db,
            clock,
            http,
            env,
            secure_cookies,
        })))
    }
}

/// Outbound HTTP. Give every request a `.timeout(…)`, so a hung upstream can't stall a job.
#[derive(Clone)]
pub struct Http(Client);

impl Http {
    pub(crate) fn new() -> Http {
        // Some hosts refuse a request that names no client.
        Http(Client::builder().user_agent("node").build().expect("the HTTP client builds"))
    }

    pub fn get(&self, url: &str) -> RequestBuilder {
        self.request(Method::GET, url)
    }

    pub fn post(&self, url: &str) -> RequestBuilder {
        self.request(Method::POST, url)
    }

    pub fn request(&self, method: Method, url: &str) -> RequestBuilder {
        #[cfg(feature = "test-hooks")]
        if let Some((fake, app)) = crate::test_hooks::upstream() {
            return self.0.request(method, fake).header("x-test-url", url).header("x-test-app", app);
        }
        self.0.request(method, url)
    }
}

/// Why an outbound call failed, with the cause under it, for a log. The address is left out: it can hold what a person
/// typed.
pub fn failure_text(error: reqwest::Error) -> String {
    if error.is_timeout() {
        return "The operation was aborted due to timeout".to_string();
    }
    let error = error.without_url();
    let mut text = error.to_string();
    let mut cause = std::error::Error::source(&error);
    while let Some(error) = cause {
        text = format!("{text}: {error}");
        cause = error.source();
    }
    text
}
