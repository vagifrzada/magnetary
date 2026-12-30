//! The router: health, login and one-time links are public; everything else under /api needs a session.

use std::time::Duration;

use axum::Router;
use axum::extract::{Request, State};
use axum::http::uri::PathAndQuery;
use axum::http::{HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{Next, from_fn, from_fn_with_state, map_request};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use percent_encoding::percent_decode_str;
use serde_json::json;

use crate::auth;
use crate::auth::sessions::{authenticate, require_auth};
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::live::{self, VERSION_HEADER, note_change};
use crate::modules::MODULES;
use crate::web::{answer, etag, header_text, read_body, run_to_completion};

pub fn create_app(deps: Deps) -> Router {
    let mut modules = Router::new();
    for module in MODULES {
        if let Some(router) = module.router {
            modules = modules.nest(&format!("/api/{}", module.id), router());
        }
    }
    let private = Router::new()
        .nest("/api/account", auth::account_routes::router())
        .nest("/api/admin", auth::admin_routes::router())
        .merge(live::router())
        .merge(modules.layer(from_fn_with_state(deps.clone(), note_change)));
    let private =
        private.method_not_allowed_fallback(nothing_here).layer(from_fn_with_state(deps.clone(), require_auth));

    let app = Router::new()
        .route("/api/health", get(health))
        .nest("/api/auth", auth::routes::router())
        .method_not_allowed_fallback(unknown_method)
        .merge(private)
        .fallback(unknown)
        .layer(from_fn(read_body))
        .layer(from_fn(etag))
        .layer(from_fn(app_cors))
        .layer(from_fn(run_to_completion));
    #[cfg(feature = "test-hooks")]
    let app = crate::test_hooks::mount(app);
    // A router's own layers run once it has picked a route, so what comes before that is a router around it.
    Router::new().fallback_service(app.with_state(deps)).layer(from_fn(methods)).layer(map_request(usual_path))
}

/// The one path with a part whose capitals count: a one-time link's token.
const LINKS: &str = "/api/auth/links/";

/// A slash at the end and capitals make no difference to a path. 400 `bad_request` for one that is not text.
async fn usual_path(mut request: Request) -> Res<Request> {
    let path = request.uri().path();
    percent_decode_str(path).decode_utf8().map_err(|_| ApiError::new(400, "bad_request"))?;
    let mut usual = path.to_ascii_lowercase();
    if usual.starts_with(LINKS) {
        usual.replace_range(LINKS.len().., &path[LINKS.len()..]);
    }
    usual.truncate(usual.trim_end_matches('/').len().max(1));
    if usual != path {
        if let Some(query) = request.uri().query() {
            usual = format!("{usual}?{query}");
        }
        let mut parts = request.uri().clone().into_parts();
        parts.path_and_query = Some(PathAndQuery::try_from(usual).map_err(ApiError::other)?);
        *request.uri_mut() = Uri::from_parts(parts).map_err(ApiError::other)?;
    }
    Ok(request)
}

/// OPTIONS answers with the methods a path has; any other method it lacks is a plain 404.
async fn methods(request: Request, next: Next) -> Response {
    let asked = request.method() == Method::OPTIONS;
    let mut response = next.run(request).await;
    // The router names the methods only when it had no handler for this one.
    let allowed = response.headers_mut().remove(header::ALLOW);
    match allowed.as_ref().and_then(|allowed| allowed.to_str().ok()) {
        Some(allowed) if asked && response.status() == StatusCode::NOT_FOUND => {
            let allowed = allowed.replace(',', ", ");
            ([(header::ALLOW, allowed.clone())], allowed).into_response()
        }
        _ => response,
    }
}

/// Under the 3 seconds Docker's health check waits.
const HEALTH_TIMEOUT: Duration = Duration::from_secs(2);

async fn health(State(deps): State<Deps>) -> Res<Response> {
    let up = tokio::time::timeout(HEALTH_TIMEOUT, sqlx::query("select 1").execute(&deps.db)).await;
    let ok = matches!(up, Ok(Ok(_)));
    answer(if ok { 200 } else { 503 }, json!({ "ok": ok, "db": ok }))
}

async fn nothing_here() -> ApiError {
    ApiError::not_found()
}

/// A public path without this method. What it does have is no secret; the rest is as for a path no route has.
async fn unknown_method(state: State<Deps>, request: Request) -> ApiError {
    if request.method() == Method::OPTIONS { ApiError::not_found() } else { unknown(state, request).await }
}

/// A path no route has: 401 without a session, so it tells a stranger nothing, else 404.
async fn unknown(State(deps): State<Deps>, request: Request) -> ApiError {
    if request.uri().path().starts_with("/api") {
        let (parts, _) = request.into_parts();
        if let Err(error) = authenticate(&deps, &parts.headers).await {
            return error;
        }
    }
    ApiError::not_found()
}

/// Where the desktop app's pages come from: Tauri serves them as `tauri://localhost` on macOS and
/// `http(s)://tauri.localhost` on Windows. Only these may call the API from another origin.
const APP_ORIGINS: [&str; 3] = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];

/// CORS for the desktop app. It sends its session as an `Authorization: Bearer` header, never a cookie, so no
/// credentials are allowed and other sites gain nothing. A preflight from an app origin answers 204; any other origin
/// gets no CORS headers at all.
async fn app_cors(request: Request, next: Next) -> Response {
    let origin = header_text(request.headers(), "origin").filter(|origin| APP_ORIGINS.contains(&origin.as_str()));
    let preflight = origin.is_some() && request.method() == Method::OPTIONS;
    let mut response = if preflight { StatusCode::NO_CONTENT.into_response() } else { next.run(request).await };
    let headers = response.headers_mut();
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(origin) = origin.and_then(|origin| HeaderValue::from_str(&origin).ok()) {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::ACCESS_CONTROL_EXPOSE_HEADERS, HeaderValue::from_static(VERSION_HEADER));
    }
    if preflight {
        for (name, value) in [
            (header::ACCESS_CONTROL_ALLOW_METHODS, "GET, POST, PUT, PATCH, DELETE"),
            (header::ACCESS_CONTROL_ALLOW_HEADERS, "Authorization, Content-Type, X-Magnetary-Client"),
            (header::ACCESS_CONTROL_MAX_AGE, "600"),
        ] {
            headers.insert(name, HeaderValue::from_static(value));
        }
    }
    response
}
