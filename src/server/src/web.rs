//! What handlers take and answer. A handler looks like
//! `async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response>`, checks its input with a
//! schema (`body.parse(&GOAL_CREATE)?`), and answers with `ok`, `created` or `no_content`.

use std::convert::Infallible;
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{ConnectInfo, FromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use http_body_util::{BodyExt, LengthLimitError, Limited};
use percent_encoding::percent_decode_str;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use sha1::{Digest, Sha1};
use uuid::Uuid;

use crate::errors::{ApiError, Res};
use crate::schema::{Schema, uuid};
use crate::scope::Scope;
use crate::shared::text::read_json;

/// Writes numbers as JavaScript does, so `1.0` is `1`.
struct JsNumbers;

impl serde_json::ser::Formatter for JsNumbers {
    fn write_f64<W: ?Sized + io::Write>(&mut self, writer: &mut W, value: f64) -> io::Result<()> {
        if value.fract() == 0.0 && value.abs() < 1e15 {
            write!(writer, "{}", value as i64)
        } else {
            write!(writer, "{value}")
        }
    }
}

fn json_body(status: StatusCode, view: &impl Serialize) -> Res<Response> {
    let mut body = vec![];
    view.serialize(&mut serde_json::Serializer::with_formatter(&mut body, JsNumbers)).map_err(ApiError::other)?;
    Ok((status, [(header::CONTENT_TYPE, "application/json; charset=utf-8")], body).into_response())
}

/// 200 with a JSON body.
pub fn ok(view: impl Serialize) -> Res<Response> {
    json_body(StatusCode::OK, &view)
}

/// 201 for something new, 200 when a repeated request found it stored already.
pub fn created(view: impl Serialize, created: bool) -> Res<Response> {
    answer(if created { 201 } else { 200 }, view)
}

pub fn answer(status: u16, view: impl Serialize) -> Res<Response> {
    let status = StatusCode::from_u16(status).map_err(ApiError::other)?;
    json_body(status, &view)
}

pub fn no_content() -> Res<Response> {
    Ok(StatusCode::NO_CONTENT.into_response())
}

/// An id from the path; 400 `validation` when it is not a UUID.
pub fn id_param(text: &str) -> Res<Uuid> {
    uuid().parse(Some(&json!(text)))
}

/// Who made the request, set by `require_auth`. `time_zone` is the user's own, None for the app's.
#[derive(Clone, Debug)]
pub struct Auth {
    pub user_id: Uuid,
    pub session_id: Uuid,
    pub role: String,
    pub time_zone: Option<String>,
}

impl<S: Send + Sync> FromRequestParts<S> for Auth {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Res<Auth> {
        parts.extensions.get::<Auth>().cloned().ok_or_else(|| ApiError::new(401, "unauthorized"))
    }
}

impl FromRequestParts<crate::deps::Deps> for Scope {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, deps: &crate::deps::Deps) -> Res<Scope> {
        let auth = Auth::from_request_parts(parts, deps).await?;
        Ok(Scope::new(deps.clock, auth.user_id, auth.time_zone.as_deref()))
    }
}

/// The JSON body; None when the request had none (or another content type).
#[derive(Clone, Debug, Default)]
pub struct Body(pub Option<Arc<Value>>);

impl Body {
    pub fn value(&self) -> Option<&Value> {
        self.0.as_deref()
    }

    pub fn parse<T: DeserializeOwned>(&self, schema: &Schema) -> Res<T> {
        schema.parse(self.value())
    }
}

impl<S: Send + Sync> FromRequestParts<S> for Body {
    type Rejection = Infallible;
    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Body, Infallible> {
        Ok(parts.extensions.get::<Body>().cloned().unwrap_or_default())
    }
}

/// The query string as a JSON object of strings; a repeated key is an array.
#[derive(Clone, Debug)]
pub struct Query(pub Value);

impl Query {
    pub fn get(&self, key: &str) -> Option<&str> {
        self.0.get(key).and_then(Value::as_str)
    }

    pub fn parse<T: DeserializeOwned>(&self, schema: &Schema) -> Res<T> {
        schema.parse(Some(&self.0))
    }

    fn read(query: &str) -> Query {
        let mut found: Map<String, Value> = Map::new();
        let decode = |text: &str| percent_decode_str(&text.replace('+', " ")).decode_utf8_lossy().into_owned();
        for pair in query.split('&').filter(|pair| !pair.is_empty()) {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            let value = json!(decode(value));
            match found.get_mut(&decode(key)) {
                None => {
                    found.insert(decode(key), value);
                }
                Some(Value::Array(list)) => list.push(value),
                Some(first) => *first = json!([first.take(), value]),
            }
        }
        Query(Value::Object(found))
    }
}

impl<S: Send + Sync> FromRequestParts<S> for Query {
    type Rejection = Infallible;
    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Query, Infallible> {
        Ok(Query::read(parts.uri.query().unwrap_or("")))
    }
}

/// The client's address: the last hop Caddy wrote in X-Forwarded-For, else the connection's own.
pub struct ClientIp(pub String);

