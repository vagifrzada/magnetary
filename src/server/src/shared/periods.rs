//! Day, ISO week, month and year periods, named by a key: '2026-12-11', '2026-W50', '2026-12', '2026'. Weeks follow
//! ISO 8601: they start on Monday and belong to the year of their Thursday.

use chrono::{Datelike, NaiveDate, Weekday};
use serde::{Deserialize, Serialize};

use super::dates::{add_days, date, in_years, last_day_of_month, parse, show};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PeriodKind {
    Day,
    Week,
    Month,
    Year,
}

impl PeriodKind {
    pub fn name(self) -> &'static str {
        match self {
            PeriodKind::Day => "day",
            PeriodKind::Week => "week",
            PeriodKind::Month => "month",
            PeriodKind::Year => "year",
        }
    }

    pub fn parse(name: &str) -> Option<PeriodKind> {
        [PeriodKind::Day, PeriodKind::Week, PeriodKind::Month, PeriodKind::Year]
            .into_iter()
            .find(|kind| kind.name() == name)
    }
}

fn digits(text: &str, len: usize) -> Option<u32> {
    (text.len() == len && text.bytes().all(|b| b.is_ascii_digit())).then(|| text.parse().ok()).flatten()
}

/// The Monday of a week key, None when the year has no such week.
fn monday(key: &str) -> Option<NaiveDate> {
    let (year, week) = key.split_once("-W")?;
    NaiveDate::from_isoywd_opt(digits(year, 4)? as i32, digits(week, 2)?, Weekday::Mon)
}

/// A key of a real period in a year the app takes.
pub fn is_period_key(kind: PeriodKind, key: &str) -> bool {
    well_formed(kind, key) && in_years(key)
}

/// A real period in any year: a step back or forward may leave the years the app takes.
fn well_formed(kind: PeriodKind, key: &str) -> bool {
    match kind {
        PeriodKind::Day => parse(key).is_some(),
        PeriodKind::Week => monday(key).is_some(),
        PeriodKind::Month => parse(&format!("{key}-01")).is_some(),
        PeriodKind::Year => digits(key, 4).is_some(),
    }
}

/// The period of `kind` that `day` falls in.
pub fn period_key(kind: PeriodKind, day: &str) -> String {
    let parsed = date(day);
    match kind {
        PeriodKind::Day => day.to_string(),
        PeriodKind::Week => format!("{:04}-W{:02}", parsed.iso_week().year(), parsed.iso_week().week()),
        PeriodKind::Month => day[..7].to_string(),
        PeriodKind::Year => day[..4].to_string(),
    }
}

/// Every key is checked where it enters, so another one here is a bug.
pub fn assert_key(kind: PeriodKind, key: &str) {
    assert!(well_formed(kind, key), "Not a {} key: {key}", kind.name());
}

/// The first day of the period, inclusive.
pub fn period_start(kind: PeriodKind, key: &str) -> String {
    assert_key(kind, key);
    match kind {
        PeriodKind::Day => key.to_string(),
        PeriodKind::Week => show(monday(key).expect("a checked week")),
        PeriodKind::Month => format!("{key}-01"),
        PeriodKind::Year => format!("{key}-01-01"),
    }
}

/// The last day of the period, inclusive.
pub fn period_end(kind: PeriodKind, key: &str) -> String {
    assert_key(kind, key);
    match kind {
        PeriodKind::Day => key.to_string(),
        PeriodKind::Week => add_days(&period_start(kind, key), 6),
        PeriodKind::Month => format!("{key}-{:02}", last_day_of_month(key)),
        PeriodKind::Year => format!("{key}-12-31"),
    }
}

pub fn next_period(kind: PeriodKind, key: &str) -> String {
    period_key(kind, &add_days(&period_end(kind, key), 1))
}

pub fn previous_period(kind: PeriodKind, key: &str) -> String {
    period_key(kind, &add_days(&period_start(kind, key), -1))
}

#[cfg(test)]
mod tests {
    use super::PeriodKind::*;
    use super::*;

    #[test]
    fn iso_weeks_belong_to_their_thursdays_year() {
        for (day, week) in [("2026-12-11", "2026-W50"), ("2027-01-01", "2026-W53"), ("2024-12-30", "2025-W01")] {
            assert_eq!(period_key(Week, day), week);
        }
        assert_eq!(
            (period_start(Week, "2026-W53"), period_end(Week, "2026-W53")),
            ("2026-12-28".into(), "2027-01-03".into())
        );
        assert_eq!(next_period(Week, "2026-W53"), "2027-W01");
        assert_eq!(previous_period(Week, "2027-W01"), "2026-W53");
        assert!(
            is_period_key(Week, "2026-W53") && !is_period_key(Week, "2027-W53") && !is_period_key(Week, "2026-W00")
        );
    }

    #[test]
    fn months_and_years() {
        assert_eq!(period_end(Month, "2028-02"), "2028-02-29");
        assert_eq!(
            (next_period(Month, "2026-12"), previous_period(Month, "2026-01")),
            ("2027-01".into(), "2025-12".into())
        );
        assert_eq!((next_period(Year, "2026"), period_end(Year, "2026")), ("2027".into(), "2026-12-31".into()));
        assert!(!is_period_key(Month, "2026-13") && !is_period_key(Day, "2026-12-32") && !is_period_key(Year, "26"));
        assert!(!is_period_key(Month, "0001-01") && !is_period_key(Week, "9999-W01") && !is_period_key(Year, "1899"));
        assert_eq!((previous_period(Year, "1900"), next_period(Month, "2999-12")), ("1899".into(), "3000-01".into()));
    }
}
