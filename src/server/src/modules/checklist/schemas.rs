//! What the checklist's requests may hold.

use std::sync::LazyLock;

use serde::Deserialize;
use uuid::Uuid;

use super::sub_items::{SubItemNode, sub_item_path, sub_items_input};
use crate::schema::{Schema, array, boolean, either, iso_date, literal, object, one_of, string, uuid};
use crate::shared::periods::{PeriodKind, is_period_key};
use crate::shared::schedules::{ListSchedule, day_schedule};

fn day_item_text() -> Schema {
    string().trim().min(1).max(200)
}

pub static ISO_DATE: LazyLock<Schema> = LazyLock::new(iso_date);

#[derive(Deserialize)]
pub struct DayItemCreate {
    pub id: Option<Uuid>,
    pub text: String,
}

pub static DAY_ITEM_CREATE: LazyLock<Schema> =
    LazyLock::new(|| object([("id", uuid().optional()), ("text", day_item_text())]));

/// With `sub` (a sub-item's path, or its index in the to-do's list), `done` ticks that sub-item and everything under
/// it; without it, `done` ticks the to-do and all its sub-items. `sub_items` replaces the day's sub-items: one kept
/// with the same text among its siblings keeps its tick, a new one starts unticked.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayItemPatch {
    pub text: Option<String>,
    pub sub_items: Option<Vec<SubItemNode>>,
    pub done: Option<bool>,
    pub on: Option<String>,
    pub sub: Option<Vec<usize>>,
}

pub static DAY_ITEM_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("text", day_item_text()),
        ("subItems", sub_items_input()),
        ("done", boolean()),
        ("on", iso_date()),
        ("sub", sub_item_path()),
    ])
    .partial()
    .rule(|patch, found| {
        if patch.get("sub").is_some() && patch.get("done").is_none() {
            found.issue("done", "Say whether the sub-item is done.");
        }
    })
});

#[derive(Deserialize)]
pub struct ReorderBody {
    pub ids: Vec<Uuid>,
}

pub static REORDER_BODY: LazyLock<Schema> = LazyLock::new(|| object([("ids", array(uuid()))]));

fn template_name() -> Schema {
    string().trim().min(1).max(60)
}

/// A new template's item is its text alone, or its text with sub-items: both read as a `SubItemNode`.
#[derive(Deserialize)]
pub struct TemplateCreate {
    pub id: Option<Uuid>,
    pub name: String,
    pub schedule: ListSchedule,
    pub items: Vec<SubItemNode>,
}

pub static TEMPLATE_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    let item = either([day_item_text(), object([("text", day_item_text()), ("subItems", sub_items_input())]).strict()]);
    object([("id", uuid().optional()), ("name", template_name()), ("schedule", day_schedule()), ("items", array(item))])
        .strict()
});

#[derive(Deserialize)]
pub struct TemplatePatch {
    pub name: Option<String>,
    pub schedule: Option<ListSchedule>,
    pub on: Option<bool>,
    pub archived: Option<bool>,
}

pub static TEMPLATE_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([("name", template_name()), ("schedule", day_schedule()), ("on", boolean()), ("archived", boolean())])
        .strict()
        .partial()
});

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateItemCreate {
    pub id: Option<Uuid>,
    pub text: String,
    #[serde(default)]
    pub sub_items: Vec<SubItemNode>,
}

pub static TEMPLATE_ITEM_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([("id", uuid().optional()), ("text", day_item_text()), ("subItems", sub_items_input().optional())]).strict()
});

/// An item is edited or deleted, never archived (only a whole template is).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateItemPatch {
    pub text: Option<String>,
    pub sub_items: Option<Vec<SubItemNode>>,
}

pub static TEMPLATE_ITEM_PATCH: LazyLock<Schema> =
    LazyLock::new(|| object([("text", day_item_text()), ("subItems", sub_items_input())]).strict().partial());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FillBody {
    pub template_id: Uuid,
}

pub static FILL_BODY: LazyLock<Schema> = LazyLock::new(|| object([("templateId", uuid())]).strict());

#[derive(Deserialize)]
pub struct TemplatesQuery {
    pub all: Option<String>,
}

pub static TEMPLATES_QUERY: LazyLock<Schema> =
    LazyLock::new(|| object([("all", literal(vec!["1".into()]).optional())]));

/// `GET /api/checklist/stats?kind=&period=`: a missing period is the current one.
#[derive(Deserialize)]
pub struct StatsQuery {
    pub kind: PeriodKind,
    pub period: Option<String>,
}

pub static STATS_QUERY: LazyLock<Schema> = LazyLock::new(|| {
    object([("kind", one_of(&["week", "month", "year"]).default("week")), ("period", string().optional())]).rule(
        |query, found| {
            let kind = query["kind"].as_str().and_then(PeriodKind::parse);
            let fits = |period: &str| kind.is_some_and(|kind| is_period_key(kind, period));
            if query.get("period").is_some_and(|period| !period.as_str().is_some_and(fits)) {
                found.issue("period", "Not a period of that kind.");
            }
        },
    )
});
