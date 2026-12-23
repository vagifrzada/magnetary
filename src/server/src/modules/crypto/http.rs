//! JSON from the providers: spaced calls, retries, and messages that never hold a key.

use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::{Value, json};
use tokio::sync::Mutex;
use tokio::time::{Instant, sleep, sleep_until};

use super::types::CryptoError;
use crate::deps::Http;
use crate::shared::text::read_json;

/// Keeps a hung provider from stalling the sync queue, which runs one wallet at a time.
const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_TRIES: u32 = 5;
/// The longest `Retry-After` it will sit out. A longer ask would stall the whole sync queue.
const MAX_RETRY_AFTER_SECONDS: f64 = 60.0;

/// A provider's answer once its headers are in. Dropping it unread frees its connection.
pub struct Reply {
    pub status: u16,
    pub retry_after: Option<String>,
    /// None when the connection broke mid-read.
    pub body: BoxFuture<'static, Option<String>>,
}

type Sender = dyn Fn(String, Option<Value>) -> BoxFuture<'static, Option<Reply>> + Send + Sync;

/// How a call leaves the app: a GET, or a POST of the JSON given. None when the provider could not be reached.
#[derive(Clone)]
pub struct Fetch(Arc<Sender>);

impl Fetch {
    pub fn new(
        send: impl Fn(String, Option<Value>) -> BoxFuture<'static, Option<Reply>> + Send + Sync + 'static,
    ) -> Fetch {
        Fetch(Arc::new(send))
    }

    pub fn over(http: &Http) -> Fetch {
        let http = http.clone();
        Fetch::new(move |url, body| {
            let request = match body {
                None => http.get(&url),
                Some(body) => http.post(&url).json(&body),
            };
            async move {
                let response = request.timeout(TIMEOUT).send().await.ok()?;
                let retry_after = response.headers().get("retry-after").and_then(|value| value.to_str().ok());
                Some(Reply {
                    status: response.status().as_u16(),
                    retry_after: retry_after.map(String::from),
                    body: async move { response.text().await.ok() }.boxed(),
                })
            }
            .boxed()
        })
    }

    pub async fn send(&self, url: &str, body: Option<&Value>) -> Option<Reply> {
        (self.0)(url.to_string(), body.cloned()).await
    }
}

/// Runs calls one after another, starting each at least `interval` after the previous one started.
struct Limiter {
    interval: Duration,
    last_start: Mutex<Option<Instant>>,
}

impl Limiter {
    async fn run<T>(&self, call: impl Future<Output = T>) -> T {
        let mut last_start = self.last_start.lock().await;
        if let Some(last_start) = *last_start {
            sleep_until(last_start + self.interval).await;
        }
        *last_start = Some(Instant::now());
        call.await
    }
}

/// One provider's calls behind one limiter. Clones share it.
#[derive(Clone)]
pub struct Client {
    fetch: Fetch,
    limiter: Arc<Limiter>,
}

impl Client {
    pub fn new(fetch: &Fetch, interval_ms: u64) -> Client {
        let limiter = Limiter { interval: Duration::from_millis(interval_ms), last_start: Mutex::new(None) };
        Client { fetch: fetch.clone(), limiter: Arc::new(limiter) }
    }

    /// A GET. The messages name the address without its query string.
    pub async fn get(&self, url: &str) -> Result<Value, CryptoError> {
        let shown = url.split(['?', '#']).next().unwrap_or(url);
        self.fetch_json(url, shown, None, read_json).await
    }

    /// Fetches a JSON body through the limiter. An unreachable provider, HTTP 429 and HTTP 5xx are retried with a
    /// backoff of 500 ms times 2^n, or the `Retry-After` seconds. Any other failure ends the call at once. `shown` is
    /// the address as the messages may name it, without a key.
    async fn fetch_json(
        &self,
        url: &str,
        shown: &str,
        body: Option<&Value>,
        parse: fn(&str) -> Option<Value>,
    ) -> Result<Value, CryptoError> {
        let mut failure = String::new();
        for attempt in 0..MAX_TRIES {
            let reply = self.limiter.run(self.fetch.send(url, body)).await;
            let mut retry_after = None;
            failure = format!("Couldn’t reach the provider at {shown}.");
            if let Some(reply) = reply {
                if (200..300).contains(&reply.status) {
                    if let Some(text) = reply.body.await {
                        return parse(&text).ok_or_else(|| {
                            CryptoError::Provider(format!(
                                "The provider at {shown} sent a reply that isn’t valid JSON."
                            ))
                        });
                    }
                } else {
                    failure = format!("The provider at {shown} answered with HTTP {}.", reply.status);
                    if reply.status != 429 && reply.status < 500 {
                        return Err(CryptoError::Provider(failure));
                    }
                    retry_after = reply.retry_after;
                }
            }
            if attempt < MAX_TRIES - 1 {
                sleep(retry_delay(retry_after.as_deref(), attempt, shown)?).await;
            }
        }
        Err(CryptoError::Provider(failure))
    }

