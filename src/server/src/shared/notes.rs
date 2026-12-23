//! Markdown notes: the body's schema and the plain-text excerpt a tile shows.

use std::sync::LazyLock;

use fancy_regex::{Captures, Regex};
use serde::Deserialize;

use super::text::{js_pattern, js_trim, js_trim_end, js_trim_start, utf16_len};
use crate::schema::{Schema, iso_datetime, nullable, object, string};

pub const NOTE_MAX_LENGTH: i64 = 5000;

/// `base_updated_at` is the note's `updatedAt` the text was typed over (null: there was no note). Only offline mode
/// sends it; when the stored note's `updatedAt` differs, the save answers 409 `note_conflict`.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteBody {
    pub body: String,
    #[serde(default, deserialize_with = "nullable")]
    pub base_updated_at: Option<Option<String>>,
}

pub static NOTE_BODY: LazyLock<Schema> = LazyLock::new(|| {
    object([("body", string().max(NOTE_MAX_LENGTH)), ("baseUpdatedAt", iso_datetime().nullable().optional())])
});

/// The first lines of a note shown on its tile.
const EXCERPT_LINES: usize = 3;
const EXCERPT_CHARS: usize = 160;

/// What a backslash can escape. Each is swapped for a private-use character while the marks are read.
const ESCAPABLE: &str = "\\`*_{}[]()#+-.!~>|<";
const ESCAPE_BASE: u32 = 0xe000;

fn js(source: &str) -> Regex {
    Regex::new(&js_pattern(source)).expect("a pattern in the code compiles")
}

macro_rules! patterns {
    ($($name:ident = $source:expr;)*) => { $(static $name: LazyLock<Regex> = LazyLock::new(|| js($source));)* };
}

patterns! {
    FENCE = r"^(```|~~~)";
    RULE = r"^([-*_])( *\1){2,}$";
    QUOTE = r"^> ?";
    LIST_MARKER = r"^(?:[-*+]|\d+[.)])\s+";
    TASK_MARKER = r"^\[[ xX]\]\s+";
    HEADING = r"^#{1,6}(?:\s+|$)";
    HEADING_CLOSE = r"\s+#+$";
    SETEXT = r"^(?:=+|-+)$";
    TABLE_DELIMITER = r"^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$";
    // An HTML tag or comment with the spaces around it. Angle brackets that are not tag-shaped stay as typed.
    TAG = r"( ?)(?:<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?\/?>|<!--.*?-->)( ?)";
    IMAGE = r"!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)";
    LINK = r"\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)";
    AUTOLINK = r"<([A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*)>";
    MAIL_LINK = r"<([^\s<>@]+@[^\s<>@]+)>";
    CODE = r"`+([^`]+)`+";
    STRIKE = r"~~(?=\S)(.+?)(?<=\S)~~";
    STRONG = r"\*\*(?=\S)(.+?)(?<=\S)\*\*";
    STRONG_LINE = r"(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)";
    EMPHASIS = r"(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])";
    EMPHASIS_LINE = r"(?<![\w_])_(?=\S)(.+?)(?<=\S)_(?![\w_])";
}

fn matches(pattern: &Regex, text: &str) -> bool {
    pattern.is_match(text).unwrap_or(false)
}

fn without(pattern: &Regex, text: &str) -> String {
    pattern.replace(text, "").into_owned()
}

/// Block marks at the start of a line: quotes, then a list marker and its task box, then a heading.
fn strip_block_marks(line: &str) -> String {
    let mut rest = line.to_string();
    while matches(&QUOTE, &rest) {
        rest = js_trim_start(&without(&QUOTE, &rest)).to_string();
    }
    if matches(&LIST_MARKER, &rest) {
        rest = without(&TASK_MARKER, &without(&LIST_MARKER, &rest));
    }
    if matches(&HEADING, &rest) { without(&HEADING_CLOSE, &without(&HEADING, &rest)) } else { rest }
}

/// Emphasis, code and link marks inside a line. A single `*` or `_` counts only when it wraps text at word edges.
fn strip_inline_marks(line: &str) -> String {
    let mut text = line.to_string();
    for pattern in [&IMAGE, &LINK, &AUTOLINK, &MAIL_LINK] {
        text = pattern.replace_all(&text, "$1").into_owned();
    }
    text = TAG
        .replace_all(&text, |tag: &Captures<str>| {
            let (before, after) = (&tag[1], &tag[2]);
            if !before.is_empty() && !after.is_empty() { " ".to_string() } else { format!("{before}{after}") }
        })
        .into_owned();
    for pattern in [&CODE, &STRIKE, &STRONG, &STRONG_LINE, &EMPHASIS, &EMPHASIS_LINE] {
        text = pattern.replace_all(&text, "$1").into_owned();
    }
    text
}

fn escape(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        let Some(next) = chars.next() else {
            out.push(c);
            break;
        };
        match ESCAPABLE.find(next) {
            Some(at) => out.push(char::from_u32(ESCAPE_BASE + at as u32).expect("a private-use character")),
            None => out.extend([c, next]),
        }
    }
    out
}

