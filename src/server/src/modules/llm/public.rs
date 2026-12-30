//! What other modules may use from the llm module: the one way a feature reaches the model, and what an assistant is.

use futures::stream::{self, BoxStream};
use futures::{FutureExt, StreamExt, TryStreamExt};
use serde::de::DeserializeOwned;

pub use super::assistant::Assistant;
use super::usage::{add_usage, month_tokens};
use crate::auth::settings::load_settings;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::llm::{ChatEvent, ChatRequest, ExtractRequest, Llm, LlmUsage, WriteRequest};
use crate::scope::Scope;

/// The model for one person's request. Each call first answers 429 `llm_limit_reached` once their month's tokens reach
/// the limit (one call may run past it), then counts its own tokens, turn by turn, so those of an answer that fails
/// validation (or of a retry) still count.
#[derive(Clone)]
pub struct ScopedLlm {
    deps: Deps,
    llm: Llm,
    scope: Scope,
}

/// What the assistant does, each with its own switch in Settings → Assistant.
#[derive(Clone, Copy)]
pub enum Feature {
    Expenses,
    Screenshots,
    Reviews,
}

/// 503 `llm_unavailable` without `LLM_PROVIDER`, 409 `llm_off` while the person's switch or the feature's is off. Every feature goes
/// through this, so none can skip the switch or the limit. Takes connections from the pool itself, so hold none while
/// calling it.
pub async fn scoped_llm(deps: &Deps, scope: Scope, feature: Feature) -> Res<ScopedLlm> {
    let llm = deps.llm.clone().ok_or_else(|| ApiError::new(503, "llm_unavailable"))?;
    let switches = load_settings(&mut *deps.db.acquire().await?, scope.user_id).await?.llm;
    let on = match feature {
        Feature::Expenses => switches.expenses,
        Feature::Screenshots => switches.screenshots,
        Feature::Reviews => switches.reviews,
    };
    if !(switches.enabled && on) {
        return Err(ApiError::new(409, "llm_off"));
    }
    Ok(ScopedLlm { deps: deps.clone(), llm, scope })
}

impl ScopedLlm {
    async fn under_limit(&self) -> Res<()> {
        let used = month_tokens(&mut *self.deps.db.acquire().await?, self.scope).await?;
        if used >= self.llm.monthly_tokens() {
            return Err(ApiError::new(429, "llm_limit_reached"));
        }
        Ok(())
    }

    async fn count(&self, usage: LlmUsage) -> Res<()> {
        add_usage(&mut *self.deps.db.acquire().await?, self.scope, usage).await
    }

    /// The answer as it is written, with the tools the model runs on the way.
    pub fn chat<'a>(&self, request: ChatRequest<'a>) -> BoxStream<'a, Res<ChatEvent>> {
        let this = self.clone();
        let events = async move {
            this.under_limit().await?;
            let events = this.llm.chat(request);
            Ok::<_, ApiError>(events.and_then(move |event| {
                let this = this.clone();
                async move {
                    if let ChatEvent::Usage(usage) = event {
                        this.count(usage).await?;
                    }
                    Ok(event)
                }
            }))
        };
        stream::once(events).try_flatten().boxed()
    }

    /// One JSON answer in the shape of the request's schema.
    pub async fn extract<T: DeserializeOwned>(&self, request: ExtractRequest<'_>) -> Res<T> {
        self.under_limit().await?;
        self.llm.extract_counted(request, &|usage| self.count(usage).boxed()).await
    }

    /// One plain text answer.
    pub async fn write(&self, request: WriteRequest) -> Res<String> {
        self.under_limit().await?;
        self.llm.write(request, &|usage| self.count(usage).boxed()).await
    }
}
