//! JavaScript's idea of a string's length and whitespace, so limits and trimming agree with the web app.

use std::sync::LazyLock;

use regex::{Captures, Regex};
use serde_json::Value;

/// Characters as JavaScript counts them (UTF-16 units).
pub fn utf16_len(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

fn is_js_space(c: char) -> bool {
    c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace())
}

/// `text.trim()`.
pub fn js_trim(text: &str) -> &str {
    text.trim_matches(is_js_space)
}

pub fn js_trim_start(text: &str) -> &str {
    text.trim_start_matches(is_js_space)
}

pub fn js_trim_end(text: &str) -> &str {
    text.trim_end_matches(is_js_space)
}

/// `text.slice(0, units)`; a character cut in half is dropped.
pub fn js_prefix(text: &str, units: usize) -> &str {
    let mut taken = 0;
    for (at, c) in text.char_indices() {
        taken += c.len_utf16();
        if taken > units {
            return &text[..at];
        }
    }
    text
}

/// JavaScript's `\s`.
const JS_SPACE: &str =
    r"\t\n\x0B\x0C\r\x20\u{A0}\u{1680}\u{2000}-\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}";

/// A JavaScript pattern as Rust's regex crates read it: `\d` and `\w` are ASCII only, `\s` is JavaScript's whitespace,
/// and `.` stops at every line end.
pub fn js_pattern(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut in_class = false;
    let mut chars = source.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                let next = chars.next().unwrap_or('\\');
                let class = match next {
                    'd' => "0-9",
                    'w' => "A-Za-z0-9_",
                    's' | 'S' => JS_SPACE,
                    _ => {
                        out.extend([c, next]);
                        continue;
                    }
                };
                match (in_class, next) {
                    (true, _) => out.push_str(class),
                    (false, 'S') => out.push_str(&format!("[^{class}]")),
                    (false, _) => out.push_str(&format!("[{class}]")),
                }
            }
            '.' if !in_class => out.push_str(r"[^\n\r\u{2028}\u{2029}]"),
            '[' if in_class => out.push_str(r"\["),
            _ => {
                in_class = if c == '[' { true } else { in_class && c != ']' };
                out.push(c);
            }
        }
    }
    out
}

/// `text` as JSON. A string cut in the middle of an emoji holds half of a surrogate pair, which JavaScript writes and
/// reads and serde_json refuses, so such an escape becomes the replacement character.
pub fn read_json(text: &str) -> Option<Value> {
    static ESCAPES: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\\u[dD][89abAB][0-9a-fA-F]{2}\\u[dD][c-fC-F][0-9a-fA-F]{2}|(\\u[dD][89a-fA-F][0-9a-fA-F]{2})|\\.")
            .expect("a tested pattern")
    });
    serde_json::from_str(text).ok().or_else(|| {
        let whole = |found: &Captures| if found.get(1).is_some() { r"\ufffd".into() } else { found[0].to_string() };
        serde_json::from_str(&ESCAPES.replace_all(text, whole)).ok()
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn patterns_read_as_in_javascript() {
        let is = |source: &str, text: &str| regex::Regex::new(&js_pattern(source)).unwrap().is_match(text);
        assert!(is(r"^\w\d$", "a1") && !is(r"^\w$", "ə") && !is(r"^\d$", "\u{661}"));
        assert!(
            is(r"^\s$", "\u{feff}") && !is(r"^\s$", "\u{85}") && is(r"^[^\s<]$", "\u{85}") && is(r"^\S$", "\u{85}")
        );
        assert!(!is(r"^.$", "\r") && is(r"^[.]$", ".") && !is(r"^[.]$", "a"));
    }

    #[test]
    fn half_a_surrogate_pair_still_reads() {
        let text = r#"{"a":"x\ud83dy","b":"\ud83d\ude00","c":"\\ud83d","d":"\udc00"}"#;
        let read = json!({ "a": "x\u{fffd}y", "b": "😀", "c": r"\ud83d", "d": "\u{fffd}" });
        assert_eq!(read_json(text), Some(read));
        assert_eq!(read_json("{"), None);
    }
}
