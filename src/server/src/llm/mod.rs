//! The only door into the LLM wrapper. Everything provider-specific stays in this folder: features get an `Llm` and
//! never learn which provider answers. They reach it only through the llm module's `scoped_llm`.

mod adapters;
mod chat;
mod config;
mod extract;
mod sse;
mod turn;
mod types;

use std::sync::Arc;
use std::time::{Duration, Instant};

use futures::FutureExt;
use futures::stream::BoxStream;
use serde::de::DeserializeOwned;

pub use types::{
    ChatEvent, ChatRequest, DEFAULT_MAX_STEPS, ExtractRequest, LlmMessage, LlmPart, LlmTool, LlmToolCall, LlmUsage,
    OnUsage, WriteRequest,
};

use crate::config::Env;
use crate::deps::Http;
use crate::errors::{ApiError, Res};
use config::LlmConfig;
use turn::Failure;

const CHAT_TIMEOUT: Duration = Duration::from_secs(60);
const ONE_ANSWER_TIMEOUT: Duration = Duration::from_secs(30);
const LONG_ANSWER_TIMEOUT: Duration = Duration::from_secs(120);

/// The model behind the `LLM_*` keys. Every call is cut off after its timeout, and any provider failure becomes 503
/// `llm_unavailable`. Cheap to clone.
#[derive(Clone)]
pub struct Llm {
    config: Arc<LlmConfig>,
    http: Http,
}

impl Llm {
    /// None when `LLM_PROVIDER` is not set; fails on a bad key, at boot.
    pub fn from_env(env: &Env, http: &Http) -> Result<Option<Llm>, String> {
        Ok(config::llm_config(env)?.map(|config| Llm { config: Arc::new(config), http: http.clone() }))
    }

    /// Names the provider for people: "Google Gemini", or the base URL's host.
    pub fn label(&self) -> &str {
        &self.config.label
    }

    /// Whether the model hears audio.
    pub fn audio(&self) -> bool {
        self.config.audio
    }

    /// Each person's limit per month, input plus output tokens.
    pub fn monthly_tokens(&self) -> i64 {
        self.config.monthly_tokens
    }

    /// The answer as it is written, with the tools the model runs on the way; a failure is the stream's last item.
    pub fn chat<'a>(&self, request: ChatRequest<'a>) -> BoxStream<'a, Res<ChatEvent>> {
        let llm = self.clone();
        chat::stream_of(move |events| async move {
            for message in &request.messages {
                if let LlmMessage::User(parts) = message {
                    llm.check_audio(parts)?;
                }
            }
            let deadline = Instant::now() + CHAT_TIMEOUT;
            chat::run_chat(&llm, request, deadline, events).await.map_err(|failure| llm.unavailable(failure))
        })
    }

    /// One JSON answer, checked against the request's schema.
    pub async fn extract<T: DeserializeOwned>(&self, request: ExtractRequest<'_>) -> Res<T> {
        self.extract_counted(request, &uncounted).await
    }

    /// `extract`, telling `on_usage` each turn's tokens.
    pub async fn extract_counted<T: DeserializeOwned>(
        &self,
        request: ExtractRequest<'_>,
        on_usage: OnUsage<'_>,
    ) -> Res<T> {
        self.check_audio(&request.parts)?;
        let deadline = Instant::now() + if request.long { LONG_ANSWER_TIMEOUT } else { ONE_ANSWER_TIMEOUT };
        let answer = extract::run_extract(self, request, deadline, on_usage).await;
        let value = answer.map_err(|failure| self.unavailable(failure))?;
        serde_json::from_value(value).map_err(|error| ApiError::other(format!("a checked answer did not fit: {error}")))
    }

    /// One plain text answer.
    pub async fn write(&self, request: WriteRequest, on_usage: OnUsage<'_>) -> Res<String> {
        self.check_audio(&request.parts)?;
        let deadline = Instant::now() + ONE_ANSWER_TIMEOUT;
        extract::run_write(self, request, deadline, on_usage).await.map_err(|failure| self.unavailable(failure))
    }

    fn check_audio(&self, parts: &[LlmPart]) -> Res<()> {
        if !self.config.audio && parts.iter().any(|part| matches!(part, LlmPart::Audio { .. })) {
            return Err(ApiError::new(400, "llm_audio_unsupported"));
        }
        Ok(())
    }

    /// An answer of our own passes through; anything else is logged (status and the provider's message only) and
    /// becomes 503.
    fn unavailable(&self, failure: Failure) -> ApiError {
        let (status, message) = match failure {
            Failure::App(error @ ApiError::Http(_)) => return error,
            Failure::App(error) => (None, error.to_string()),
            Failure::Provider { status, message } => (status, message),
        };
        eprintln!("[llm] {} failed: {}", self.config.provider.id(), self.log_text(status, &message));
        ApiError::new(503, "llm_unavailable")
    }

    /// A refused key logs its status alone, since some providers quote part of the key in that message (`sk-…abcd`).
    fn log_text(&self, status: Option<i64>, message: &str) -> String {
        match status {
            Some(status @ (401 | 403)) => format!("{status} the key was refused"),
            Some(status) => format!("{status} {}", message.replace(&self.config.api_key, "[key]")),
            None => message.replace(&self.config.api_key, "[key]"),
        }
    }
}

