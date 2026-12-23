//! One model turn over HTTP: the request in the provider's format, then its stream read event by event.

use std::collections::VecDeque;
use std::time::Instant;

use reqwest::Response;
use serde_json::{Map, Value};

use super::Llm;
use super::adapters::{gemini, openai_compatible};
use super::config::Provider;
use super::sse::SseSplitter;
use super::types::{LlmMessage, LlmToolCall, LlmUsage};
use crate::deps::failure_text;
use crate::errors::ApiError;
use crate::shared::text::{js_prefix, js_trim};

/// Why a turn, or the work around it, stopped. `Llm::unavailable` turns it into the answer.
pub enum Failure {
    App(ApiError),
    /// `status` is the provider's, None when it never answered.
    Provider {
        status: Option<i64>,
        message: String,
    },
}

impl Failure {
    pub fn provider(status: impl Into<Option<i64>>, message: &str) -> Failure {
        Failure::Provider { status: status.into(), message: js_prefix(message, 300).to_string() }
    }
}

impl From<ApiError> for Failure {
    fn from(error: ApiError) -> Failure {
        Failure::App(error)
    }
}

impl From<reqwest::Error> for Failure {
    fn from(error: reqwest::Error) -> Failure {
        Failure::Provider { status: None, message: failure_text(error) }
    }
}

pub struct ToolDefinition {
    pub name: &'static str,
    pub description: &'static str,
    /// JSON Schema.
    pub parameters: Value,
}

pub struct TurnRequest<'a> {
    pub system: &'a str,
    pub messages: &'a [LlmMessage],
    pub tools: &'a [ToolDefinition],
    /// The tools stay declared but may not be called.
    pub tools_forbidden: bool,
    /// Ask for JSON in this shape, where the provider has a mode for it.
    pub json: Option<&'a Value>,
}

/// What a turn held besides its text.
#[derive(Default)]
pub struct TurnEnd {
    pub calls: Vec<LlmToolCall>,
    /// What the provider wants back with the turn.
    pub meta: Map<String, Value>,
    pub usage: Option<LlmUsage>,
}

/// Reads one provider's stream events.
pub trait TurnReader: Send {
    /// Takes one event and gives the answer's text in it, empty when it has none.
    fn read(&mut self, event: &Value) -> Result<String, Failure>;
    fn end(self: Box<Self>) -> TurnEnd;
}

/// A text that is there and not empty.
pub fn filled(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str).filter(|text| !text.is_empty())
}

/// A token count, 0 when the provider left it out.
pub fn tokens(value: &Value) -> i64 {
    value.as_f64().map_or(0, |count| count as i64)
}

/// A turn whose text arrives piece by piece: call `next_text` until it gives None, then `end`. Dropping it closes the
/// connection.
pub struct Turn {
    response: Response,
    splitter: SseSplitter,
    events: VecDeque<String>,
    ended: bool,
    reader: Box<dyn TurnReader>,
}

impl Turn {
    /// `deadline` covers the whole stream, not only its start.
    pub async fn start(llm: &Llm, request: &TurnRequest<'_>, deadline: Instant) -> Result<Turn, Failure> {
        let config = &*llm.config;
        let (post, reader): (_, Box<dyn TurnReader>) = match config.provider {
            Provider::Gemini => {
                let post = llm.http.post(&gemini::url(config)).header("x-goog-api-key", &config.api_key);
                (post.json(&gemini::body(request)), Box::new(gemini::Reader::default()))
            }
            Provider::OpenAiCompatible => {
                let post = llm.http.post(&openai_compatible::url(config)).bearer_auth(&config.api_key);
                (post.json(&openai_compatible::body(config, request)), Box::new(openai_compatible::Reader::default()))
            }
        };
        let left = deadline.saturating_duration_since(Instant::now());
        let response = post.timeout(left).send().await?;
        if !response.status().is_success() {
            return Err(refusal(response).await);
        }
        Ok(Turn { response, splitter: SseSplitter::default(), events: VecDeque::new(), ended: false, reader })
    }

    pub async fn next_text(&mut self) -> Result<Option<String>, Failure> {
        loop {
            while let Some(data) = self.events.pop_front() {
                if js_trim(&data) == "[DONE]" {
                    self.ended = true;
                    self.events.clear();
                    break;
                }
                let status = i64::from(self.response.status().as_u16());
                let event =
                    serde_json::from_str(&data).map_err(|_| Failure::provider(status, "Unreadable stream event."))?;
                let text = self.reader.read(&event).map_err(|failure| match failure {
                    Failure::Provider { status: None, message } => Failure::provider(status, &message),
                    other => other,
                })?;
                if !text.is_empty() {
                    return Ok(Some(text));
                }
            }
            if self.ended {
                return Ok(None);
            }
            match self.response.chunk().await? {
                Some(chunk) => self.events.extend(self.splitter.push(&chunk)),
                None => {
                    self.ended = true;
                    self.events.extend(self.splitter.finish());
                }
            }
        }
    }

    pub fn end(self) -> TurnEnd {
        self.reader.end()
    }
}

/// The provider's own error message, at most 300 characters; never the request or the key.
async fn refusal(response: Response) -> Failure {
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    let parsed: Value = serde_json::from_str(&text).unwrap_or_default();
    let error = &parsed["error"];
    let message = error.as_str().or(error["message"].as_str()).unwrap_or(&text);
    let message = if message.is_empty() { status.canonical_reason().unwrap_or_default() } else { message };
    Failure::provider(i64::from(status.as_u16()), message)
}