    /// A JSON-RPC call to Alchemy, whose address is `base` with the key after it. `what` names the request in the
    /// messages: `Alchemy refused the <what>request`.
    pub async fn alchemy(
        &self,
        base: &str,
        key: &str,
        what: &str,
        method: &str,
        params: Value,
        parse: fn(&str) -> Option<Value>,
    ) -> Result<Value, CryptoError> {
        let url = format!("{base}/{}", encode_component(key));
        let request = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let mut reply = self.fetch_json(&url, base, Some(&request), parse).await?;
        if let Some(error) = reply.get("error").filter(|error| !error.is_null()) {
            let reason = match &error["message"] {
                Value::Null => "no reason given".to_string(),
                Value::String(text) => text.replace(key, "…"),
                other => other.to_string().replace(key, "…"),
            };
            return Err(CryptoError::Refused(format!("Alchemy refused the {what}request: {reason}")));
        }
        match reply.get_mut("result").map(Value::take) {
            None | Some(Value::Null) => {
                Err(CryptoError::Refused(format!("Alchemy sent a {what}reply without a result.")))
            }
            Some(result) => Ok(result),
        }
    }
}

fn retry_delay(retry_after: Option<&str>, attempt: u32, shown: &str) -> Result<Duration, CryptoError> {
    match retry_after.and_then(|text| text.trim().parse::<f64>().ok()).filter(|n| n.is_finite() && *n > 0.0) {
        None => Ok(Duration::from_millis(500 << attempt)),
        Some(seconds) if seconds > MAX_RETRY_AFTER_SECONDS => {
            Err(CryptoError::Provider(format!("The provider at {shown} asked to wait too long. Try again later.")))
        }
        Some(seconds) => Ok(Duration::from_secs_f64(seconds)),
    }
}

/// JavaScript's `encodeURIComponent`.
pub fn encode_component(text: &str) -> String {
    const ESCAPED: &AsciiSet = &NON_ALPHANUMERIC
        .remove(b'-')
        .remove(b'_')
        .remove(b'.')
        .remove(b'!')
        .remove(b'~')
        .remove(b'*')
        .remove(b'\'')
        .remove(b'(')
        .remove(b')');
    utf8_percent_encode(text, ESCAPED).to_string()
}

#[cfg(test)]
pub mod fake {
    //! A provider that lives in the test.

    use std::sync::{Arc, Mutex};

    use futures::FutureExt;
    use futures::future::ready;
    use serde_json::Value;

    use super::{Fetch, Reply};

    pub fn reply(status: u16, body: &str) -> Option<Reply> {
        Some(Reply { status, retry_after: None, body: ready(Some(body.to_string())).boxed() })
    }

    /// The calls a fake got: each one's address and body.
    pub type Calls = Arc<Mutex<Vec<(String, Value)>>>;

    /// Answers every call with `answer(url, body)`, keeping the calls.
    pub fn provider(answer: impl Fn(&str, &Value) -> Option<Reply> + Send + Sync + 'static) -> (Fetch, Calls) {
        let calls = Calls::default();
        let seen = calls.clone();
        let fetch = Fetch::new(move |url, body| {
            let body = body.unwrap_or_default();
            let reply = answer(&url, &body);
            seen.lock().unwrap().push((url, body));
            ready(reply).boxed()
        });
        (fetch, calls)
    }

    /// The bodies of the calls, as JSON-RPC sends them.
    pub fn bodies(calls: &Calls) -> Vec<Value> {
        calls.lock().unwrap().iter().map(|(_, body)| body.clone()).collect()
    }
}

#[cfg(test)]
mod tests {
    use futures::future::{join3, ready};

    use super::fake::{provider, reply};
    use super::*;

    const BASE: &str = "https://x.test/v2";