fn unescape(line: &str) -> String {
    line.chars()
        .map(|c| {
            let at = (c as u32).wrapping_sub(ESCAPE_BASE) as usize;
            ESCAPABLE.as_bytes().get(at).map_or(c, |b| *b as char)
        })
        .collect()
}

fn clean_inline(text: &str) -> String {
    js_trim(&unescape(&strip_inline_marks(text))).to_string()
}

/// A table row's cells, each cleaned and joined with a space. Escaped pipes are already swapped out.
fn table_cells(line: &str) -> String {
    let line = line.strip_prefix('|').unwrap_or(line);
    let line = line.strip_suffix('|').unwrap_or(line);
    let cells = line.split('|').map(|cell| clean_inline(js_trim(cell)));
    cells.filter(|cell| !cell.is_empty()).collect::<Vec<_>>().join(" ")
}

/// The note's non-empty lines as plain text: heading, list, task and quote markers, emphasis and code marks, link
/// targets and HTML tags removed; fence, rule, setext underline and table delimiter lines dropped; table cells joined
/// with a space; backslash escapes undone.
pub fn note_lines(markdown: &str) -> Vec<String> {
    let raws: Vec<&str> = markdown.split('\n').map(js_trim).collect();
    let mut lines = vec![];
    let (mut fenced, mut in_table, mut after_text) = (false, false, false);
    for (index, line) in raws.iter().enumerate() {
        if matches(&FENCE, line) {
            fenced = !fenced;
            after_text = false;
            continue;
        }
        if fenced {
            if !line.is_empty() {
                lines.push(line.to_string());
            }
            continue;
        }
        let escaped = escape(line);
        let next = escape(raws.get(index + 1).unwrap_or(&""));
        let is_delimiter = escaped.contains('|') && matches(&TABLE_DELIMITER, &escaped);
        let starts_table = escaped.contains('|') && next.contains('|') && matches(&TABLE_DELIMITER, &next);
        let was_text = std::mem::take(&mut after_text);
        if is_delimiter {
            in_table = true;
            continue;
        }
        if in_table && !escaped.contains('|') {
            in_table = false;
        }
        if matches(&RULE, line) || (was_text && matches(&SETEXT, line)) {
            continue;
        }
        in_table |= starts_table;
        let text = if in_table && escaped.contains('|') {
            table_cells(&escaped)
        } else {
            clean_inline(js_trim(&strip_block_marks(&escaped)))
        };
        if text.is_empty() {
            continue;
        }
        lines.push(text);
        after_text = true;
    }
    lines
}

/// The first three lines of `note_lines`, joined with a newline, cut to 160 characters at the last space (and ended
/// with …) when longer. The flag is true when anything was left out.
pub fn note_excerpt(markdown: &str) -> (String, bool) {
    let lines = note_lines(markdown);
    let joined = lines[..lines.len().min(EXCERPT_LINES)].join("\n");
    if utf16_len(&joined) <= EXCERPT_CHARS {
        return (joined, lines.len() > EXCERPT_LINES);
    }
    // One character past the limit, so a space right at the limit ends the cut there.
    let units: Vec<u16> = joined.encode_utf16().collect();
    let head = &units[..EXCERPT_CHARS + 1];
    let space = head.iter().rposition(|unit| [32, 10].contains(unit)).unwrap_or(0);
    let cut = String::from_utf16_lossy(&units[..if space > 0 { space } else { EXCERPT_CHARS }]);
    (format!("{}…", js_trim_end(&cut)), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_become_plain_text() {
        let cases = [
            ("# Title #\n\n- [x] **Buy** milk\n1. _two_ `code`", vec!["Title", "Buy milk", "two code"]),
            (
                "> > quoted\n---\nHead\n===\nsnake_case_name 2 * 3 * 4",
                vec!["quoted", "Head", "snake_case_name 2 * 3 * 4"],
            ),
            ("| a | **b** |\n|---|:-:|\n| 1 | x \\| y |\nafter", vec!["a b", "1 x | y", "after"]),
            (
                "```js\nconst a = '*';\n```\n[site](https://a.b/(c)) ![pic](x.png) <https://z.y>",
                vec!["const a = '*';", "site pic https://z.y"],
            ),
            ("a <b>bold</b> <br> c <!-- no --> d 1 < 2 \\*kept\\*", vec!["a bold  c d 1 < 2 *kept*"]),
            ("**şəkil** ~~yox~~ __hə__", vec!["şəkil yox hə"]),
        ];
        for (markdown, lines) in cases {
            assert_eq!(note_lines(markdown), lines, "{markdown}");
        }
    }

    #[test]
    fn excerpts_cut_at_a_space() {
        assert_eq!(note_excerpt("a\nb\nc\nd"), ("a\nb\nc".into(), true));
        assert_eq!(note_excerpt("a"), ("a".into(), false));
        let (excerpt, more) = note_excerpt(&"word ".repeat(40));
        assert!(more && excerpt.ends_with("word…") && excerpt.chars().count() == 160);
        assert_eq!(note_excerpt(&"x".repeat(200)).0.chars().count(), 161);
    }
}
