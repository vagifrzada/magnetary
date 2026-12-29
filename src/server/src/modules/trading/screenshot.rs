//! The planned position on a chart's screenshot, read by the assistant for the calculator. Nothing is stored.

use std::sync::LazyLock;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::images::image_kind;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::llm::{ExtractRequest, LlmPart};
use crate::modules::llm::public::{Feature, scoped_llm};
use crate::schema::{Schema, array, either, number, object, one_of, string};
use crate::scope::Scope;

const MAX_TARGETS: usize = 5;

const PROMPT: &str = "\
You read a screenshot of a futures trading chart and give the prices of the planned position on it.
A chart's position tool draws two boxes that share one edge. The shared edge is the entry. The far edge of the red or \
pink box is the stop loss, and the far edge of the green or teal box is the take profit. On the price scale the entry \
usually has a gray label, the target a green one and the stop a red one. There may also be order lines or a form that \
name the entry, SL and TP.
Other labels are not part of the position: one with a plus is the cursor, and one with a countdown under it (like \
03:50) is the current price. Fibonacci levels, trend lines and gray zones are not targets.
- side: \"long\" when the target is above the entry, \"short\" when it is below.
- entry, stop, targets: each price exactly as printed. targets has every take profit, the nearest to the entry first.
- Never work a price out from the scale or guess it: null (or left out of targets) when it is not printed.";

static ANSWER: LazyLock<Schema> = LazyLock::new(|| {
    let price = || either([string(), number()]);
    object([
        ("side", one_of(&["long", "short"]).nullable().optional()),
        ("entry", price().nullable().optional()),
        ("stop", price().nullable().optional()),
        ("targets", array(price()).nullable().optional()),
    ])
});

#[derive(Default, Deserialize)]
struct Answer {
    side: Option<String>,
    entry: Option<Value>,
    stop: Option<Value>,
    targets: Option<Vec<Value>>,
}

/// The prices as plain decimals ('49130.5'), null for one that is not in the picture.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct ScreenshotView {
    side: Option<&'static str>,
    entry: Option<String>,
    stop: Option<String>,
    /// The nearest to the entry first.
    targets: Vec<String>,
}

/// A price above zero, with how it is written in a field. '49,130.5', '1.492,54' and '0,003158' are read too.
fn price(raw: &Value) -> Option<(f64, String)> {
    static GROUPED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[1-9]\d{0,2}(,\d{3})+$").unwrap());
    static PLAIN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{1,12}(\.\d{1,12})?$").unwrap());
    let mut text = match raw {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => return None,
    };
    text.retain(|c| !c.is_whitespace() && c != '$');
    text = match (text.rfind(','), text.rfind('.')) {
        (Some(comma), Some(dot)) if comma > dot => text.replace('.', "").replace(',', "."),
        (Some(_), Some(_)) => text.replace(',', ""),
        (Some(_), None) if GROUPED.is_match(&text) => text.replace(',', ""),
        (Some(_), None) => text.replace(',', "."),
        _ => text,
    };
    let value: f64 = PLAIN.is_match(&text).then(|| text.parse().ok()).flatten()?;
    (value > 0.0).then_some((value, text))
}

/// Only prices that fit together. The side follows them, whatever the model called it: a stop under the entry is a
/// long. A target on the wrong side of the entry is dropped.
fn clean(answer: &Answer) -> ScreenshotView {
    let entry = answer.entry.as_ref().and_then(price);
    let at = entry.as_ref().map(|(value, _)| *value);
    let stop = answer.stop.as_ref().and_then(price).filter(|(value, _)| Some(*value) != at);
    let mut targets: Vec<(f64, String)> =
        answer.targets.iter().flatten().filter_map(price).filter(|(value, _)| Some(*value) != at).collect();
    let long = match (at, &stop, targets.first()) {
        (Some(at), Some((stop, _)), _) => Some(*stop < at),
        (Some(at), None, Some((target, _))) => Some(*target > at),
        (None, Some((stop, _)), Some((target, _))) => Some(stop < target),
        _ => answer.side.as_deref().map(|side| side == "long"),
    };
    if let (Some(at), Some(long)) = (at, long) {
        targets.retain(|(value, _)| (*value > at) == long);
    }
    // The nearest first: upwards for a long, downwards for a short.
    targets.sort_by(|(a, _), (b, _)| if long == Some(false) { b.total_cmp(a) } else { a.total_cmp(b) });
    targets.dedup_by(|a, b| a.0 == b.0);
    targets.truncate(MAX_TARGETS);
    ScreenshotView {
        side: long.map(|long| if long { "long" } else { "short" }),
        entry: entry.map(|(_, text)| text),
        stop: stop.map(|(_, text)| text),
        targets: targets.into_iter().map(|(_, text)| text).collect(),
    }
}

pub async fn read_position(deps: &Deps, scope: Scope, file: &[u8]) -> Res<ScreenshotView> {
    let kind = image_kind(file).ok_or_else(|| ApiError::new(415, "image_type"))?;
    let picture = LlmPart::Image { mime_type: kind.to_string(), base64: STANDARD.encode(file) };
    let answer: Answer = scoped_llm(deps, scope, Feature::Screenshots)
        .await?
        .extract(ExtractRequest {
            system: PROMPT.to_string(),
            parts: vec![picture, LlmPart::Text("Read the position.".to_string())],
            schema: &ANSWER,
            long: false,
        })
        .await?;
    Ok(clean(&answer))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn read(answer: Value) -> (Option<&'static str>, Option<String>, Option<String>, Vec<String>) {
        assert!(ANSWER.accepts(&answer), "{answer}");
        let view = clean(&serde_json::from_value(answer).unwrap());
        (view.side, view.entry, view.stop, view.targets)
    }

    #[test]
    fn prices_as_they_are_printed() {
        for (raw, plain) in [
            (json!("49,130.5"), Some("49130.5")),
            (json!("1.492,54"), Some("1492.54")),
            (json!("49,130"), Some("49130")),
            (json!("0,003158"), Some("0.003158")),
            (json!(" $68.340 "), Some("68.340")),
            (json!(0.5), Some("0.5")),
            (json!("0"), None),
            (json!("-5"), None),
            (json!("about 5"), None),
        ] {
            assert_eq!(price(&raw).map(|(_, text)| text).as_deref(), plain, "{raw}");
        }
    }

    #[test]
    fn the_side_follows_the_prices_and_what_does_not_fit_is_left_out() {
        let text = |prices: &[&str]| prices.iter().map(|price| price.to_string()).collect::<Vec<_>>();
        let some = |price: &str| Some(price.to_string());
        let long = json!({ "side": "short", "entry": "100", "stop": "90", "targets": ["130", "80", "110", "110"] });
        assert_eq!(read(long), (Some("long"), some("100"), some("90"), text(&["110", "130"])));
        let short = json!({ "side": null, "entry": "100", "stop": null, "targets": ["80", "95"] });
        assert_eq!(read(short), (Some("short"), some("100"), None, text(&["95", "80"])));
        let same = json!({ "side": "long", "entry": "100", "stop": "100" });
        assert_eq!(read(same), (Some("long"), some("100"), None, vec![]));
        assert_eq!(read(json!({ "side": "long", "entry": null, "targets": [] })), (Some("long"), None, None, vec![]));
    }
}
