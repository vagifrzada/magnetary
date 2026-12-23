//! Request validation: small schemas checked against JSON values, answering the same issues (`code`, `path`,
//! `message`, …) as the zod schemas in `src/shared`, which the web app's forms read. Write a schema here as the
//! twin of its zod one: `string().trim().min(1).max(60)`, `object([...]).strict()`, `.optional()`, `.nullable()`.

use std::sync::{Arc, LazyLock};

use regex::Regex;
use serde::Serialize;
use serde::de::{Deserialize, DeserializeOwned, Deserializer};
use serde_json::{Map, Number, Value, json};

use crate::errors::{ApiError, Res};
use crate::shared::dates::is_date;
use crate::shared::text::{js_pattern, js_trim};

/// One validation problem, in zod's shape.
#[derive(Clone, Debug, Serialize)]
pub struct Issue {
    #[serde(flatten)]
    pub rest: Map<String, Value>,
    pub path: Vec<Value>,
    pub message: String,
    /// The value is still usable, so later checks and the object's own rules also run (zod's `continue`).
    #[serde(skip)]
    pub soft: bool,
}

impl Issue {
    fn new(rest: Value, message: impl Into<String>, soft: bool) -> Issue {
        let Value::Object(rest) = rest else { unreachable!("an issue is built from an object") };
        Issue { rest, path: vec![], message: message.into(), soft }
    }

    pub fn custom(path: Vec<Value>, message: impl Into<String>) -> Issue {
        Issue { path, ..Issue::new(json!({ "code": "custom" }), message, true) }
    }
}

/// Collects the issues of a rule over a whole value (zod's `superRefine`).
#[derive(Default)]
pub struct Refinement(Vec<Issue>);

impl Refinement {
    pub fn issue(&mut self, field: &str, message: impl Into<String>) {
        self.0.push(Issue::custom(vec![json!(field)], message));
    }
}

type Predicate = Arc<dyn Fn(&Value) -> bool + Send + Sync>;
type Mapping = Arc<dyn Fn(Value) -> Value + Send + Sync>;
type Rule = Arc<dyn Fn(&Value, &mut Refinement) + Send + Sync>;