impl<S: Send + Sync> FromRequestParts<S> for ClientIp {
    type Rejection = Infallible;
    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<ClientIp, Infallible> {
        let forwarded = header_text(&parts.headers, "x-forwarded-for")
            .and_then(|list| list.rsplit(',').next().map(|ip| ip.trim().to_string()))
            .filter(|ip| !ip.is_empty());
        let direct = parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|info| info.0.ip().to_string());
        Ok(ClientIp(forwarded.or(direct).unwrap_or_default()))
    }
}

pub fn header_text(headers: &HeaderMap, name: &str) -> Option<String> {
    headers.get(name).map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned())
}

const BODY_LIMIT: usize = 100 * 1024;

/// A client that stops halfway through its body may not hold the request open for good.
const BODY_TIMEOUT: Duration = Duration::from_secs(60);

/// A body that is a file, for a handler that takes the whole `Request`; 413 `too_large` past `limit` bytes.
pub async fn read_file(request: Request, limit: usize, too_large: &'static str) -> Res<Bytes> {
    read_all(request.into_body(), limit, too_large).await
}

async fn read_all(body: axum::body::Body, limit: usize, too_large: &'static str) -> Res<Bytes> {
    let read = tokio::time::timeout(BODY_TIMEOUT, Limited::new(body, limit).collect());
    match read.await.map_err(|_| ApiError::new(408, "timeout"))? {
        Ok(collected) => Ok(collected.to_bytes()),
        Err(error) if error.is::<LengthLimitError>() => Err(ApiError::new(413, too_large)),
        Err(_) => Err(ApiError::new(400, "bad_request")),
    }
}

/// Reads a JSON body before anything else, so handlers find it in `Body`: 400 `invalid_json` for text that isn't a JSON
/// object or array, 413 `bad_request` past 100 KB, 408 `timeout` when it does not arrive in a minute.
pub async fn read_body(request: Request, next: Next) -> Result<Response, ApiError> {
    let is_json = header_text(request.headers(), "content-type")
        .and_then(|kind| kind.split(';').next().map(|kind| kind.trim().eq_ignore_ascii_case("application/json")))
        .unwrap_or(false);
    if !is_json {
        return Ok(next.run(request).await);
    }
    let (mut parts, body) = request.into_parts();
    let bytes = read_all(body, BODY_LIMIT, "bad_request").await?;
    let text = String::from_utf8_lossy(&bytes);
    let value = match text.trim_start_matches('\u{feff}') {
        // A client that says JSON and sends nothing means no fields.
        "" => json!({}),
        text => read_json(text)
            .filter(|value| value.is_object() || value.is_array())
            .ok_or_else(|| ApiError::new(400, "invalid_json"))?,
    };
    parts.extensions.insert(Body(Some(Arc::new(value))));
    Ok(next.run(Request::from_parts(parts, axum::body::Body::empty())).await)
}

/// Finishes a request even when its client goes away (a note saved while the app quits), and turns a panic into a 500.
pub async fn run_to_completion(request: Request, next: Next) -> Response {
    let work = next.run(request);
    #[cfg(feature = "test-hooks")]
    let work = crate::test_hooks::carry(work);
    match tokio::spawn(work).await {
        Ok(response) => response,
        Err(error) => ApiError::other(format!("a handler stopped: {error}")).into_response(),
    }
}

/// A weak ETag on every JSON answer to a GET, and 304 when the browser already has it. A stream goes out as it comes.
pub async fn etag(request: Request, next: Next) -> Response {
    let known = header_text(request.headers(), "if-none-match");
    let fresh_only = header_text(request.headers(), "cache-control").is_some_and(|value| value.contains("no-cache"));
    let is_get = request.method() == Method::GET;
    let response = next.run(request).await;
    let streams = header_text(response.headers(), "content-type").is_some_and(|kind| kind == "text/event-stream");
    if !is_get || streams || !response.status().is_success() {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    let Ok(collected) = body.collect().await else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let bytes = collected.to_bytes();
    let hash = STANDARD.encode(Sha1::digest(&bytes));
    let tag = format!("W/\"{:x}-{}\"", bytes.len(), &hash[..27]);
    if let Ok(value) = HeaderValue::from_str(&tag) {
        parts.headers.insert(header::ETAG, value);
    }
    let matches = known.is_some_and(|known| {
        known.split(',').any(|one| one.trim() == "*" || one.trim().trim_start_matches("W/") == &tag[2..])
    });
    if matches && !fresh_only {
        parts.status = StatusCode::NOT_MODIFIED;
        parts.headers.remove(header::CONTENT_TYPE);
        parts.headers.remove(header::CONTENT_LENGTH);
        return Response::from_parts(parts, axum::body::Body::empty());
    }
    Response::from_parts(parts, axum::body::Body::from(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries_read_like_express() {
        let query = Query::read("a=1&b=x%20y+z&b=2&c&=&%C9%99=%C5%9F");
        assert_eq!(query.0, json!({ "a": "1", "b": ["x y z", "2"], "c": "", "": "", "ə": "ş" }));
    }
}
