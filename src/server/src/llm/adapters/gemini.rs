//! Gemini's native REST API (generateContent, streamed as server-sent events).

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::{Map, Value, json};

use crate::llm::config::LlmConfig;
use crate::llm::turn::{Failure, TurnEnd, TurnReader, TurnRequest, filled, tokens};
use crate::llm::types::{LlmMessage, LlmPart, LlmToolCall, LlmUsage};

/// The id given to a call Gemini sent without one; such a call's response goes back without an id.
const LOCAL_ID: &str = "local:";

/// What JavaScript's `encodeURIComponent` escapes.
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

pub fn url(config: &LlmConfig) -> String {
    let model = utf8_percent_encode(&config.model, COMPONENT);
    format!("{}/models/{model}:streamGenerateContent?alt=sse", config.base_url)
}

fn part_of(part: &LlmPart) -> Value {
    match part {
        LlmPart::Text(text) => json!({ "text": text }),
        LlmPart::Image { mime_type, base64 } | LlmPart::Audio { mime_type, base64 } => {
            json!({ "inlineData": { "mimeType": mime_type, "data": base64 } })
        }
    }
}

fn call_part(call: &LlmToolCall) -> Value {
    let args = if call.args.is_null() { json!({}) } else { call.args.clone() };
    let mut part = json!({ "functionCall": { "name": call.name, "args": args } });
    if let Some(id) = filled(call.meta.get("id")) {
        part["functionCall"]["id"] = json!(id);
    }
    if let Some(signature) = filled(call.meta.get("thoughtSignature")) {
        part["thoughtSignature"] = json!(signature);
    }
    part
}

fn response_part(call_id: &str, name: &str, result: &Value) -> Value {
    // A function response must be an object; anything else is wrapped.
    let response = if result.is_object() { result.clone() } else { json!({ "result": result }) };
    let mut part = json!({ "functionResponse": { "name": name, "response": response } });
    if !call_id.starts_with(LOCAL_ID) {
        part["functionResponse"]["id"] = json!(call_id);
    }
    part
}

/// Our messages as Gemini's `contents`; consecutive tool results become one user turn of function responses.
fn contents_of(messages: &[LlmMessage]) -> Vec<Value> {
    let mut contents: Vec<(&str, Vec<Value>)> = vec![];
    for message in messages {
        match message {
            LlmMessage::User(parts) => contents.push(("user", parts.iter().map(part_of).collect())),
            LlmMessage::Assistant { text, tool_calls, .. } => {
                let said = (!text.is_empty()).then(|| json!({ "text": text }));
                contents.push(("model", said.into_iter().chain(tool_calls.iter().map(call_part)).collect()));
            }
            LlmMessage::Tool { call_id, name, result } => {
                let part = response_part(call_id, name, result);
                match contents.last_mut() {
                    Some(("user", parts)) if parts.iter().all(|part| part.get("functionResponse").is_some()) => {
                        parts.push(part);
                    }
                    _ => contents.push(("user", vec![part])),
                }
            }
        }
    }
    contents.into_iter().map(|(role, parts)| json!({ "role": role, "parts": parts })).collect()
}

pub fn body(request: &TurnRequest<'_>) -> Value {
    let mut body = json!({
        "systemInstruction": { "parts": [{ "text": request.system }] },
        "contents": contents_of(request.messages),
    });
    if !request.tools.is_empty() {
        let declarations: Vec<Value> = request
            .tools
            .iter()
            .map(|tool| {
                json!({
                    "name": tool.name, "description": tool.description, "parametersJsonSchema": tool.parameters,
                })
            })
            .collect();
        body["tools"] = json!([{ "functionDeclarations": declarations }]);
        if request.tools_forbidden {
            body["toolConfig"] = json!({ "functionCallingConfig": { "mode": "NONE" } });
        }
    }
    if let Some(schema) = request.json {
        body["generationConfig"] = json!({ "responseMimeType": "application/json", "responseJsonSchema": schema });
    }
    body
}

#[derive(Default)]
pub struct Reader(TurnEnd);