#[derive(Clone)]
enum Step {
    /// Trims, lowercases or rewrites the value; never fails.
    Map(Mapping),
    MinLength(usize, Option<&'static str>),
    MaxLength(usize, Option<&'static str>),
    Pattern {
        regex: Regex,
        format: &'static str,
        source: &'static str,
        message: String,
    },
    Int,
    Min(f64),
    Max(f64),
    Refine(Predicate, &'static str),
    Rule(Rule),
    /// Stops here when anything before it failed (zod's `pipe`).
    Pipe,
}

#[derive(Clone)]
enum Kind {
    Str,
    Num {
        coerce: bool,
    },
    Bool,
    OneOf(Vec<Value>),
    Array(Box<Schema>),
    Object {
        fields: Vec<(&'static str, Schema)>,
        strict: bool,
    },
    /// Objects told apart by a string field.
    Tagged {
        tag: &'static str,
        options: Vec<(&'static str, Schema)>,
    },
    Either(Vec<Schema>),
    Any,
}

#[derive(Clone)]
pub struct Schema {
    kind: Kind,
    steps: Vec<Step>,
    optional: bool,
    nullable: bool,
    default: Option<Value>,
}

fn schema(kind: Kind) -> Schema {
    Schema { kind, steps: vec![], optional: false, nullable: false, default: None }
}

pub fn string() -> Schema {
    schema(Kind::Str)
}
pub fn number() -> Schema {
    schema(Kind::Num { coerce: false })
}
/// A number from a query string.
pub fn coerced_number() -> Schema {
    schema(Kind::Num { coerce: true })
}
pub fn boolean() -> Schema {
    schema(Kind::Bool)
}
/// Any JSON value.
pub fn any() -> Schema {
    schema(Kind::Any)
}
/// One of these strings (`z.enum`, `z.literal`).
pub fn one_of(values: &[&str]) -> Schema {
    schema(Kind::OneOf(values.iter().map(|value| json!(value)).collect()))
}
/// One of these JSON values.
pub fn literal(values: Vec<Value>) -> Schema {
    schema(Kind::OneOf(values))
}
pub fn array(items: Schema) -> Schema {
    schema(Kind::Array(Box::new(items)))
}
/// Unknown keys are dropped; `.strict()` refuses them.
pub fn object<const N: usize>(fields: [(&'static str, Schema); N]) -> Schema {
    schema(Kind::Object { fields: fields.into(), strict: false })
}
/// Objects told apart by the string in `tag` (`z.discriminatedUnion`); each option is an object with that literal.
pub fn tagged<const N: usize>(tag: &'static str, options: [(&'static str, Schema); N]) -> Schema {
    schema(Kind::Tagged { tag, options: options.into() })
}

/// What any of these schemas accepts (`z.union`); the first that does cleans the value. End an option with `.pipe()`
/// where its zod twin ends with a transform: a value it nearly fits is then reported with every option's issues, not
/// with its own alone.
pub fn either<const N: usize>(options: [Schema; N]) -> Schema {
    schema(Kind::Either(options.into()))
}

const UUID: &str = r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$";
const DATE: &str = r"^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))$";
const DATETIME: &str = r"^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))T(?:(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|([+-](?:[01]\d|2[0-3]):[0-5]\d)))$";
const EMAIL: &str =
    r"^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$";

fn js_regex(source: &str) -> Regex {
    Regex::new(&js_pattern(source)).expect("a pattern in the code compiles")
}

pub fn uuid() -> Schema {
    string().format(UUID, "uuid", "Invalid UUID")
}
pub fn iso_date() -> Schema {
    string().format(DATE, "date", "Invalid ISO date")
}
/// A moment with `Z` or an offset.
pub fn iso_datetime() -> Schema {
    string().format(DATETIME, "datetime", "Invalid ISO datetime")
}
pub fn email(message: &'static str) -> Schema {
    string().format(EMAIL, "email", message)
}

impl Schema {
    fn step(mut self, step: Step) -> Schema {
        self.steps.push(step);
        self
    }

    fn format(self, source: &'static str, format: &'static str, message: &str) -> Schema {
        self.step(Step::Pattern { regex: js_regex(source), format, source, message: message.to_string() })
    }

    pub fn trim(self) -> Schema {
        self.map(|value| match value {
            Value::String(text) => json!(js_trim(&text)),
            other => other,
        })
    }

    pub fn lowercase(self) -> Schema {
        self.map(|value| match value {
            Value::String(text) => json!(text.to_lowercase()),
            other => other,
        })
    }

    /// Cleans a string before every check of this schema, whatever their order (zod's `a.pipe(b)` with `a` a cleanup).
    pub fn cleaned(mut self, clean: impl Fn(&str) -> String + Send + Sync + 'static) -> Schema {
        let step = Step::Map(Arc::new(move |value| match value {
            Value::String(text) => json!(clean(&text)),
            other => other,
        }));
        self.steps.insert(0, step);
        self
    }

    /// Rewrites a value that passed so far (zod's `transform`).
    pub fn map(self, f: impl Fn(Value) -> Value + Send + Sync + 'static) -> Schema {
        self.step(Step::Map(Arc::new(f)))
    }

    /// The checks after it run only when everything before it passed (zod's `pipe`).
    pub fn pipe(self) -> Schema {
        self.step(Step::Pipe)
    }

    /// The fewest characters of a string, items of an array, or the least a number may be.
    pub fn min(self, least: i64) -> Schema {
        match self.kind {
            Kind::Num { .. } => self.step(Step::Min(least as f64)),
            _ => self.step(Step::MinLength(least as usize, None)),
        }
    }

    pub fn max(self, most: i64) -> Schema {
        match self.kind {
            Kind::Num { .. } => self.step(Step::Max(most as f64)),
            _ => self.step(Step::MaxLength(most as usize, None)),
        }
    }

    /// `min` for a string or an array, with its own message.
    pub fn min_msg(self, least: usize, message: &'static str) -> Schema {
        self.step(Step::MinLength(least, Some(message)))
    }

    pub fn max_msg(self, most: usize, message: &'static str) -> Schema {
        self.step(Step::MaxLength(most, Some(message)))
    }

    /// A whole number within JavaScript's safe range.
    pub fn int(self) -> Schema {
        self.step(Step::Int)
    }

    /// `source` is the JavaScript pattern, as the zod schema writes it.
    pub fn regex(self, source: &'static str, message: &str) -> Schema {
        self.format(source, "regex", message)
    }

    pub fn refine(self, test: impl Fn(&Value) -> bool + Send + Sync + 'static, message: &'static str) -> Schema {
        self.step(Step::Refine(Arc::new(test), message))
    }

    /// A rule over the whole value that names the fields it is about.
    pub fn rule(self, rule: impl Fn(&Value, &mut Refinement) + Send + Sync + 'static) -> Schema {
        self.step(Step::Rule(Arc::new(rule)))
    }

    /// Refuses keys the object does not name.
    pub fn strict(mut self) -> Schema {
        if let Kind::Object { strict, .. } = &mut self.kind {
            *strict = true;
        }
        self
    }

    /// Makes every field of the object optional.
    pub fn partial(mut self) -> Schema {
        if let Kind::Object { fields, .. } = &mut self.kind {
            for (_, field) in fields {
                field.optional = true;
            }
        }
        self
    }

    pub fn optional(mut self) -> Schema {
        self.optional = true;
        self
    }

    pub fn nullable(mut self) -> Schema {
        self.nullable = true;
        self
    }

    pub fn default(mut self, value: impl Into<Value>) -> Schema {
        self.default = Some(value.into());
        self
    }

    /// The cleaned value as `T`, or 400 `validation`. `None` is a missing value (JavaScript's `undefined`).
    pub fn parse<T: DeserializeOwned>(&self, input: Option<&Value>) -> Res<T> {
        let value = self.check(input).map_err(ApiError::Validation)?;
        serde_json::from_value(value).map_err(|error| ApiError::other(format!("a checked body did not fit: {error}")))
    }

    /// The cleaned value, or every issue.
    pub fn check(&self, input: Option<&Value>) -> Result<Value, Vec<Issue>> {
        let mut issues = vec![];
        let value = self.run(input, &mut issues);
        if issues.is_empty() { Ok(value.unwrap_or(Value::Null)) } else { Err(issues) }
    }

    pub fn accepts(&self, input: &Value) -> bool {
        self.check(Some(input)).is_ok()
    }

    /// The value with its issues appended to `issues`; None for a missing optional value or one of the wrong type.
    fn run(&self, input: Option<&Value>, issues: &mut Vec<Issue>) -> Option<Value> {
        let input = match input {
            None if self.default.is_some() => return self.default.clone(),
            None if self.optional => return None,
            Some(Value::Null) if self.nullable => return Some(Value::Null),
            other => other,
        };
        let from = issues.len();
        if let Some(too_long) = self.oversized(input) {
            issues.push(too_long);
            return None;
        }
        let typed = self.typed(input, issues);
        let fits = typed.is_some();
        let mut value = typed.or_else(|| input.cloned())?;
        for step in &self.steps {
            // As in zod, a length is checked even on a value of the wrong type; every other check needs a sound value.
            let length = matches!(step, Step::MinLength(..) | Step::MaxLength(..) | Step::Pipe);
            if !length && issues[from..].iter().any(|issue| !issue.soft) {
                continue;
            }
            match step {
                Step::Pipe if issues[from..].iter().any(stops_a_pipe) => break,
                Step::Pipe => {}
                Step::Map(map) => value = map(value),
                Step::Rule(rule) => {
                    let mut found = Refinement::default();
                    rule(&value, &mut found);
                    issues.append(&mut found.0);
                }
                check => {
                    if let Some(issue) = failed(check, &mut value) {
                        issues.push(issue);
                    }
                }
            }
        }
        fits.then_some(value)
    }

    /// An array past its limit is refused before its items are looked at.
    fn oversized(&self, input: Option<&Value>) -> Option<Issue> {
        let (Kind::Array(_), Some(Value::Array(list))) = (&self.kind, input) else { return None };
        let limit = self.steps.iter().find(|step| matches!(step, Step::MaxLength(most, _) if list.len() > *most))?;
        failed(limit, &mut input?.clone()).map(|issue| Issue { soft: false, ..issue })
    }

    /// Whether the value is too far from this schema for its issues to stand alone in a union.
    fn gave_up(&self, issues: &[Issue]) -> bool {
        let piped = self.steps.iter().any(|step| matches!(step, Step::Pipe));
        issues.iter().any(|issue| !issue.soft || (piped && stops_a_pipe(issue)))
    }

    fn typed(&self, input: Option<&Value>, issues: &mut Vec<Issue>) -> Option<Value> {
        let mut wrong = |expected: &str| {
            issues.push(wrong_type(expected, input));
            None
        };
        match (&self.kind, input) {
            (Kind::Any, input) => Some(input.cloned().unwrap_or(Value::Null)),
            (Kind::Str, Some(value @ Value::String(_))) => Some(value.clone()),
            (Kind::Str, _) => wrong("string"),
            (Kind::Bool, Some(value @ Value::Bool(_))) => Some(value.clone()),
            (Kind::Bool, _) => wrong("boolean"),
            (Kind::Num { coerce: false }, Some(value @ Value::Number(_))) => Some(value.clone()),
            (Kind::Num { coerce: false }, _) => wrong("number"),
            (Kind::Num { coerce: true }, input) => match js_number(input) {
                Some(n) => Some(number_value(n)),
                None => {
                    let mut issue = wrong_type("number", None);
                    issue.rest.insert("received".into(), json!("NaN"));
                    issue.message = "Invalid input: expected number, received NaN".into();
                    issues.push(issue);
                    None
                }
            },
            (Kind::OneOf(values), Some(value)) if values.iter().any(|known| same_json(known, value)) => {
                Some(value.clone())
            }
            (Kind::OneOf(values), _) => {
                let shown = values.iter().map(Value::to_string).collect::<Vec<_>>().join("|");
                let message = if values.len() == 1 {
                    format!("Invalid input: expected {shown}")
                } else {
                    format!("Invalid option: expected one of {shown}")
                };
                issues.push(Issue::new(json!({ "code": "invalid_value", "values": values }), message, false));
                None
            }
            (Kind::Array(items), Some(Value::Array(list))) => {
                let mut clean = Vec::with_capacity(list.len());
                for (index, item) in list.iter().enumerate() {
                    let from = issues.len();
                    let value = items.run(Some(item), issues);
                    prefix(&mut issues[from..], &json!(index));
                    clean.push(value.unwrap_or(Value::Null));
                }
                Some(Value::Array(clean))
            }
            (Kind::Array(_), _) => wrong("array"),
            (Kind::Object { fields, strict }, Some(Value::Object(given))) => {
                let mut clean = Map::new();
                for (name, field) in fields {
                    let from = issues.len();
                    let value = field.run(given.get(*name), issues);
                    prefix(&mut issues[from..], &json!(name));
                    if let Some(value) = value {
                        clean.insert(name.to_string(), value);
                    }
                }
                let unknown: Vec<&String> =
                    given.keys().filter(|key| fields.iter().all(|(name, _)| name != key)).collect();
                if *strict && !unknown.is_empty() {
                    let shown = unknown.iter().map(|key| format!("\"{key}\"")).collect::<Vec<_>>().join(", ");
                    let message = format!("Unrecognized key{}: {shown}", if unknown.len() == 1 { "" } else { "s" });
                    issues.push(Issue::new(json!({ "code": "unrecognized_keys", "keys": unknown }), message, true));
                }
                Some(Value::Object(clean))
            }
            (Kind::Object { .. }, _) => wrong("object"),
            (Kind::Tagged { tag, options }, Some(value @ Value::Object(given))) => {
                let chosen = given.get(*tag).and_then(Value::as_str);
                match options.iter().find(|(name, _)| Some(*name) == chosen) {
                    Some((_, option)) => option.run(Some(value), issues),
                    None => {
                        let names: Vec<&str> = options.iter().map(|(name, _)| *name).collect();
                        let shown = names.iter().map(|name| format!("'{name}'")).collect::<Vec<_>>().join(" | ");
                        let rest = json!({
                            "code": "invalid_union", "errors": [], "note": "No matching discriminator",
                            "discriminator": tag, "options": names,
                        });
                        let message = format!("Invalid discriminator value. Expected {shown}");
                        issues.push(Issue { path: vec![json!(tag)], ..Issue::new(rest, message, false) });
                        None
                    }
                }
            }
            (Kind::Tagged { .. }, _) => wrong("object"),
            (Kind::Either(options), input) => {
                let mut tried = vec![];
                for option in options {
                    let mut found = vec![];
                    let value = option.run(input, &mut found);
                    if found.is_empty() {
                        return value;
                    }
                    tried.push((option.gave_up(&found), value, found));
                }
                if tried.iter().filter(|(gave_up, ..)| !gave_up).count() == 1 {
                    let (_, value, mut found) = tried.into_iter().find(|(gave_up, ..)| !gave_up)?;
                    issues.append(&mut found);
                    return value;
                }
                let errors: Vec<Vec<Issue>> = tried.into_iter().map(|(.., found)| found).collect();
                issues.push(Issue::new(json!({ "code": "invalid_union", "errors": errors }), "Invalid input", false));
                None
            }
        }
    }

    /// The JSON Schema a model is asked to answer in, as zod's `toJSONSchema` writes it (without its `$schema` key,
    /// which some providers refuse).
    pub fn json_schema(&self) -> Value {
        let mut out = match &self.kind {
            Kind::Any => json!({}),
            Kind::Str => json!({ "type": "string" }),
            Kind::Bool => json!({ "type": "boolean" }),
            Kind::Num { .. } if self.steps.iter().any(|step| matches!(step, Step::Int)) => {
                json!({ "type": "integer", "minimum": number_value(-MAX_SAFE), "maximum": number_value(MAX_SAFE) })
            }
            Kind::Num { .. } => json!({ "type": "number" }),
            Kind::OneOf(values) => literals(values),
            Kind::Array(items) => json!({ "type": "array", "items": items.json_schema() }),
            Kind::Object { fields, .. } => {
                let properties: Map<String, Value> =
                    fields.iter().map(|(name, field)| (name.to_string(), field.json_schema())).collect();
                let required: Vec<&str> =
                    fields.iter().filter(|(_, field)| !field.optional).map(|(name, _)| *name).collect();
                let mut out = json!({ "type": "object", "properties": properties });
                if !required.is_empty() {
                    out["required"] = json!(required);
                }
                out["additionalProperties"] = json!(false);
                out
            }
            Kind::Either(options) => any_of(options.iter().map(Schema::json_schema).collect()),
            Kind::Tagged { options, .. } => {
                json!({ "oneOf": options.iter().map(|(_, option)| option.json_schema()).collect::<Vec<_>>() })
            }
        };
        for step in &self.steps {
            let list = matches!(self.kind, Kind::Array(_));
            let (key, value) = match step {
                Step::MinLength(n, _) => (if list { "minItems" } else { "minLength" }, json!(n)),
                Step::MaxLength(n, _) => (if list { "maxItems" } else { "maxLength" }, json!(n)),
                Step::Min(n) => ("minimum", number_value(*n)),
                Step::Max(n) => ("maximum", number_value(*n)),
                Step::Pattern { source, format, .. } => {
                    match *format {
                        "regex" => {}
                        "datetime" => out["format"] = json!("date-time"),
                        format => out["format"] = json!(format),
                    }
                    ("pattern", json!(source))
                }
                _ => continue,
            };
            out[key] = value;
        }
        if self.nullable {
            out = any_of(vec![out, json!({ "type": "null" })]);
        }
        if let Some(default) = &self.default {
            out["default"] = default.clone();
        }
        out
    }
}

/// `enum`, or `const` for a single value, with the type the values share.
fn literals(values: &[Value]) -> Value {
    let kind = |value: &Value| match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        _ => "string",
    };
    let mut out = json!({});
    if let [first, rest @ ..] = values
        && rest.iter().all(|value| kind(value) == kind(first))
    {
        out["type"] = json!(kind(first));
    }
    match values {
        [only] => out["const"] = only.clone(),
        _ => out["enum"] = json!(values),
    }
    out
}

/// `anyOf`, written as one `type` list when every option is a bare type (`{ "type": ["string", "null"] }`).
fn any_of(options: Vec<Value>) -> Value {
    let mut types: Vec<&Value> = vec![];
    for option in &options {
        match option.as_object().filter(|option| option.len() == 1).and_then(|option| option.get("type")) {
            Some(Value::Array(list)) => types.extend(list),
            Some(one) => types.push(one),
            None => return json!({ "anyOf": options }),
        }
    }
    let mut seen = vec![];
    types.retain(|one| {
        !seen.contains(one) && {
            seen.push(*one);
            true
        }
    });
    json!({ "type": types })
}

/// Any issue ends a pipe but an unknown key, which says nothing about the value itself.
fn stops_a_pipe(issue: &Issue) -> bool {
    issue.rest.get("code").and_then(Value::as_str) != Some("unrecognized_keys")
}

fn prefix(issues: &mut [Issue], segment: &Value) {
    for issue in issues {
        issue.path.insert(0, segment.clone());
    }
}

fn wrong_type(expected: &str, input: Option<&Value>) -> Issue {
    let received = match input {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    };
    let message = format!("Invalid input: expected {expected}, received {received}");
    Issue::new(json!({ "expected": expected, "code": "invalid_type" }), message, false)
}

/// `1` and `1.0` are the same number in JSON.
fn same_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        _ => a == b,
    }
}

const MAX_SAFE: f64 = 9_007_199_254_740_991.0;

/// A whole number is written without a decimal part, so it reads back as an integer.
pub fn number_value(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() <= MAX_SAFE { json!(n as i64) } else { json!(n) }
}

/// JavaScript's `Number(value)` for what a query string holds; None for NaN.
pub fn js_number(input: Option<&Value>) -> Option<f64> {
    match input? {
        Value::Null => Some(0.0),
        Value::Bool(flag) => Some(f64::from(u8::from(*flag))),
        Value::Number(n) => n.as_f64(),
        Value::String(text) => {
            let text = js_trim(text);
            if text.is_empty() {
                return Some(0.0);
            }
            static DECIMAL: LazyLock<Regex> =
                LazyLock::new(|| Regex::new(r"^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$").unwrap());
            if DECIMAL.is_match(text) { text.parse().ok() } else { None }
        }
        _ => None,
    }
}

/// The issue of a check the value fails. `Int` also rewrites `3.0` to `3`.
fn failed(step: &Step, value: &mut Value) -> Option<Issue> {
    // zod counts Unicode code points, not UTF-16 units.
    let size = |value: &Value| match value {
        Value::String(text) => Some(("string", "characters", text.chars().count())),
        Value::Array(list) => Some(("array", "items", list.len())),
        _ => None,
    };
    match step {
        Step::MinLength(least, message) => {
            let (origin, unit, len) = size(value)?;
            (len < *least).then(|| {
                let text = message.map(String::from);
                Issue::new(
                    json!({ "origin": origin, "code": "too_small", "minimum": least, "inclusive": true }),
                    text.unwrap_or_else(|| format!("Too small: expected {origin} to have >={least} {unit}")),
                    true,
                )
            })
        }
        Step::MaxLength(most, message) => {
            let (origin, unit, len) = size(value)?;
            (len > *most).then(|| {
                let text = message.map(String::from);
                Issue::new(
                    json!({ "origin": origin, "code": "too_big", "maximum": most, "inclusive": true }),
                    text.unwrap_or_else(|| format!("Too big: expected {origin} to have <={most} {unit}")),
                    true,
                )
            })
        }
        Step::Pattern { regex, format, source, message } => {
            let text = value.as_str()?;
            // The pattern allows a shape the calendar may not: is_date settles it.
            let ok = regex.is_match(text) && (*format != "date" || is_date(text));
            (!ok).then(|| {
                let rest = json!({
                    "origin": "string", "code": "invalid_format", "format": format, "pattern": format!("/{source}/"),
                });
                Issue::new(rest, message.clone(), true)
            })
        }
        Step::Int => {
            let n = value.as_f64()?;
            if n.fract() != 0.0 {
                let rest = json!({ "expected": "int", "format": "safeint", "code": "invalid_type" });
                return Some(Issue::new(rest, "Invalid input: expected int, received number", false));
            }
            if n.abs() > MAX_SAFE {
                let big = n > 0.0;
                let bound = if big { MAX_SAFE as i64 } else { -(MAX_SAFE as i64) };
                let (code, key, sign) = if big { ("too_big", "maximum", "<=") } else { ("too_small", "minimum", ">=") };
                let mut rest = json!({
                    "code": code, "note": "Integers must be within the safe integer range.", "origin": "int",
                    "inclusive": true,
                });
                rest[key] = json!(bound);
                let size = if big { "big" } else { "small" };
                return Some(Issue::new(rest, format!("Too {size}: expected int to be {sign}{bound}"), true));
            }
            *value = number_value(n);
            None
        }
        Step::Min(least) => {
            let bound = number_value(*least);
            (value.as_f64()? < *least).then(|| {
                Issue::new(
                    json!({ "origin": "number", "code": "too_small", "minimum": bound, "inclusive": true }),
                    format!("Too small: expected number to be >={bound}"),
                    true,
                )
            })
        }
        Step::Max(most) => {
            let bound = number_value(*most);
            (value.as_f64()? > *most).then(|| {
                Issue::new(
                    json!({ "origin": "number", "code": "too_big", "maximum": bound, "inclusive": true }),
                    format!("Too big: expected number to be <={bound}"),
                    true,
                )
            })
        }
        Step::Refine(test, message) => (!test(value)).then(|| Issue::custom(vec![], *message)),
        Step::Map(_) | Step::Rule(_) | Step::Pipe => None,
    }
}

/// For a patch field that may be absent (None), null (Some(None)) or set: use with `#[serde(default)]`.
pub fn nullable<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// A number as serde_json holds it, for building JSON by hand.
pub fn json_number(n: f64) -> Option<Number> {
    Number::from_f64(n)
}

// The pieces every module's schemas share (src/shared/src/schemas.ts).

pub fn money_string() -> Schema {
    string().regex(r"^-?\d+(\.\d{1,2})?$", "Use a number with up to 2 decimals.")
}

pub fn positive_money_string() -> Schema {
    string()
        .regex(r"^\d+(\.\d{1,2})?$", "Use a positive number with up to 2 decimals.")
        .refine(has_nonzero_digit, "Must be more than zero.")
}

/// Whether a decimal string has a digit other than 0.
pub fn has_nonzero_digit(value: &Value) -> bool {
    value.as_str().is_some_and(|text| text.bytes().any(|b| (b'1'..=b'9').contains(&b)))
}

pub fn month() -> Schema {
    string().regex(r"^(19|2\d)\d{2}-(0[1-9]|1[0-2])$", "Use YYYY-MM.")
}

pub fn currency_code() -> Schema {
    one_of(&crate::shared::money::CURRENCIES)
}

pub fn display_currency() -> Schema {
    one_of(&crate::shared::money::DISPLAY_CURRENCIES)
}

/// For creates: both fields set, or both missing (null or absent).
pub fn both_or_neither(a: &'static str, b: &'static str, message: &'static str) -> impl Fn(&Value, &mut Refinement) {
    move |value, found| {
        let missing = |key: &str| value.get(key).is_none_or(Value::is_null);
        if missing(a) != missing(b) {
            found.issue(if missing(a) { a } else { b }, message);
        }
    }
}

/// For patches: both set, both null (clear) or both absent (unchanged).
pub fn given_together(a: &'static str, b: &'static str, message: &'static str) -> impl Fn(&Value, &mut Refinement) {
    #[derive(PartialEq)]
    enum State {
        Absent,
        Null,
        Set,
    }
    let state = |value: Option<&Value>| match value {
        None => State::Absent,
        Some(Value::Null) => State::Null,
        Some(_) => State::Set,
    };
    move |value, found| {
        if state(value.get(a)) != state(value.get(b)) {
            found.issue(if state(value.get(a)) == State::Set { b } else { a }, message);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issues(schema: &Schema, input: Value) -> Value {
        json!(schema.check(Some(&input)).unwrap_err())
    }

    #[test]
    fn types_and_unknown_keys_read_like_zod() {
        let strict = object([("a", string())]).strict();
        assert_eq!(
            issues(&strict, json!({ "b": 1, "c": 2 })),
            json!([
                { "expected": "string", "code": "invalid_type", "path": ["a"], "message": "Invalid input: expected string, received undefined" },
                { "code": "unrecognized_keys", "keys": ["b", "c"], "path": [], "message": "Unrecognized keys: \"b\", \"c\"" },
            ])
        );
        assert_eq!(
            json!(object([("a", string())]).check(None).unwrap_err()),
            json!([{ "expected": "object", "code": "invalid_type", "path": [], "message": "Invalid input: expected object, received undefined" }])
        );
    }

    #[test]
    fn rules_run_over_soft_issues_only() {
        let create = object([
            ("name", string().trim().min(1).max(40)),
            ("limitAmount", positive_money_string().nullable().optional()),
            ("limitCurrency", display_currency().nullable().optional()),
        ])
        .rule(both_or_neither("limitAmount", "limitCurrency", "Both."));
        assert_eq!(
            issues(&create, json!({ "name": " ", "limitAmount": "5" })),
            json!([
                { "origin": "string", "code": "too_small", "minimum": 1, "inclusive": true, "path": ["name"], "message": "Too small: expected string to have >=1 characters" },
                { "code": "custom", "path": ["limitCurrency"], "message": "Both." },
            ])
        );
        assert_eq!(create.check(Some(&json!({ "limitAmount": "5" }))).unwrap_err().len(), 1);
    }

    #[test]
    fn numbers_coerce_and_normalize() {
        let days = object([("days", coerced_number().int().min(1).max(730).default(365))]);
        assert_eq!(days.check(Some(&json!({}))).unwrap(), json!({ "days": 365 }));
        assert_eq!(days.check(Some(&json!({ "days": "3.0" }))).unwrap(), json!({ "days": 3 }));
        assert_eq!(
            issues(&days, json!({ "days": "abc" })),
            json!([{ "expected": "number", "code": "invalid_type", "received": "NaN", "path": ["days"], "message": "Invalid input: expected number, received NaN" }])
        );
        assert_eq!(issues(&days, json!({ "days": "" }))[0]["code"], "too_small");
        assert_eq!(number().int().check(Some(&json!(5.0))).unwrap(), json!(5));
        assert_eq!(issues(&number().int().min(1), json!(0.5)).as_array().unwrap().len(), 1);
    }

    #[test]
    fn json_schemas_read_like_zods() {
        let draft = object([
            ("amount", either([string(), number()]).nullable().optional()),
            ("currency", string().nullable().optional()),
            ("extraCategoryIds", array(string()).nullable().optional()),
        ]);
        assert_eq!(
            draft.json_schema().to_string(),
            r#"{"type":"object","properties":{"amount":{"type":["string","number","null"]},"currency":{"type":["string","null"]},"extraCategoryIds":{"anyOf":[{"type":"array","items":{"type":"string"}},{"type":"null"}]}},"additionalProperties":false}"#
        );
        assert_eq!(
            issues(&draft, json!({ "amount": true })),
            json!([{
                "code": "invalid_union",
                "errors": [
                    [{ "expected": "string", "code": "invalid_type", "path": [], "message": "Invalid input: expected string, received boolean" }],
                    [{ "expected": "number", "code": "invalid_type", "path": [], "message": "Invalid input: expected number, received boolean" }],
                ],
                "path": ["amount"],
                "message": "Invalid input",
            }])
        );
        let other = object([
            ("n", number().int().min(1)),
            ("e", one_of(&["a", "b"])),
            ("l", literal(vec![json!(3)])),
            ("s", string().min(1).max(5).nullable()),
        ]);
        assert_eq!(
            other.json_schema(),
            json!({
                "type": "object",
                "properties": {
                    "n": { "type": "integer", "minimum": 1, "maximum": 9_007_199_254_740_991_i64 },
                    "e": { "type": "string", "enum": ["a", "b"] },
                    "l": { "type": "number", "const": 3 },
                    "s": { "anyOf": [{ "type": "string", "minLength": 1, "maxLength": 5 }, { "type": "null" }] },
                },
                "required": ["n", "e", "l", "s"],
                "additionalProperties": false,
            })
        );
    }

    #[test]
    fn formats() {
        assert!(iso_date().accepts(&json!("2028-02-29")));
        assert_eq!(issues(&iso_date(), json!("2026-02-30"))[0]["message"], "Invalid ISO date");
        assert!(uuid().accepts(&json!("3f2504e0-4f89-41d3-9a0c-0305e82c3301")));
        assert_eq!(issues(&uuid(), json!("x"))[0]["message"], "Invalid UUID");
        assert!(iso_datetime().accepts(&json!("2026-12-08T12:00:00+04:00")));
        assert!(!iso_datetime().accepts(&json!("2026-12-08T12:00:00")));
        assert_eq!(issues(&positive_money_string(), json!("x")).as_array().unwrap().len(), 2);
        assert_eq!(
            issues(&one_of(&["a", "b"]), json!("c"))[0]["message"],
            "Invalid option: expected one of \"a\"|\"b\""
        );
    }
}
