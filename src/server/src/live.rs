//! Tells a person's devices at once that something of theirs changed on another one. `GET /api/live` stays open and
//! sends a number each time one of their changes is saved (`note_change`); a device that sees a new number asks for what
//! it shows again. Only the number is sent, never what changed. The change's own answer carries it too
//! (`X-Magnetary-Version`), so the device that made it doesn't load everything twice.

use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::Mutex;
use std::time::Duration;

use axum::Router;
use axum::extract::{Request, State};
use axum::http::{HeaderValue, Method};
use axum::middleware::Next;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use chrono::Utc;
use futures::{StreamExt, stream};
use tokio::sync::watch;
use uuid::Uuid;

use crate::deps::Deps;
use crate::web::Auth;

pub const VERSION_HEADER: &str = "x-magnetary-version";

/// A line this often, so a device notices a laptop that fell asleep and the server one that left.
const HEARTBEAT: Duration = Duration::from_secs(10);

/// A stream ends after this long and the device opens another, which checks its session again.
const STREAM_LIFE: Duration = Duration::from_secs(30 * 60);

/// Requests that save nothing another device could show.
const QUIET: [&str; 2] = ["/api/money/drafts", "/api/trading/screenshots"];

/// Each person's change number, from the first time it is asked for.
pub struct Live {
    people: Mutex<HashMap<Uuid, watch::Sender<u64>>>,
    stopping: watch::Sender<bool>,
}

impl Default for Live {
    fn default() -> Live {
        Live { people: Mutex::default(), stopping: watch::Sender::new(false) }
    }
}

impl Live {
    fn person(&self, user: Uuid) -> watch::Sender<u64> {
        let mut people = self.people.lock().expect("no holder panics");
        // It starts at the moment, so a restarted server never repeats a number a device has seen.
        let start = || watch::Sender::new(Utc::now().timestamp_millis().unsigned_abs());
        people.entry(user).or_insert_with(start).clone()
    }

    /// Counts one more change of this person's, tells their devices and answers its number.
    fn changed(&self, user: Uuid) -> u64 {
        let mut version = 0;
        self.person(user).send_modify(|current| {
            *current += 1;
            version = *current;
        });
        version
    }

    /// Ends every open stream, so none holds up a server that is stopping.
    pub fn stop(&self) {
        self.stopping.send_replace(true);
    }
}

pub fn router() -> Router<Deps> {
    Router::new().route("/api/live", get(live))
}

/// The number as it is now, then each new one.
async fn live(State(deps): State<Deps>, auth: Auth) -> Response {
    let mut versions = deps.live.person(auth.user_id).subscribe();
    versions.mark_changed();
    let state = (versions, deps.live.stopping.subscribe());
    let events = stream::unfold(state, |(mut versions, mut stopping)| async move {
        tokio::select! {
            changed = versions.changed() => changed.ok()?,
            _ = stopping.changed() => return None,
        }
        let version = *versions.borrow_and_update();
        Some((Ok::<_, Infallible>(Event::default().data(version.to_string())), (versions, stopping)))
    });
    let events = events.take_until(tokio::time::sleep(STREAM_LIFE));
    Sse::new(events).keep_alive(KeepAlive::new().interval(HEARTBEAT)).into_response()
}

/// Around every module's routes: a write that worked is a change.
pub async fn note_change(State(deps): State<Deps>, request: Request, next: Next) -> Response {
    let reads = matches!(*request.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    let quiet = reads || QUIET.contains(&request.uri().path());
    let user = request.extensions().get::<Auth>().map(|auth| auth.user_id);
    let mut response = next.run(request).await;
    if let Some(user) = user
        && !quiet
        && response.status().is_success()
    {
        response.headers_mut().insert(VERSION_HEADER, HeaderValue::from(deps.live.changed(user)));
    }
    response
}
