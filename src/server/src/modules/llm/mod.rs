//! The assistant: each person's monthly use, the gate every feature passes (`public.rs`) and the status the Settings
//! page shows. The model itself is `deps.llm`, from the wrapper in `src/llm`.

mod assistant;
pub mod probe;
pub mod public;
mod usage;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::get;
use serde::Serialize;

use super::ServerModule;
use crate::auth::settings::load_settings;
use crate::deps::Deps;
use crate::errors::Res;
use crate::llm::Llm;
use crate::scope::Scope;
use crate::web::ok;

pub const MODULE: ServerModule = ServerModule { router: Some(router), ..ServerModule::new("llm") };

fn router() -> Router<Deps> {
    Router::new().route("/status", get(status))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LlmStatus<'a> {
    /// The server has a model.
    available: bool,
    /// The person's switch.
    enabled: bool,
    audio: bool,
    provider: Option<&'a str>,
    /// Input plus output tokens this month.
    used_tokens: i64,
    /// Each person's limit; 0 without a model.
    monthly_tokens: i64,
}

async fn status(State(deps): State<Deps>, scope: Scope) -> Res<Response> {
    let mut conn = deps.db.acquire().await?;
    let settings = load_settings(&mut conn, scope.user_id).await?;
    let llm = deps.llm.as_ref();
    ok(LlmStatus {
        available: llm.is_some(),
        enabled: settings.llm.enabled,
        audio: llm.is_some_and(Llm::audio),
        provider: llm.map(Llm::label),
        used_tokens: usage::month_tokens(&mut conn, scope).await?,
        monthly_tokens: llm.map_or(0, Llm::monthly_tokens),
    })
}
