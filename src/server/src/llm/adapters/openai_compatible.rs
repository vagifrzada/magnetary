//! The OpenAI chat-completions format, which DeepSeek, OpenAI, OpenRouter and many others speak.

use serde_json::{Map, Value, json};

use crate::llm::config::LlmConfig;
use crate::llm::turn::{Failure, TurnEnd, TurnReader, TurnRequest, filled, tokens};
use crate::llm::types::{LlmMessage, LlmPart, LlmToolCall, LlmUsage};

pub fn url(config: &LlmConfig) -> String {
    format!("{}/chat/completions", config.base_url)
}

fn part_of(part: &LlmPart) -> Value {
    match part {
        LlmPart::Text(text) => json!({ "type": "text", "text": text }),
        LlmPart::Image { mime_type, base64 } => {
            json!({ "type": "image_url", "image_url": { "url": format!("data:{mime_type};base64,{base64}") } })
        }
        LlmPart::Audio { mime_type, base64 } => {
            let format = mime_type.split('/').nth(1).map_or("wav", |kind| kind.split(';').next().unwrap_or(kind));
            let format = if format == "mpeg" { "mp3" } else { format };
            json!({ "type": "input_audio", "input_audio": { "data": base64, "format": format } })
        }
    }
}

/// Only text is sent as one string, which every provider takes; a list of parts is for pictures and audio.
fn content_of(parts: &[LlmPart]) -> Value {
    let texts: Option<Vec<&str>> = parts
        .iter()
        .map(|part| match part {
            LlmPart::Text(text) => Some(text.as_str()),
            LlmPart::Image { .. } | LlmPart::Audio { .. } => None,
        })
        .collect();
    match texts {
        Some(texts) => json!(texts.join("\n")),
        None => parts.iter().map(part_of).collect(),
    }
}

fn call_of(call: &LlmToolCall) -> Value {
    let args = if call.args.is_null() { json!({}) } else { call.args.clone() };
    let mut out =
        json!({ "id": call.id, "type": "function", "function": { "name": call.name, "arguments": args.to_string() } });
    if let Some(extra) = call.meta.get("extra_content") {
        out["extra_content"] = extra.clone();
    }
    out
}

fn messages_of(request: &TurnRequest<'_>) -> Vec<Value> {
    let mut messages = vec![json!({ "role": "system", "content": request.system })];
    messages.extend(request.messages.iter().map(|message| match message {
        LlmMessage::User(parts) => json!({ "role": "user", "content": content_of(parts) }),
        LlmMessage::Assistant { text, tool_calls, meta } => {
            let said = if text.is_empty() { Value::Null } else { json!(text) };
            let mut out = json!({ "role": "assistant", "content": said });
            if let Some(reasoning) = meta.get("reasoning_content").filter(|reasoning| reasoning.is_string()) {
                out["reasoning_content"] = reasoning.clone();
            }
            if !tool_calls.is_empty() {
                out["tool_calls"] = tool_calls.iter().map(call_of).collect();
            }
            out
        }
        LlmMessage::Tool { call_id, result, .. } => {
            json!({ "role": "tool", "tool_call_id": call_id, "content": result.to_string() })
        }
    }));
    messages
}

pub fn body(config: &LlmConfig, request: &TurnRequest<'_>) -> Value {
    let mut body = json!({
        "model": config.model,
        "stream": true,
        "stream_options": { "include_usage": true },
        "messages": messages_of(request),
    });
    if !request.tools.is_empty() {
        body["tools"] = request
            .tools
            .iter()
            .map(|tool| {
                let function =
                    json!({ "name": tool.name, "description": tool.description, "parameters": tool.parameters });
                json!({ "type": "function", "function": function })
            })
            .collect();
        if request.tools_forbidden {
            body["tool_choice"] = json!("none");
        }
    }
    // The schema itself is already in the prompt; not every provider takes `json_schema`.
    if request.json.is_some() {
        body["response_format"] = json!({ "type": "json_object" });
    }
    body
}

