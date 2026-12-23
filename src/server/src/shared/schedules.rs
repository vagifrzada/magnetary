//! When a list (a checklist template, a bill) fills a period, and when a new or switched-on one starts. Day schedules
//! fill days; monthly and yearly ones fill months.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::dates::{add_days, iso_weekday, last_day_of_month};
use super::periods::{PeriodKind, assert_key, next_period, period_key, period_start};
use crate::schema::{Schema, array, literal, number, object, one_of, tagged};

/// Stored as jsonb: `{ "kind": "days", "days": [1, 3] }`. `None` never fills a day on its own.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ListSchedule {
    None,
    Daily,
    Weekdays,
    Weekends,
    /// ISO weekdays: 1 Monday … 7 Sunday.
    Days {
        days: Vec<u32>,
    },
    Monthly {
        day: u32,
    },
    Yearly {
        month: u32,
        day: u32,
    },
}

fn day_of_month() -> Schema {
    number().int().min(1).max(31)
}

/// Each day once, Monday first.
fn rising(days: &Value) -> bool {
    let days: Vec<f64> = days.as_array().into_iter().flatten().filter_map(Value::as_f64).collect();
    days.windows(2).all(|pair| pair[1] > pair[0])
}

/// The schedules of a checklist template.
pub fn day_schedule() -> Schema {
    let plain = |kind: &'static str| (kind, object([("kind", one_of(&[kind]))]).strict());
    let chosen = array(literal((1..=7).map(|day| json!(day)).collect()))
        .min_msg(1, "Pick at least one day.")
        .refine(rising, "List each day once, Monday first.");
    tagged(
        "kind",
        [
            plain("none"),
            plain("daily"),
            plain("weekdays"),
            plain("weekends"),
            ("days", object([("kind", one_of(&["days"])), ("days", chosen)]).strict()),
        ],
    )
}

/// The schedules of a bill.
pub fn month_schedule() -> Schema {
    tagged(
        "kind",
        [
            ("monthly", object([("kind", one_of(&["monthly"])), ("day", day_of_month())]).strict()),
            (
                "yearly",
                object([
                    ("kind", one_of(&["yearly"])),
                    ("month", number().int().min(1).max(12)),
                    ("day", day_of_month()),
                ])
                .strict(),
            ),
        ],
    )
}

fn day_in_month(month: &str, day: u32) -> String {
    format!("{month}-{:02}", day.min(last_day_of_month(month)))
}

impl ListSchedule {
    /// Day schedules fill days, monthly and yearly ones fill months.
    pub fn fills(&self) -> PeriodKind {
        match self {
            ListSchedule::Monthly { .. } | ListSchedule::Yearly { .. } => PeriodKind::Month,
            _ => PeriodKind::Day,
        }
    }

    /// The date inside period `key` (of the schedule's kind) that the schedule falls on, or None. A day past the
    /// month's end means its last day.
    pub fn occurrence_in(&self, key: &str) -> Option<String> {
        assert_key(self.fills(), key);
        let on = |due: bool| due.then(|| key.to_string());
        match self {
            ListSchedule::None => None,
            ListSchedule::Daily => on(true),
            ListSchedule::Weekdays => on(iso_weekday(key) <= 5),
            ListSchedule::Weekends => on(iso_weekday(key) >= 6),
            ListSchedule::Days { days } => on(days.contains(&iso_weekday(key))),
            ListSchedule::Monthly { day } => Some(day_in_month(key, *day)),
            ListSchedule::Yearly { month, day } => (key[5..].parse() == Ok(*month)).then(|| day_in_month(key, *day)),
        }
    }
}

/// `active_from` for something created today: the start of the current period.
pub fn active_from_on_create(kind: PeriodKind, today: &str) -> String {
    period_start(kind, &period_key(kind, today))
}

/// `active_from` for something switched on today: the start of the first period that begins tomorrow or later.
pub fn active_from_on_switch_on(kind: PeriodKind, today: &str) -> String {
    let tomorrow = add_days(today, 1);
    let key = period_key(kind, &tomorrow);
    let start = period_start(kind, &key);
    if start >= tomorrow { start } else { period_start(kind, &next_period(kind, &key)) }
}

/// Switched on (`active_from` set) and started by the period's first day.
pub fn is_active_in(active_from: Option<&str>, kind: PeriodKind, key: &str) -> bool {
    active_from.is_some_and(|from| from <= period_start(kind, key).as_str())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PeriodState {
    Past,
    Current,
    Future,
}

pub fn period_state(kind: PeriodKind, key: &str, today: &str) -> PeriodState {
    assert_key(kind, key);
    let current = period_key(kind, today);
    match key.cmp(current.as_str()) {
        std::cmp::Ordering::Less => PeriodState::Past,
        std::cmp::Ordering::Equal => PeriodState::Current,
        std::cmp::Ordering::Greater => PeriodState::Future,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn occurrences() {
        let days = ListSchedule::Days { days: vec![2, 7] };
        assert_eq!(days.occurrence_in("2026-12-08").as_deref(), Some("2026-12-08"));
        assert_eq!(days.occurrence_in("2026-12-09"), None);
        assert!(ListSchedule::Weekends.occurrence_in("2026-12-12").is_some());
        assert_eq!(ListSchedule::None.occurrence_in("2026-12-12"), None);
        assert_eq!(ListSchedule::Monthly { day: 31 }.occurrence_in("2026-02").as_deref(), Some("2026-02-28"));
        let yearly = ListSchedule::Yearly { month: 2, day: 30 };
        assert_eq!(yearly.occurrence_in("2028-02").as_deref(), Some("2028-02-29"));
        assert_eq!(yearly.occurrence_in("2028-03"), None);
    }

    #[test]
    fn starts() {
        assert_eq!(active_from_on_create(PeriodKind::Month, "2026-12-08"), "2026-12-01");
        assert_eq!(active_from_on_switch_on(PeriodKind::Day, "2026-12-08"), "2026-12-09");
        assert_eq!(active_from_on_switch_on(PeriodKind::Month, "2026-12-08"), "2027-01-01");
        assert_eq!(active_from_on_switch_on(PeriodKind::Month, "2026-12-31"), "2027-01-01");
        assert!(is_active_in(Some("2026-12-01"), PeriodKind::Month, "2026-12"));
        assert!(
            !is_active_in(Some("2026-12-02"), PeriodKind::Month, "2026-12")
                && !is_active_in(None, PeriodKind::Day, "2026-12-08")
        );
        assert_eq!(period_state(PeriodKind::Week, "2026-W49", "2026-12-08"), PeriodState::Past);
    }

    #[test]
    fn schemas_store_the_same_json() {
        for text in [r#"{"kind":"none"}"#, r#"{"kind":"days","days":[1,3]}"#] {
            let value: Value = serde_json::from_str(text).unwrap();
            let schedule: ListSchedule = day_schedule().parse(Some(&value)).unwrap();
            assert_eq!(serde_json::to_value(schedule).unwrap(), value);
        }
        for bad in [
            json!({"kind":"days","days":[]}),
            json!({"kind":"days","days":[2,1]}),
            json!({"kind":"daily","x":1}),
            json!(null),
        ] {
            assert!(!day_schedule().accepts(&bad), "{bad}");
        }
        assert!(month_schedule().accepts(&json!({"kind":"yearly","month":12,"day":31})));
        assert!(!month_schedule().accepts(&json!({"kind":"monthly","day":0})));
    }
}