    /// What a GET of a provider answering `replies` in turn (the last one again and again) ends with, how many calls it
    /// made and how long it waited in all.
    async fn get(replies: Vec<fn() -> Option<Reply>>) -> (Result<Value, String>, usize, Duration) {
        let turn = std::sync::atomic::AtomicUsize::new(0);
        let (fetch, calls) = provider(move |_, _| {
            let turn = turn.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            replies[turn.min(replies.len() - 1)]()
        });
        let start = Instant::now();
        let result = Client::new(&fetch, 0).get("https://x.test/a?api-key=SECRET").await;
        let calls = calls.lock().unwrap().len();
        (result.map_err(|error| error.to_string()), calls, start.elapsed())
    }

    fn wait(seconds: &str) -> Option<Reply> {
        Some(Reply { status: 429, retry_after: Some(seconds.into()), body: ready(None).boxed() })
    }

    #[tokio::test(start_paused = true)]
    async fn calls_start_an_interval_apart_and_in_order() {
        let start = Instant::now();
        let (fetch, _) = provider(move |_, _| reply(200, &start.elapsed().as_millis().to_string()));
        let client = Client::new(&fetch, 450);
        let (a, b, c) = join3(client.get("a"), client.get("b"), client.get("c")).await;
        assert_eq!([a, b, c].map(Result::unwrap), [json!(0), json!(450), json!(900)]);
        sleep(Duration::from_millis(450)).await;
        assert_eq!(client.get("d").await.unwrap(), json!(1350));
    }

    #[tokio::test(start_paused = true)]
    async fn retries_what_may_pass() {
        let good = || reply(200, "[1]");
        let ms = Duration::from_millis;
        assert_eq!(get(vec![|| wait("2"), good]).await, (Ok(json!([1])), 2, ms(2000)));
        assert_eq!(get(vec![|| wait("60"), good]).await, (Ok(json!([1])), 2, ms(60_000)));
        assert_eq!(get(vec![|| wait("soon"), good]).await, (Ok(json!([1])), 2, ms(500)));
        assert_eq!(get(vec![|| None, good]).await, (Ok(json!([1])), 2, ms(500)));
        // The body breaks off mid-read.
        let broken = || Some(Reply { status: 200, retry_after: None, body: ready(None).boxed() });
        assert_eq!(get(vec![broken, good]).await, (Ok(json!([1])), 2, ms(500)));
        // 500, 1000, 2000 and 4000 ms between five tries, and no wait after the last.
        let busy = "The provider at https://x.test/a answered with HTTP 503.";
        assert_eq!(get(vec![|| reply(503, "")]).await, (Err(busy.into()), 5, ms(7500)));
        let lost = "Couldn’t reach the provider at https://x.test/a.";
        assert_eq!(get(vec![|| None]).await, (Err(lost.into()), 5, ms(7500)));
        assert_eq!(get(vec![broken]).await, (Err(lost.into()), 5, ms(7500)));
    }

    #[tokio::test(start_paused = true)]
    async fn gives_up_at_once_on_what_will_not() {
        for (answer, message) in [
            ((|| reply(401, "")) as fn() -> Option<Reply>, "answered with HTTP 401."),
            (|| reply(404, ""), "answered with HTTP 404."),
            (|| reply(200, "<html>"), "sent a reply that isn’t valid JSON."),
            (|| wait("3600"), "asked to wait too long. Try again later."),
        ] {
            let message = format!("The provider at https://x.test/a {message}");
            assert_eq!(get(vec![answer]).await, (Err(message), 1, Duration::ZERO));
        }
    }

    #[tokio::test]
    async fn an_alchemy_failure_never_shows_the_key() {
        for (status, body, message) in [
            (401, "denied", "The provider at https://x.test/v2 answered with HTTP 401."),
            (200, r#"{"error":{"message":"Invalid key SECRET"}}"#, "Alchemy refused the request: Invalid key …"),
            (200, r#"{"error":{"code":1}}"#, "Alchemy refused the request: no reason given"),
            (200, r#"{"id":1}"#, "Alchemy sent a reply without a result."),
            (200, r#"{"result":null}"#, "Alchemy sent a reply without a result."),
            (200, "null", "Alchemy sent a reply without a result."),
        ] {
            let (fetch, calls) = provider(move |_, _| reply(status, body));
            let result = Client::new(&fetch, 0).alchemy(BASE, "SECRET", "", "eth_x", json!([1]), read_json).await;
            assert_eq!(result.unwrap_err().to_string(), message);
            let sent = json!({ "jsonrpc": "2.0", "id": 1, "method": "eth_x", "params": [1] });
            assert_eq!(*calls.lock().unwrap(), [("https://x.test/v2/SECRET".to_string(), sent)]);
        }
    }
}
