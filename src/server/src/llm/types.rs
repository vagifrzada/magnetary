use futures::future::BoxFuture;
use serde_json::{Map, Value};

use crate::errors::Res;
use crate::schema::Schema;

/// One piece of what the person sends: text, a picture for a model that sees, or a recording for one that hears.
#[derive(Clone, Debug)]
pub enum LlmPart {
    Text(String),
    Image { mime_type: String, base64: String },
    Audio { mime_type: String, base64: String },
}

#[derive(Clone, Debug, PartialEq)]
pub struct LlmToolCall {
    pub id: String,
    pub name: String,
    pub args: Value,
    /// What the provider wants back with the call on the next turn (Gemini's thought signature); features never read it.
    pub meta: Map<String, Value>,
}

#[derive(Clone, Debug)]
pub enum LlmMessage {
    User(Vec<LlmPart>),
    /// `meta` is what the provider wants back with the turn (DeepSeek's reasoning); empty for a plain answer.
    Assistant {
        text: String,
        tool_calls: Vec<LlmToolCall>,
        meta: Map<String, Value>,
    },
    Tool {
        call_id: String,
        name: String,
        result: Value,
    },
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct LlmUsage {
    pub input_tokens: i64,
    pub output_tokens: i64,
}

/// Something the model may ask for while it answers. `run` gets arguments that already passed `parameters`; what it
/// answers goes back to the model as JSON.
pub struct LlmTool<'a> {
    pub name: &'static str,
    pub description: &'static str,
    pub parameters: Schema,
    pub run: Box<dyn Fn(Value) -> BoxFuture<'a, Res<Value>> + Send + Sync + 'a>,
}

/// To stop a chat (or an answer) early, drop its stream (or future): the call to the provider ends with it.
pub struct ChatRequest<'a> {
    pub system: String,
    pub messages: Vec<LlmMessage>,
    pub tools: Vec<LlmTool<'a>>,
    /// Model turns at most, `DEFAULT_MAX_STEPS` as a rule; the last one may not call a tool.
    pub max_steps: usize,
}

pub const DEFAULT_MAX_STEPS: usize = 8;

#[derive(Clone, Debug, PartialEq)]
pub enum ChatEvent {
    Text(String),
    /// A tool is about to run.
    Tool(String),
    /// The tokens of one model turn.
    Usage(LlmUsage),
}

/// One JSON answer in the shape of `schema`.
pub struct ExtractRequest<'a> {
    pub system: String,
    pub parts: Vec<LlmPart>,
    pub schema: &'a Schema,
    /// The model has much to read and think about: two minutes instead of 30 seconds.
    pub long: bool,
}

/// One plain text answer.
pub struct WriteRequest {
    pub system: String,
    pub parts: Vec<LlmPart>,
}

/// Called with each turn's tokens as soon as the turn ends, so they count even when a later turn fails.
pub type OnUsage<'a> = &'a (dyn Fn(LlmUsage) -> BoxFuture<'a, Res<()>> + Send + Sync + 'a);
