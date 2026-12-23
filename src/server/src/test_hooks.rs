//! For the black-box tests only (the `test-hooks` feature, never in a release build). Each request may carry a fixed
//! moment (`x-test-now`), environment overrides (`x-test-env`, JSON) and the test app it belongs to (`x-test-app`, so
//! login counters and caches start fresh); outbound HTTP goes to `x-test-upstream`, where the test answers it.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Request, State};
use axum::middleware::{Next, from_fn};
use axum::response::Response;
use axum::routing::post;
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::{MODULES, boot_modules, seed_new_user};
use crate::scope::Scope;
use crate::web::{header_text, ok};

#[derive(Default)]
struct Context {
    now: Option<DateTime<Utc>>,
    app: String,
    env: HashMap<String, String>,
    upstream: Option<String>,
    secure: bool,
    /// Wallets the request handed to the sync queue, which is asleep in tests.
    enqueued: Mutex<Vec<Uuid>>,
}

tokio::task_local! {
    static CONTEXT: Arc<Context>;
}

fn current<T>(read: impl FnOnce(&Context) -> T) -> Option<T> {
    CONTEXT.try_with(|context| read(context)).ok()
}

pub fn now() -> Option<DateTime<Utc>> {
    current(|context| context.now).flatten()
}

pub fn env(key: &str) -> Option<String> {
    current(|context| context.env.get(key).cloned()).flatten()
}

/// The key with the test app in front, so each test app has its own counters and caches.
pub fn own(key: &str) -> String {
    format!("{}|{key}", current(|context| context.app.clone()).unwrap_or_default())
}

/// Where outbound HTTP goes instead of the real address: the test's own server and the app the call belongs to.
pub fn upstream() -> Option<(String, String)> {
    current(|context| Some((context.upstream.clone()?, context.app.clone()))).flatten()
}

/// Whether the test asked for `Secure` cookies.
pub fn secure() -> bool {
    current(|context| context.secure).unwrap_or(false)
}

/// Notes a wallet the sync queue was given; the answer's `x-test-enqueued` lists them. True inside a test's request,
/// where nothing must really sync.
pub fn note_enqueued(wallet: Uuid) -> bool {
    current(|context| context.enqueued.lock().expect("no holder panics").push(wallet)).is_some()
}

/// The test's fake price client: `call` is `current` (the ids) or `historical` (`{ id, at }` pairs), and the answer is
/// its map, or an error when the fake threw. None outside a test's request.
pub async fn fake_prices(call: &str, ask: Value) -> Option<Result<HashMap<String, f64>, String>> {
    let (url, app) = upstream()?;
    let request =
        reqwest::Client::new().post(url).header("x-test-url", format!("prices:{call}")).header("x-test-app", app);
    let answer = async { request.json(&ask).send().await?.json::<Value>().await };
    Some(match answer.await {
        Ok(answer) if answer["error"].is_string() => Err(answer["error"].as_str().unwrap_or_default().to_string()),
        Ok(answer) => serde_json::from_value(answer).map_err(|error| error.to_string()),
        Err(error) => Err(error.to_string()),
    })
}

/// The test's fake chain provider: `call` is `holdings` or `history`, and the answer is what the provider reads, or
/// `{ error, kind }` when the fake threw. None outside a test's request.
pub async fn fake_chain(call: &str, ask: Value) -> Option<Value> {
    let (url, app) = upstream()?;
    let request =
        reqwest::Client::new().post(url).header("x-test-url", format!("chain:{call}")).header("x-test-app", app);
    let answer = async { request.json(&ask).send().await?.json().await };
    Some(answer.await.unwrap_or_else(|error: reqwest::Error| json!({ "error": error.to_string(), "kind": "other" })))
}

/// Reads a moment a fake wrote as ISO text.
pub fn moment<'de, D: serde::Deserializer<'de>>(input: D) -> Result<DateTime<Utc>, D::Error> {
    let text = String::deserialize(input)?;
    text.parse().map_err(serde::de::Error::custom)
}

/// `work` with this request's test context, for a task of its own.
pub fn carry<F: Future>(work: F) -> impl Future<Output = F::Output> {
    let context = CONTEXT.try_with(Arc::clone).unwrap_or_default();
    CONTEXT.scope(context, work)
}

async fn read_context(request: Request, next: Next) -> Response {
    let headers = request.headers();
    let context = Context {
        now: header_text(headers, "x-test-now").and_then(|now| now.parse().ok()),
        app: header_text(headers, "x-test-app").unwrap_or_default(),
        env: header_text(headers, "x-test-env").and_then(|env| serde_json::from_str(&env).ok()).unwrap_or_default(),
        upstream: header_text(headers, "x-test-upstream"),
        secure: headers.contains_key("x-test-secure"),
        enqueued: Mutex::default(),
    };
    let context = Arc::new(context);
    let mut response = CONTEXT.scope(context.clone(), next.run(request)).await;
    let enqueued: Vec<String> =
        context.enqueued.lock().expect("no holder panics").iter().map(Uuid::to_string).collect();
    if let Ok(list) = enqueued.join(",").parse()
        && !enqueued.is_empty()
    {
        response.headers_mut().insert("x-test-enqueued", list);
    }
    response
}

/// `POST /__test/<op>`: what the tests can't reach over the API.
pub fn mount(app: Router<Deps>) -> Router<Deps> {
    app.route("/__test/seed-user", post(seed_user))
        .route("/__test/boot", post(boot))
        .route("/__test/job", post(job))
        .route("/__test/sync", post(sync))
        .layer(from_fn(read_context))
}

async fn seed_user(State(deps): State<Deps>, raw: String) -> Res<Response> {
    let user: Uuid = raw.parse().map_err(ApiError::other)?;
    seed_new_user(&mut *deps.db.acquire().await?, Scope::new(deps.clock, user, None)).await?;
    ok(json!({}))
}

async fn boot(State(deps): State<Deps>, body: String) -> Res<Response> {
    boot_modules(&deps, body != "off").await?;
    ok(json!({}))
}

/// `{ module, name, start }`: one job's run, or its `at_start`. Answers the error it ended with, if any.
async fn job(State(deps): State<Deps>, raw: String) -> Res<Response> {
    let wanted: Value = serde_json::from_str(&raw).map_err(ApiError::other)?;
    let module = MODULES.iter().find(|module| wanted["module"] == module.id).ok_or_else(ApiError::not_found)?;
    let job = module.jobs.iter().find(|job| wanted["name"] == job.name).ok_or_else(ApiError::not_found)?;
    let work = if wanted["start"] == true { job.at_start } else { Some(job.run) };
    let result = match work {
        Some(work) => work(deps).await,
        None => Ok(()),
    };
    ok(json!({ "error": result.err().map(|error| error.to_string()) }))
}

/// One run of a wallet's sync, by its id. Answers whether it has history left.
async fn sync(State(deps): State<Deps>, raw: String) -> Res<Response> {
    let wallet: Uuid = raw.parse().map_err(ApiError::other)?;
    ok(json!({ "more": deps.crypto.syncer.sync_wallet(wallet).await }))
}
