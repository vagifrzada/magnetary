//! This month's spending against last month's, day by day.

use crate::shared::dates::{last_day_of_month, month_of, months_back};
use crate::shared::money::round_half_away_from_zero;

pub struct Pace {
    pub spent_minor: i64,
    /// The month's spending so far, spread over all of its days, rounded.
    pub projected_minor: i64,
    /// The running total through day i + 1, one entry for each day up to today.
    pub this_month: Vec<i64>,
    /// The same for every day of the month before.
    pub last_month: Vec<i64>,
}

/// The day of the month of a YYYY-MM-DD date.
pub fn day_of(date: &str) -> usize {
    date[8..].parse().expect("dates are checked where they enter")
}

/// Running totals per day of `month`: entry i is what was spent through day i + 1. Days after `days` are left out.
fn running_totals<'a>(points: impl Iterator<Item = (&'a str, i64)>, month: &str, days: usize) -> Vec<i64> {
    let mut totals = vec![0; days];
    for (date, minor) in points {
        if month_of(date) == month && day_of(date) <= days {
            totals[day_of(date) - 1] += minor;
        }
    }
    for day in 1..days {
        totals[day] += totals[day - 1];
    }
    totals
}

/// The month of `today` against the month before: running totals per day (this month up to today, last month in full)
/// and the month's total if spending keeps this pace. `points` are the date and amount of expenses, already in the
/// display currency.
pub fn spending_pace<'a>(points: impl Iterator<Item = (&'a str, i64)> + Clone, today: &str) -> Pace {
    let month = month_of(today);
    let day = day_of(today);
    let previous = &months_back(month, 2)[0];
    let this_month = running_totals(points.clone(), month, day);
    let spent_minor = this_month[day - 1];
    Pace {
        spent_minor,
        projected_minor: round_half_away_from_zero(
            spent_minor as f64 * f64::from(last_day_of_month(month)) / day as f64,
        ),
        this_month,
        last_month: running_totals(points, previous, last_day_of_month(previous) as usize),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pace(points: &[(&str, i64)], today: &str) -> Pace {
        spending_pace(points.iter().copied(), today)
    }

    #[test]
    fn totals_run_day_by_day() {
        let points = [
            ("2026-10-31", 111), // before both months
            ("2026-11-02", 1000),
            ("2026-11-02", 500),
            ("2026-11-30", 250),
            ("2026-12-01", 4000),
            ("2026-12-03", 500),
            ("2026-12-05", 222), // after today
            ("2027-01-01", 333),
        ];
        let pace = pace(&points, "2026-12-04");
        assert_eq!(pace.this_month, [4000, 4000, 4500, 4500]);
        assert_eq!(pace.last_month, [vec![0], vec![1500; 28], vec![1750]].concat());
        assert_eq!(pace.spent_minor, 4500);
    }

    #[test]
    fn the_projection_rounds_half_away_from_zero() {
        let points = [("2026-12-05", 128400)];
        assert_eq!(pace(&points, "2026-12-11").projected_minor, 361855);
        assert_eq!(pace(&[("2026-12-01", 1)], "2026-12-02").projected_minor, 16);
        assert_eq!(pace(&points, "2026-12-31").projected_minor, 128400);
        assert_eq!(pace(&[], "2028-03-01").last_month, [0; 29]);
    }
}
