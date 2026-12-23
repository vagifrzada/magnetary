//! What the goals' requests may hold.

use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

use crate::schema::{
    Refinement, Schema, array, boolean, has_nonzero_digit, literal, nullable, object, one_of, string, uuid,
};
use crate::shared::periods::{PeriodKind, is_period_key};

/// A target or a so-far number: decimal string, up to 9 whole digits and 2 decimals. Not money, but kept as hundredths.
fn goal_number() -> Schema {
    string().regex(r"^\d{1,9}(\.\d{1,2})?$", "Use a number from 0 to 999,999,999.99, with up to 2 decimals.")
}

fn goal_target() -> Schema {
    goal_number().refine(has_nonzero_digit, "The target must be more than zero.")
}

fn goal_title() -> Schema {
    string().trim().min_msg(1, "Give the goal a title.").max(120)
}

fn goal_unit() -> Schema {
    string().trim().max(12)
}

fn goal_kind() -> Schema {
    one_of(&["week", "month", "year"])
}

/// Puts an issue on `period` unless it is a key of the goal's kind.
fn check_period(value: &Value, found: &mut Refinement) {
    let (kind, message) = match value["kind"].as_str() {
        Some("week") => (PeriodKind::Week, "Use a week like 2026-W50."),
        Some("month") => (PeriodKind::Month, "Use a month like 2026-12."),
        _ => (PeriodKind::Year, "Use a year like 2026."),
    };
    if !value["period"].as_str().is_some_and(|period| is_period_key(kind, period)) {
        found.issue("period", message);
    }
}

#[derive(Deserialize)]
pub struct GoalsQuery {
    pub kind: PeriodKind,
    pub period: String,
    pub all: Option<String>,
}

pub static GOALS_QUERY: LazyLock<Schema> = LazyLock::new(|| {
    object([("kind", goal_kind()), ("period", string()), ("all", literal(vec!["1".into()]).optional())])
        .rule(check_period)
});

#[derive(Deserialize)]
pub struct GoalCreate {
    pub id: Option<Uuid>,
    pub kind: PeriodKind,
    pub period: String,
    pub title: String,
    pub target: Option<String>,
    #[serde(default)]
    pub unit: String,
    pub current: Option<String>,
}

pub static GOAL_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("kind", goal_kind()),
        ("period", string()),
        ("title", goal_title()),
        ("target", goal_target().nullable().optional()),
        ("unit", goal_unit().optional()),
        ("current", goal_number().optional()),
    ])
    .rule(|goal, found| {
        check_period(goal, found);
        if goal.get("target").is_some_and(|target| !target.is_null()) {
            return;
        }
        if goal.get("unit").is_some_and(|unit| unit != "") {
            found.issue("unit", "Add a target first.");
        }
        if goal.get("current").is_some() {
            found.issue("current", "Add a target first.");
        }
    })
});

#[derive(Debug, Default, PartialEq, Deserialize)]
pub struct GoalPatch {
    pub title: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub target: Option<Option<String>>,
    pub unit: Option<String>,
    pub current: Option<String>,
    pub done: Option<bool>,
    pub archived: Option<bool>,
}

pub static GOAL_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("title", goal_title()),
        ("target", goal_target().nullable()),
        ("unit", goal_unit()),
        ("current", goal_number()),
        ("done", boolean()),
        ("archived", boolean()),
    ])
    .strict()
    .partial()
});

#[derive(Deserialize)]
pub struct GoalReorder {
    pub kind: PeriodKind,
    pub period: String,
    pub ids: Vec<Uuid>,
}

pub static GOAL_REORDER: LazyLock<Schema> =
    LazyLock::new(|| object([("kind", goal_kind()), ("period", string()), ("ids", array(uuid()))]).rule(check_period));

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// Each issue as `<field>: <message>`.
    fn issues(schema: &Schema, input: Value) -> Vec<String> {
        let found = schema.check(Some(&input)).err().unwrap_or_default();
        found.iter().map(|issue| format!("{}: {}", issue.path[0].as_str().unwrap(), issue.message)).collect()
    }

    #[test]
    fn the_period_is_a_key_of_the_kind() {
        let query = |kind: &str, period: &str| issues(&GOALS_QUERY, json!({ "kind": kind, "period": period }));
        assert!(query("week", "2026-W53").is_empty() && query("month", "2026-12").is_empty());
        assert_eq!(query("week", "2027-W53"), ["period: Use a week like 2026-W50."]);
        assert_eq!(query("month", "2026-13"), ["period: Use a month like 2026-12."]);
        assert_eq!(query("year", "2026-12"), ["period: Use a year like 2026."]);
        assert!(!GOALS_QUERY.accepts(&json!({ "kind": "day", "period": "2026-12-08" })));
    }

    #[test]
    fn a_unit_or_progress_needs_a_target() {
        let create = |more: Value| {
            let mut goal = json!({ "kind": "week", "period": "x", "title": "" });
            goal.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            issues(&GOAL_CREATE, goal)
        };
        let always = ["title: Give the goal a title.", "period: Use a week like 2026-W50."].map(String::from);
        let and = |more: &[&str]| [always.to_vec(), more.iter().map(|text| text.to_string()).collect()].concat();
        assert_eq!(
            create(json!({ "unit": "km", "current": "0" })),
            and(&["unit: Add a target first.", "current: Add a target first."])
        );
        assert_eq!(create(json!({ "unit": " ", "target": null })), and(&[]));
        assert_eq!(create(json!({ "unit": "km", "target": "0.01" })), and(&[]));
    }
}