#[derive(Default)]
struct PartialCall {
    index: Option<Value>,
    id: String,
    name: String,
    args: String,
    /// Gemini's OpenAI-format endpoint: `{ google: { thought_signature } }`, which must go back with the call.
    extra: Option<Value>,
}

#[derive(Default)]
pub struct Reader {
    /// In arrival order.
    calls: Vec<PartialCall>,
    /// DeepSeek's thinking, which must go back with the turn on every later request that carries tools.
    reasoning: String,
    usage: Option<LlmUsage>,
}

impl Reader {
    /// A fragment names its call by `index`; one without (Gemini's endpoint sends each call whole) is a new call when it
    /// has an id no call has yet, else the rest of the last one.
    fn call_for(&mut self, fragment: &Value) -> &mut PartialCall {
        let index = fragment.get("index");
        let known = match (index, filled(fragment.get("id"))) {
            (Some(index), _) => self.calls.iter().position(|call| call.index.as_ref() == Some(index)),
            (None, Some(id)) => self.calls.iter().position(|call| call.id == id),
            (None, None) => self.calls.len().checked_sub(1),
        };
        let at = known.unwrap_or_else(|| {
            self.calls.push(PartialCall { index: index.cloned(), ..PartialCall::default() });
            self.calls.len() - 1
        });
        &mut self.calls[at]
    }
}

impl TurnReader for Reader {
    fn read(&mut self, event: &Value) -> Result<String, Failure> {
        // An error sent inside a 200 stream (OpenRouter does this when the model fails midway).
        if let Some(error) = event.get("error").filter(|error| !error.is_null()) {
            let message = error.as_str().or(error["message"].as_str()).unwrap_or("Stream error.");
            return Err(Failure::provider(None, message));
        }
        let delta = &event["choices"][0]["delta"];
        self.reasoning.push_str(delta["reasoning_content"].as_str().unwrap_or_default());
        for fragment in delta["tool_calls"].as_array().into_iter().flatten() {
            let call = self.call_for(fragment);
            if let Some(id) = filled(fragment.get("id")) {
                call.id = id.to_string();
            }
            if let Some(name) = filled(fragment["function"].get("name")) {
                call.name = name.to_string();
            }
            call.args.push_str(fragment["function"]["arguments"].as_str().unwrap_or_default());
            if let Some(extra) = fragment.get("extra_content").filter(|extra| extra.is_object()) {
                call.extra = Some(extra.clone());
            }
        }
        if let Some(used) = event.get("usage").filter(|used| used.is_object()) {
            self.usage = Some(LlmUsage {
                input_tokens: tokens(&used["prompt_tokens"]),
                output_tokens: tokens(&used["completion_tokens"]),
            });
        }
        Ok(delta["content"].as_str().unwrap_or_default().to_string())
    }