fn uncounted<'a>(_usage: LlmUsage) -> futures::future::BoxFuture<'a, Res<()>> {
    std::future::ready(Ok(())).boxed()
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use axum::Router;
    use axum::body::Bytes;
    use axum::http::StatusCode;
    use futures::StreamExt;
    use serde_json::{Value, json};

    use super::*;
    use crate::schema::{object, string};

    type Bodies = Arc<Mutex<Vec<Value>>>;

    /// A model on this machine that gives `answers` in turn (then 500s), and the requests it got.
    async fn fake_model(answers: Vec<(u16, String)>) -> (Llm, Bodies) {
        let bodies = Bodies::default();
        let (seen, answers) = (bodies.clone(), Arc::new(Mutex::new(answers.into_iter())));
        let app = Router::new().fallback(async move |body: Bytes| {
            seen.lock().unwrap().push(serde_json::from_slice(&body).unwrap());
            let (status, text) = answers.lock().unwrap().next().unwrap_or((500, String::new()));
            (StatusCode::from_u16(status).unwrap(), text)
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        let env = Env::from_pairs([
            ("LLM_PROVIDER", "openai-compatible"),
            ("LLM_MODEL", "m"),
            ("LLM_API_KEY", "sk-secret"),
            ("LLM_BASE_URL", &base),
        ]);
        (Llm::from_env(&env, &Http::new()).unwrap().unwrap(), bodies)
    }

    /// A turn that says `text` for 3 tokens in and 2 out.
    fn says(text: &str) -> (u16, String) {
        let delta = json!({ "choices": [{ "delta": { "content": text } }] });
        let usage = json!({ "choices": [], "usage": { "prompt_tokens": 3, "completion_tokens": 2 } });
        (200, format!("data: {delta}\n\ndata: {usage}\n\ndata: [DONE]\n\n"))
    }

    /// The draft's `a`, and the tokens that were counted.
    async fn extract(llm: &Llm) -> (Res<Value>, i64) {
        let counted = Mutex::new(0);
        let schema = object([("a", string())]);
        let request = ExtractRequest {
            system: "Draft.".into(),
            parts: vec![LlmPart::Text("hi".into())],
            schema: &schema,
            long: false,
        };
        let count = |usage: LlmUsage| {
            *counted.lock().unwrap() += usage.input_tokens + usage.output_tokens;
            std::future::ready(Ok(())).boxed()
        };
        let answer = llm.extract_counted(request, &count).await;
        (answer, counted.into_inner().unwrap())
    }

    #[tokio::test]
    async fn a_bad_answer_is_asked_again_once_with_the_reason() {
        let (llm, bodies) = fake_model(vec![says("{\"a\":1}"), says("```json\n{\"a\":\"x\"}\n```")]).await;
        let (answer, tokens) = extract(&llm).await;
        assert_eq!((answer.unwrap(), tokens), (json!({ "a": "x" }), 10));
        let bodies = bodies.lock().unwrap();
        let system = bodies[0]["messages"][0]["content"].as_str().unwrap();
        assert!(
            system.starts_with("Draft.\n\nAnswer with one JSON object")
                && system.ends_with("\"additionalProperties\":false}")
        );
        assert_eq!(bodies[1]["messages"][2], json!({ "role": "assistant", "content": "{\"a\":1}" }));
        assert_eq!(
            bodies[1]["messages"][3]["content"],
            "That answer was not valid (✖ Invalid input: expected string, received number\n  → at a). Answer again with only the JSON object."
        );
    }

    #[tokio::test]
    async fn two_bad_answers_or_a_failing_provider_are_503_and_what_was_used_still_counts() {
        let (llm, bodies) = fake_model(vec![says("  "), says("no")]).await;
        let (answer, tokens) = extract(&llm).await;
        assert_eq!((answer.unwrap_err().code(), tokens), (Some("llm_bad_answer"), 10));
        // An empty answer is asked again as it was.
        assert_eq!(bodies.lock().unwrap()[1]["messages"].as_array().unwrap().len(), 2);

        let (llm, _) = fake_model(vec![says("no")]).await;
        let (answer, tokens) = extract(&llm).await;
        assert_eq!((answer.unwrap_err().code(), tokens), (Some("llm_unavailable"), 5));
    }

    #[tokio::test]
    async fn a_chat_runs_the_tools_and_forbids_them_on_the_last_turn() {
        let call = json!({ "choices": [{ "delta": { "content": "Hm.", "tool_calls": [
            { "index": 0, "id": "c1", "function": { "name": "today", "arguments": "" } },
            { "index": 1, "id": "c2", "function": { "name": "gone", "arguments": "{}" } },
        ] } }] });
        let broken = format!(
            "data: {}\n\ndata: {{\"error\":\"down\"}}\n\n",
            json!({ "choices": [{ "delta": { "content": "It is" } }] })
        );
        let (llm, bodies) = fake_model(vec![(200, format!("data: {call}\n\n")), (200, broken)]).await;
        let today = LlmTool {
            name: "today",
            description: "Today.",
            parameters: object([]),
            run: Box::new(|_| async { Ok(json!({ "today": "2026-12-08" })) }.boxed()),
        };
        let request = ChatRequest {
            system: "Help.".into(),
            messages: vec![LlmMessage::User(vec![LlmPart::Text("day?".into())])],
            tools: vec![today],
            max_steps: 2,
        };
        let events: Vec<Res<ChatEvent>> = llm.chat(request).collect().await;
        let shown: Vec<String> = events
            .into_iter()
            .map(|event| event.map_or_else(|error| error.to_string(), |event| format!("{event:?}")))
            .collect();
        // What was said before the failure is still heard.
        assert_eq!(shown, ["Text(\"Hm.\")", "Tool(\"today\")", "Tool(\"gone\")", "Text(\"It is\")", "llm_unavailable"]);
        let bodies = bodies.lock().unwrap();
        assert!(bodies[0].get("tool_choice").is_none());
        assert_eq!(bodies[1]["tool_choice"], "none");
        assert_eq!(bodies[1]["messages"][3]["content"], "{\"today\":\"2026-12-08\"}");
        assert_eq!(bodies[1]["messages"][4]["content"], "{\"error\":\"Unknown tool.\"}");
    }

    #[tokio::test]
    async fn audio_needs_a_model_that_hears_and_the_key_never_reaches_a_log() {
        let (llm, bodies) = fake_model(vec![]).await;
        let recording = LlmPart::Audio { mime_type: "audio/mp4".into(), base64: "AA".into() };
        let refused = llm.write(WriteRequest { system: String::new(), parts: vec![recording] }, &uncounted).await;
        assert_eq!(refused.unwrap_err().code(), Some("llm_audio_unsupported"));
        assert!(bodies.lock().unwrap().is_empty());
        assert_eq!(llm.log_text(Some(401), "bad key sk-…cret"), "401 the key was refused");
        assert_eq!(llm.log_text(Some(400), "no sk-secret"), "400 no [key]");
        assert_eq!(llm.log_text(None, "sk-secret"), "[key]");
    }
}
