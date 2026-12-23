//! Dates are 'YYYY-MM-DD' strings and months 'YYYY-MM'. Arithmetic works on calendar dates, so no zone or DST shift
//! can move one.

use chrono::{Datelike, Days, Months, NaiveDate};

/// The years the app takes, 1900 to 2999, so arithmetic on any date or period that got in stays within four digits.
pub fn in_years(text: &str) -> bool {
    text.get(..4).and_then(|year| year.parse::<u32>().ok()).is_some_and(|year| (1900..=2999).contains(&year))
}

/// A real calendar date written YYYY-MM-DD, in a year the app takes.
pub fn is_date(text: &str) -> bool {
    parse(text).is_some() && in_years(text)
}

pub fn parse(text: &str) -> Option<NaiveDate> {
    let shaped = text.len() == 10
        && text.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() });
    if !shaped {
        return None;
    }
    NaiveDate::from_ymd_opt(text[..4].parse().ok()?, text[5..7].parse().ok()?, text[8..].parse().ok()?)
}

/// Panics on anything but a date: every date is checked where it enters.
pub fn date(text: &str) -> NaiveDate {
    parse(text).unwrap_or_else(|| panic!("Not a date: {text}"))
}

pub fn show(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

pub fn month_of(date: &str) -> &str {
    &date[..7]
}

pub fn add_days(day: &str, n: i64) -> String {
    let from = date(day);
    let moved = if n >= 0 {
        from.checked_add_days(Days::new(n as u64))
    } else {
        from.checked_sub_days(Days::new(n.unsigned_abs()))
    };
    show(moved.expect("a date in range"))
}

/// Whole days from `from` to `to`.
pub fn days_between(from: &str, to: &str) -> i64 {
    (date(to) - date(from)).num_days()
}

fn first_of(month: &str) -> NaiveDate {
    date(&format!("{month}-01"))
}

pub fn last_day_of_month(month: &str) -> u32 {
    first_of(month).num_days_in_month().into()
}

/// The `count` months ending with `month`, oldest first.
pub fn months_back(month: &str, count: u32) -> Vec<String> {
    let last = first_of(month);
    (0..count).rev().map(|back| (last - Months::new(back)).format("%Y-%m").to_string()).collect()
}

/// 1 for Monday … 7 for Sunday (ISO 8601).
pub fn iso_weekday(day: &str) -> u32 {
    date(day).weekday().number_from_monday()
}

/// The same day of the previous month, or its last day when that month is shorter: 2026-03-31 → 2026-02-28.
pub fn same_day_last_month(day: &str) -> String {
    show(date(day) - Months::new(1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calendar_arithmetic() {
        assert_eq!(add_days("2026-12-31", 1), "2027-01-01");
        assert_eq!(add_days("2026-03-01", -1), "2026-02-28");
        assert_eq!(last_day_of_month("2028-02"), 29);
        assert_eq!(months_back("2026-02", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
        assert_eq!((iso_weekday("2026-12-07"), iso_weekday("2026-12-13")), (1, 7));
        assert_eq!(same_day_last_month("2026-03-31"), "2026-02-28");
        assert_eq!(same_day_last_month("2026-01-15"), "2025-12-15");
        assert_eq!(days_between("2026-12-30", "2027-01-02"), 3);
        assert!(!is_date("2026-12-32") && !is_date("2026-1-02") && !is_date("26-01-02xx"));
        assert!(is_date("1900-01-01") && !is_date("1899-12-31") && is_date("2999-12-31") && !is_date("3000-01-01"));
    }
}
