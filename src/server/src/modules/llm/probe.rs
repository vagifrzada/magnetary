//! `magnetary-server llm-probe <question> [--audio <file>]` checks the model behind the LLM_* keys in .env after a swap:
//! one chat turn with a dummy tool (does it call tools and stream?), then one JSON draft from a sentence, or from a
//! recorded file with --audio (does it hear?). It prints the answers and the tokens used, never the key.

use std::io::Write;
use std::path::Path;
use std::sync::Mutex;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};

use crate::clock::iso;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::llm::{ChatEvent, ChatRequest, ExtractRequest, Llm, LlmMessage, LlmPart, LlmTool, LlmUsage};
use crate::schema::{object, string};

const USAGE: &str = "Usage: magnetary-server llm-probe \"<question>\" [--audio <file>]";
const SENTENCE: &str = "taksi 12 manat dünən";

fn audio_type(file: &str) -> Option<&'static str> {
    match Path::new(file).extension()?.to_str()?.to_lowercase().as_str() {
        "m4a" => Some("audio/mp4"),
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "ogg" => Some("audio/ogg"),
        "aac" => Some("audio/aac"),
        _ => None,
    }
}

pub async fn run(deps: &Deps, args: &[&str]) -> Res<()> {
    let mut words = args.to_vec();
    let mut audio_file = None;
    if let Some(at) = words.iter().position(|word| *word == "--audio") {
        audio_file = Some(*words.get(at + 1).ok_or_else(|| ApiError::other(USAGE))?);
        words.drain(at..at + 2);
    }
    let question = words.join(" ").trim().to_string();
    if question.is_empty() {
        return Err(ApiError::other(USAGE));
    }
    let llm = deps.llm.as_ref().ok_or_else(|| ApiError::other("LLM_PROVIDER is not set in .env."))?;
    println!("Provider: {} (audio {})\n", llm.label(), if llm.audio() { "on" } else { "off" });
    let today = iso(deps.clock.now())[..10].to_string();
    chat(llm, &today, question).await.map_err(|error| ApiError::other(format!("\nChat failed: {error}")))?;
    draft(llm, &today, audio_file).await.map_err(|error| ApiError::other(format!("Draft failed: {error}")))
}

async fn chat(llm: &Llm, today: &str, question: String) -> Res<()> {
    println!("1. Chat: {question}");
    let answer = json!({ "today": today });
    let tool = LlmTool {
        name: "probe_today",
        description: "Today's date in YYYY-MM-DD.",
        parameters: object([]),
        run: Box::new(move |_| std::future::ready(Ok(answer.clone())).boxed()),
    };
    let mut events = llm.chat(ChatRequest {
        system: "You are testing a connection. Use the tools you have when they help answer.".to_string(),
        messages: vec![LlmMessage::User(vec![LlmPart::Text(question)])],
        tools: vec![tool],
        // Two turns: the tool call, then the last turn, where the tools stay declared but may not be called.
        max_steps: 2,
    });
    while let Some(event) = events.next().await {
        match event? {
            ChatEvent::Text(delta) => {
                print!("{delta}");
                std::io::stdout().flush().map_err(ApiError::other)?;
            }
            ChatEvent::Tool(name) => println!("\n[tool] {name}"),
            ChatEvent::Usage(usage) => println!("\n[usage] in {}, out {}", usage.input_tokens, usage.output_tokens),
        }
    }
    Ok(())
}

async fn draft(llm: &Llm, today: &str, audio_file: Option<&str>) -> Res<()> {
    let part = match audio_file {
        None => LlmPart::Text(SENTENCE.to_string()),
        Some(file) => LlmPart::Audio {
            mime_type: audio_type(file)
                .ok_or_else(|| ApiError::other(format!("Unknown audio type: {file}")))?
                .to_string(),
            base64: STANDARD.encode(std::fs::read(file).map_err(ApiError::other)?),
        },
    };
    println!("\n2. Draft from {}", audio_file.map_or(format!("\"{SENTENCE}\""), String::from));
    let text = || string().nullable();
    let schema = object([("heard", text()), ("amount", text()), ("currency", text()), ("note", text())]);
    let used = Mutex::new(LlmUsage::default());
    let request = ExtractRequest {
        system: format!(
            "Turn what the person says about an expense into a draft. Today is {today}. \"heard\" is what they said, \
             word for word."
        ),
        parts: vec![part],
        schema: &schema,
        long: false,
    };
    let count = |usage: LlmUsage| {
        let mut used = used.lock().expect("no holder panics");
        used.input_tokens += usage.input_tokens;
        used.output_tokens += usage.output_tokens;
        std::future::ready(Ok(())).boxed()
    };
    let value: Value = llm.extract_counted(request, &count).await?;
    println!("{}", serde_json::to_string_pretty(&value).map_err(ApiError::other)?);
    let used = *used.lock().expect("no holder panics");
    println!("[usage] in {}, out {}", used.input_tokens, used.output_tokens);
    Ok(())
}
