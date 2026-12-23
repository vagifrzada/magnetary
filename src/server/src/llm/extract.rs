use std::sync::LazyLock;
use std::time::Instant;

use regex::Regex;
use serde_json::{Map, Value};

use super::Llm;
use super::turn::{Failure, Turn, TurnRequest};
use super::types::{ExtractRequest, LlmMessage, LlmPart, LlmUsage, OnUsage, WriteRequest};
use crate::errors::ApiError;
use crate::schema::{Issue, Schema};
use crate::shared::text::js_trim;

/// One turn, its text joined and its usage summed.
async fn one_turn(
    llm: &Llm,
    system: &str,
    messages: &[LlmMessage],
    json: Option<&Value>,
    deadline: Instant,
) -> Result<(String, LlmUsage), Failure> {
    let request = TurnRequest { system, messages, tools: &[], tools_forbidden: false, json };
    let mut turn = Turn::start(llm, &request, deadline).await?;
    let mut text = String::new();
    while let Some(delta) = turn.next_text().await? {
        text.push_str(&delta);
    }
    Ok((text, turn.end().usage.unwrap_or_default()))
}

/// The JSON inside an answer, without a Markdown code fence some models put around it.
fn unfenced(text: &str) -> &str {
    static FENCE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?is)^```(?:json)?\s*\n?(.*?)\n?```$").expect("the fence pattern compiles"));
    let trimmed = js_trim(text);
    FENCE.captures(trimmed).and_then(|found| found.get(1)).map_or(trimmed, |inside| js_trim(inside.as_str()))
}

/// The issues in words, as zod's `prettifyError` writes them: the shallow ones first, each with where it is.
pub fn prettify(issues: &[Issue]) -> String {
    let mut issues: Vec<&Issue> = issues.iter().collect();
    issues.sort_by_key(|issue| issue.path.len());
    let mut lines = vec![];
    for issue in issues {
        lines.push(format!("✖ {}", issue.message));
        if !issue.path.is_empty() {
            lines.push(format!("  → at {}", dot_path(&issue.path)));
        }
    }
    lines.join("\n")
}

fn dot_path(path: &[Value]) -> String {
    let mut out = String::new();
    for segment in path {
        match segment {
            Value::String(key) if key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$') => {
                if !out.is_empty() {
                    out.push('.');
                }
                out.push_str(key);
            }
            // An index, or a key that needs quotes.
            other => out.push_str(&format!("[{other}]")),
        }
    }
    out
}

/// The checked value, or why it isn't one.
fn check(text: &str, schema: &Schema) -> Result<Value, String> {
    let json: Value = serde_json::from_str(unfenced(text)).map_err(|_| "not JSON".to_string())?;
    schema.check(Some(&json)).map_err(|issues| prettify(&issues))
}

/// One JSON answer: the schema goes into the prompt and, where the provider has one, its JSON mode; our own check has
/// the final word. An answer that fails gets one retry with the reason; a second failure is 503 `llm_bad_answer`.
pub async fn run_extract(
    llm: &Llm,
    request: ExtractRequest<'_>,
    deadline: Instant,
    on_usage: OnUsage<'_>,
) -> Result<Value, Failure> {
    let schema = request.schema.json_schema();
    let system = format!(
        "{}\n\nAnswer with one JSON object and nothing else. It must match this JSON Schema:\n{schema}",
        request.system
    );
    let mut messages = vec![LlmMessage::User(request.parts)];
    for _attempt in 1..=2 {
        let (text, usage) = one_turn(llm, &system, &messages, Some(&schema), deadline).await?;
        on_usage(usage).await?;
        // An empty answer (a safety block, or only thinking) is asked again as it was: an empty model turn is refused.
        if js_trim(&text).is_empty() {
            continue;
        }
        match check(&text, request.schema) {
            Ok(value) => return Ok(value),
            Err(reason) => {
                let again = format!("That answer was not valid ({reason}). Answer again with only the JSON object.");
                messages.push(LlmMessage::Assistant { text, tool_calls: vec![], meta: Map::new() });
                messages.push(LlmMessage::User(vec![LlmPart::Text(again)]));
            }
        }
    }
    Err(ApiError::new(503, "llm_bad_answer").into())
}

/// One plain text answer, trimmed.
pub async fn run_write(
    llm: &Llm,
    request: WriteRequest,
    deadline: Instant,
    on_usage: OnUsage<'_>,
) -> Result<String, Failure> {
    let messages = [LlmMessage::User(request.parts)];
    let (text, usage) = one_turn(llm, &request.system, &messages, None, deadline).await?;
    on_usage(usage).await?;
    Ok(js_trim(&text).to_string())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::schema::{array, object, string};

    #[test]
    fn an_answer_is_read_out_of_its_fence_and_a_bad_one_explained() {
        for text in [" {\"a\":[]} ", "```json\n{\"a\":[]}\n```", "```\n{\"a\":[]}```"] {
            assert_eq!(unfenced(text), "{\"a\":[]}");
        }
        let schema = object([("a", array(string())), ("b c", string())]);
        assert_eq!(check("Sure!", &schema).unwrap_err(), "not JSON");
        assert_eq!(
            check(&json!({ "a": ["x", 1] }).to_string(), &schema).unwrap_err(),
            "✖ Invalid input: expected string, received undefined\n  → at [\"b c\"]\n\
             ✖ Invalid input: expected string, received number\n  → at a[1]"
        );
    }
}