    fn end(self: Box<Self>) -> TurnEnd {
        let named = self.calls.into_iter().filter(|call| !call.name.is_empty());
        let calls = named
            .enumerate()
            .map(|(index, call)| LlmToolCall {
                id: if call.id.is_empty() { format!("call_{}", index + 1) } else { call.id },
                name: call.name,
                // Arguments that are empty or not JSON are none: the tool's own check answers the model.
                args: serde_json::from_str(&call.args).unwrap_or_else(|_| json!({})),
                meta: call.extra.map(|extra| ("extra_content".to_string(), extra)).into_iter().collect(),
            })
            .collect();
        let mut meta = Map::new();
        if !self.reasoning.is_empty() {
            meta.insert("reasoning_content".to_string(), json!(self.reasoning));
        }
        TurnEnd { calls, meta, usage: self.usage }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Env;
    use crate::llm::config::llm_config;
    use crate::llm::turn::ToolDefinition;

    fn delta(delta: Value) -> Value {
        json!({ "choices": [{ "delta": delta }] })
    }

    fn end_of(events: &[Value]) -> (String, TurnEnd) {
        let mut reader = Box::new(Reader::default());
        let text = events.iter().map(|event| reader.read(event).ok().unwrap()).collect();
        (text, reader.end())
    }

    #[test]
    fn a_tool_turn_goes_there_and_back() {
        let (text, end) = end_of(&[
            delta(json!({ "content": null, "reasoning_content": "hm" })),
            delta(json!({ "content": "Look", "reasoning_content": "m" })),
            delta(
                json!({ "tool_calls": [{ "index": 0, "id": "c0", "function": { "name": "a", "arguments": "{\"x\"" } }] }),
            ),
            delta(json!({ "tool_calls": [
                { "index": 1, "id": "", "function": { "name": "b", "arguments": "oops" } },
                { "index": 0, "function": { "arguments": ":1}" } },
            ] })),
            json!({ "choices": [], "usage": { "prompt_tokens": 9, "completion_tokens": 4 } }),
        ]);
        assert_eq!((text.as_str(), end.usage), ("Look", Some(LlmUsage { input_tokens: 9, output_tokens: 4 })));

        let messages = [
            LlmMessage::User(vec![LlmPart::Text("a".into()), LlmPart::Text("b".into())]),
            LlmMessage::Assistant { text: String::new(), tool_calls: end.calls, meta: end.meta },
            LlmMessage::Tool { call_id: "c0".into(), name: "a".into(), result: json!({ "ok": true }) },
            LlmMessage::User(vec![
                LlmPart::Image { mime_type: "image/png".into(), base64: "BB".into() },
                LlmPart::Audio { mime_type: "audio/mpeg;x=1".into(), base64: "AA".into() },
            ]),
        ];
        let tools = [ToolDefinition { name: "a", description: "A.", parameters: json!({ "type": "object" }) }];
        let schema = json!({});
        let request = TurnRequest {
            system: "Be brief.",
            messages: &messages,
            tools: &tools,
            tools_forbidden: true,
            json: Some(&schema),
        };
        let env = Env::from_pairs([
            ("LLM_PROVIDER", "openai-compatible"),
            ("LLM_MODEL", "m"),
            ("LLM_API_KEY", "k"),
            ("LLM_BASE_URL", "https://x"),
        ]);
        assert_eq!(
            body(&llm_config(&env).unwrap().unwrap(), &request),
            json!({
                "model": "m",
                "stream": true,
                "stream_options": { "include_usage": true },
                "messages": [
                    { "role": "system", "content": "Be brief." },
                    { "role": "user", "content": "a\nb" },
                    { "role": "assistant", "content": null, "reasoning_content": "hmm", "tool_calls": [
                        { "id": "c0", "type": "function", "function": { "name": "a", "arguments": "{\"x\":1}" } },
                        { "id": "call_2", "type": "function", "function": { "name": "b", "arguments": "{}" } },
                    ] },
                    { "role": "tool", "tool_call_id": "c0", "content": "{\"ok\":true}" },
                    { "role": "user", "content": [
                        { "type": "image_url", "image_url": { "url": "data:image/png;base64,BB" } },
                        { "type": "input_audio", "input_audio": { "data": "AA", "format": "mp3" } },
                    ] },
                ],
                "tools": [
                    { "type": "function", "function": { "name": "a", "description": "A.", "parameters": { "type": "object" } } },
                ],
                "tool_choice": "none",
                "response_format": { "type": "json_object" },
            })
        );
    }

    #[test]
    fn calls_without_an_index_are_told_apart_by_id() {
        let extra = json!({ "google": { "thought_signature": "s" } });
        let (_, end) = end_of(&[
            delta(
                json!({ "tool_calls": [{ "id": "a", "function": { "name": "x", "arguments": "{" }, "extra_content": extra }] }),
            ),
            delta(json!({ "tool_calls": [{ "function": { "arguments": "}" } }] })),
            delta(json!({ "tool_calls": [{ "id": "b", "function": { "name": "y" } }] })),
        ]);
        let ids: Vec<&str> = end.calls.iter().map(|call| call.id.as_str()).collect();
        assert_eq!(ids, ["a", "b"]);
        assert_eq!(end.calls[0].meta["extra_content"], extra);
        assert!(Reader::default().read(&json!({ "error": "down" })).is_err());
    }
}
