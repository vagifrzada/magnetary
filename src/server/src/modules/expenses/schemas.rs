//! What the routes take (the zod schemas in src/shared/src/modules/expenses).

use std::sync::LazyLock;

use serde::Deserialize;
use uuid::Uuid;

use crate::schema::{
    Schema, boolean, currency_code, display_currency, iso_date, month, nullable, object, one_of, positive_money_string,
    string, uuid,
};
use crate::shared::money::Currency;
use crate::shared::schedules::{ListSchedule, month_schedule};

fn bill_name() -> Schema {
    string().trim().min(1).max(60)
}

/// Null or left out: the amount changes from month to month and is typed when the bill is paid.
fn bill_amount() -> Schema {
    positive_money_string().nullable()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillCreate {
    pub id: Option<Uuid>,
    pub name: String,
    pub amount: Option<String>,
    pub currency: Currency,
    pub category_id: Uuid,
    pub account_id: Option<Uuid>,
    pub schedule: ListSchedule,
}

pub static BILL_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("name", bill_name()),
        ("amount", bill_amount().optional()),
        ("currency", currency_code()),
        ("categoryId", uuid()),
        ("accountId", uuid().nullable().optional()),
        ("schedule", month_schedule()),
    ])
    .strict()
});

/// A bill for one month only; its due date must fall in the month of the path.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OneOffBillCreate {
    pub id: Option<Uuid>,
    pub name: String,
    pub amount: Option<String>,
    pub currency: Currency,
    pub category_id: Uuid,
    pub account_id: Option<Uuid>,
    pub due_date: String,
}

pub static ONE_OFF_BILL_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("name", bill_name()),
        ("amount", bill_amount().optional()),
        ("currency", currency_code()),
        ("categoryId", uuid()),
        ("accountId", uuid().nullable().optional()),
        ("dueDate", iso_date()),
    ])
    .strict()
});

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillPatch {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub amount: Option<Option<String>>,
    pub currency: Option<Currency>,
    pub category_id: Option<Uuid>,
    #[serde(default, deserialize_with = "nullable")]
    pub account_id: Option<Option<Uuid>>,
    pub schedule: Option<ListSchedule>,
    pub on: Option<bool>,
    pub archived: Option<bool>,
}

pub static BILL_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("name", bill_name()),
        ("amount", bill_amount()),
        ("currency", currency_code()),
        ("categoryId", uuid()),
        ("accountId", uuid().nullable()),
        ("schedule", month_schedule()),
        ("on", boolean()),
        ("archived", boolean()),
    ])
    .strict()
    .partial()
});

/// `currency` adds each bill's `displayMinor`.
#[derive(Debug, Deserialize)]
pub struct BillsQuery {
    pub all: Option<String>,
    pub currency: Option<Currency>,
}

pub static BILLS_QUERY: LazyLock<Schema> =
    LazyLock::new(|| object([("all", one_of(&["1"]).optional()), ("currency", display_currency().optional())]));

/// `amount` is in the account's currency. Without it: the row's amount converted on the payment date; required when
/// the row has none.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillPay {
    pub account_id: Uuid,
    pub amount: Option<String>,
    pub date: Option<String>,
}

pub static BILL_PAY: LazyLock<Schema> = LazyLock::new(|| {
    object([("accountId", uuid()), ("amount", positive_money_string().optional()), ("date", iso_date().optional())])
        .strict()
});

#[derive(Debug, Deserialize)]
pub struct AnalyticsQuery {
    pub month: String,
    pub currency: Currency,
}

pub static ANALYTICS_QUERY: LazyLock<Schema> =
    LazyLock::new(|| object([("month", month()), ("currency", display_currency())]));
