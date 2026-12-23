use std::pin::Pin;
use std::time::Instant;

use futures::stream::{self, BoxStream};
use futures::{Stream, StreamExt};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use super::Llm;
use super::extract::prettify;
use super::turn::{Failure, ToolDefinition, Turn, TurnRequest};
use super::types::{ChatEvent, ChatRequest, LlmMessage, LlmTool, LlmToolCall};
use crate::errors::Res;

/// The tool loop: one model turn after another, streaming the text, running every tool the model calls and handing the
/// results back, until a turn calls no tool or `max_steps` turns have run (on the last the tools stay declared but may
/// not be called, so the model must answer in words). A tool's failure goes back to the model as its result; it never
/// ends the chat.
pub async fn run_chat(
    llm: &Llm,
    request: ChatRequest<'_>,
    deadline: Instant,
    events: mpsc::Sender<ChatEvent>,
) -> Result<(), Failure> {
    // Nobody listening means the stream was dropped, and this work with it.
    let emit = async |event| drop(events.send(event).await);
    let tools: Vec<ToolDefinition> = request
        .tools
        .iter()
        .map(|tool| ToolDefinition {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters.json_schema(),
        })
        .collect();
    let max_steps = request.max_steps.max(1);
    let mut messages = request.messages;

    for step in 1..=max_steps {
        let last = step == max_steps;
        let asked = TurnRequest {
            system: &request.system,
            messages: &messages,
            tools: &tools,
            tools_forbidden: last,
            json: None,
        };
        let mut turn = Turn::start(llm, &asked, deadline).await?;
        let mut text = String::new();
        while let Some(delta) = turn.next_text().await? {
            text.push_str(&delta);
            emit(ChatEvent::Text(delta)).await;
        }
        let end = turn.end();
        if let Some(usage) = end.usage {
            emit(ChatEvent::Usage(usage)).await;
        }
        if end.calls.is_empty() || last || tools.is_empty() {
            return Ok(());
        }

        messages.push(LlmMessage::Assistant { text, tool_calls: end.calls.clone(), meta: end.meta });
        for call in end.calls {
            emit(ChatEvent::Tool(call.name.clone())).await;
            let result = run_tool(&request.tools, &call).await;
            messages.push(LlmMessage::Tool { call_id: call.id, name: call.name, result });
        }
    }
    Ok(())
}

async fn run_tool(tools: &[LlmTool<'_>], call: &LlmToolCall) -> Value {
    let Some(tool) = tools.iter().find(|tool| tool.name == call.name) else {
        return json!({ "error": "Unknown tool." });
    };
    let none = json!({});
    let args = match tool.parameters.check(Some(if call.args.is_null() { &none } else { &call.args })) {
        Ok(args) => args,
        Err(issues) => {
            return json!({ "error": format!("Invalid arguments: {}", prettify(&issues)) });
        }
    };
    (tool.run)(args).await.unwrap_or_else(|error| {
        eprintln!("[llm] tool {} failed: {error}", call.name);
        json!({ "error": "The tool failed." })
    })
}

/// The events `work` sends, as a stream that does the work while it is read; a failure comes last, after every event
/// sent before it. Dropping the stream drops the work.
pub fn stream_of<'a, W>(work: impl FnOnce(mpsc::Sender<ChatEvent>) -> W) -> BoxStream<'a, Res<ChatEvent>>
where
    W: Future<Output = Res<()>> + Send + 'a,
{
    let (sender, receiver) = mpsc::channel(1);
    events_then_failure(Box::pin(work(sender)), receiver).boxed()
}

fn events_then_failure<'a>(
    work: Pin<Box<dyn Future<Output = Res<()>> + Send + 'a>>,
    receiver: mpsc::Receiver<ChatEvent>,
) -> impl Stream<Item = Res<ChatEvent>> + Send + 'a {
    stream::unfold((Some(work), None, receiver), |(mut work, mut failure, mut receiver)| async move {
        while let Some(running) = &mut work {
            tokio::select! {
                biased;
                Some(event) = receiver.recv() => return Some((Ok(event), (work, failure, receiver))),
                done = running => {
                    failure = done.err();
                    work = None;
                }
            }
        }
        if let Some(event) = receiver.recv().await {
            return Some((Ok(event), (work, failure, receiver)));
        }
        failure.take().map(|error| (Err(error), (work, failure, receiver)))
    })
}