impl TurnReader for Reader {
    fn read(&mut self, event: &Value) -> Result<String, Failure> {
        if let Some(error) = event.get("error").filter(|error| !error.is_null()) {
            let message = error["message"].as_str().unwrap_or("Stream error.");
            return Err(Failure::provider(error["code"].as_i64(), message));
        }
        let mut text = String::new();
        for part in event["candidates"][0]["content"]["parts"].as_array().into_iter().flatten() {
            // A thought is the model's own, not part of the answer.
            if part["thought"] != true {
                text.push_str(part["text"].as_str().unwrap_or_default());
            }
            let call = &part["functionCall"];
            let Some(name) = call["name"].as_str() else {
                continue;
            };
            let mut meta = Map::new();
            for (key, value) in [("id", &call["id"]), ("thoughtSignature", &part["thoughtSignature"])] {
                if value.is_string() {
                    meta.insert(key.to_string(), value.clone());
                }
            }
            let id = call["id"].as_str().map(String::from);
            self.0.calls.push(LlmToolCall {
                id: id.unwrap_or_else(|| format!("{LOCAL_ID}{}", self.0.calls.len() + 1)),
                name: name.to_string(),
                args: call.get("args").filter(|args| !args.is_null()).cloned().unwrap_or_else(|| json!({})),
                meta,
            });
        }
        // Each event repeats the running totals; the last one is the turn's.
        if let Some(used) = event.get("usageMetadata").filter(|used| used.is_object()) {
            self.0.usage = Some(LlmUsage {
                input_tokens: tokens(&used["promptTokenCount"]),
                output_tokens: tokens(&used["candidatesTokenCount"]) + tokens(&used["thoughtsTokenCount"]),
            });
        }
        Ok(text)
    }

    fn end(self: Box<Self>) -> TurnEnd {
        self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::llm::turn::ToolDefinition;

    #[test]
    fn a_tool_turn_goes_there_and_back() {
        let mut reader = Box::new(Reader::default());
        let first = json!({ "candidates": [{ "content": { "parts": [
            { "text": "hmm", "thought": true }, { "text": "Let me " }, { "text": "look." },
            { "functionCall": { "name": "a", "args": { "x": 1 }, "id": "g1" }, "thoughtSignature": "sig" },
        ] } }], "usageMetadata": { "promptTokenCount": 5 } });
        let last = json!({ "candidates": [{ "content": { "parts": [{ "functionCall": { "name": "b" } }] } }],
            "usageMetadata": { "promptTokenCount": 7, "candidatesTokenCount": 2, "thoughtsTokenCount": 3 } });
        assert_eq!(reader.read(&first).ok().unwrap(), "Let me look.");
        assert_eq!(reader.read(&last).ok().unwrap(), "");
        let end = reader.end();
        assert_eq!(end.usage, Some(LlmUsage { input_tokens: 7, output_tokens: 5 }));

        let messages = [
            LlmMessage::User(vec![
                LlmPart::Text("hi".into()),
                LlmPart::Audio { mime_type: "audio/mp4".into(), base64: "AA".into() },
            ]),
            LlmMessage::Assistant { text: "Let me look.".into(), tool_calls: end.calls, meta: Map::new() },
            LlmMessage::Tool { call_id: "g1".into(), name: "a".into(), result: json!([1]) },
            LlmMessage::Tool { call_id: "local:2".into(), name: "b".into(), result: json!({ "ok": true }) },
        ];
        let tools = [ToolDefinition { name: "a", description: "A.", parameters: json!({ "type": "object" }) }];
        let request =
            TurnRequest { system: "Be brief.", messages: &messages, tools: &tools, tools_forbidden: true, json: None };
        assert_eq!(
            body(&request),
            json!({
                "systemInstruction": { "parts": [{ "text": "Be brief." }] },
                "contents": [
                    { "role": "user", "parts": [
                        { "text": "hi" }, { "inlineData": { "mimeType": "audio/mp4", "data": "AA" } },
                    ] },
                    { "role": "model", "parts": [
                        { "text": "Let me look." },
                        { "functionCall": { "name": "a", "args": { "x": 1 }, "id": "g1" }, "thoughtSignature": "sig" },
                        { "functionCall": { "name": "b", "args": {} } },
                    ] },
                    { "role": "user", "parts": [
                        { "functionResponse": { "name": "a", "response": { "result": [1] }, "id": "g1" } },
                        { "functionResponse": { "name": "b", "response": { "ok": true } } },
                    ] },
                ],
                "tools": [{ "functionDeclarations": [
                    { "name": "a", "description": "A.", "parametersJsonSchema": { "type": "object" } },
                ] }],
                "toolConfig": { "functionCallingConfig": { "mode": "NONE" } },
            })
        );
    }

    #[test]
    fn asks_for_json_and_reports_an_error_inside_the_stream() {
        let schema = json!({ "type": "object" });
        let request =
            TurnRequest { system: "", messages: &[], tools: &[], tools_forbidden: false, json: Some(&schema) };
        let asked = body(&request);
        assert_eq!(
            asked["generationConfig"],
            json!({ "responseMimeType": "application/json", "responseJsonSchema": schema })
        );
        assert!(asked.get("tools").is_none() && asked.get("toolConfig").is_none());
        let failure = Reader::default().read(&json!({ "error": { "code": 429, "message": "Slow down." } }));
        assert!(matches!(failure, Err(Failure::Provider { status: Some(429), message }) if message == "Slow down."));
    }
}
