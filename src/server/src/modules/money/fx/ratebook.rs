//! Converts money at stored exchange rates.

use std::collections::HashMap;

use serde_json::json;

use crate::errors::{ApiError, Res};
use crate::shared::money::{Currency, round_half_away_from_zero};

#[derive(Clone, Debug)]
pub struct RateRow {
    pub date: String,
    pub code: String,
    pub azn_per_unit: f64,
}

/// Every stored rate, by currency, oldest first.
#[derive(Debug)]
pub struct RateBook(HashMap<String, Vec<RateRow>>);

impl RateBook {
    pub fn new(rows: Vec<RateRow>) -> RateBook {
        let mut by_code: HashMap<String, Vec<RateRow>> = HashMap::new();
        for row in rows {
            by_code.entry(row.code.clone()).or_default().push(row);
        }
        for list in by_code.values_mut() {
            list.sort_by(|a, b| a.date.cmp(&b.date));
        }
        RateBook(by_code)
    }

    /// AZN per 1 unit: the latest rate on or before `on`, else the earliest one.
    fn azn_per_unit(&self, code: Currency, on: &str) -> Res<f64> {
        if code == Currency::Azn {
            return Ok(1.0);
        }
        let list = self.0.get(code.code()).map(Vec::as_slice).unwrap_or_default();
        let later = list.partition_point(|row| row.date.as_str() <= on);
        list.get(later.saturating_sub(1))
            .map(|row| row.azn_per_unit)
            .ok_or_else(|| ApiError::with(503, "rates_missing", json!({ "code": code })))
    }

    /// Converts integer minor units through AZN, rounding half away from zero; 503 `rates_missing` with no rate at all.
    pub fn convert(&self, minor: i64, from: Currency, to: Currency, on: &str) -> Res<i64> {
        if from == to {
            return Ok(minor);
        }
        let azn = minor as f64 * self.azn_per_unit(from, on)?;
        Ok(round_half_away_from_zero(azn / self.azn_per_unit(to, on)?))
    }
}

#[cfg(test)]
mod tests {
    use super::Currency::*;
    use super::*;

    fn book(rows: &[(&str, &str, f64)]) -> RateBook {
        RateBook::new(
            rows.iter()
                .map(|(date, code, rate)| RateRow {
                    date: date.to_string(),
                    code: code.to_string(),
                    azn_per_unit: *rate,
                })
                .collect(),
        )
    }

    #[test]
    fn converts_through_azn_at_the_latest_rate_by_the_date() {
        let rates = book(&[
            ("2026-12-06", "USD", 1.8),
            ("2026-12-04", "USD", 1.7),
            ("2026-12-02", "USD", 1.6),
            ("2026-12-04", "EUR", 1.8383),
        ]);
        for (minor, from, to, on, expected) in [
            (1000, Usd, Azn, "2026-12-03", 1600),
            (1000, Usd, Azn, "2026-12-04", 1700),
            (1000, Usd, Azn, "2026-12-05", 1700),
            (1000, Usd, Azn, "2026-12-31", 1800),
            // Before the first rate, the earliest one counts.
            (1000, Usd, Azn, "2026-01-01", 1600),
            (17000, Azn, Usd, "2026-12-04", 10000),
            (10000, Eur, Usd, "2026-12-04", 10814),
            (-777, Gel, Gel, "2026-12-04", -777),
        ] {
            assert_eq!(rates.convert(minor, from, to, on).unwrap(), expected, "{minor} {from} to {to} on {on}");
        }
    }

    #[test]
    fn rounds_half_away_from_zero() {
        let rates = book(&[("2026-12-04", "USD", 1.5)]);
        for (minor, expected) in [(5, 8), (-5, -8), (-3, -5), (0, 0)] {
            assert_eq!(rates.convert(minor, Usd, Azn, "2026-12-04").unwrap(), expected);
        }
    }

    #[test]
    fn a_currency_without_rates_is_rates_missing() {
        let rates = book(&[("2026-12-04", "USD", 1.7)]);
        for (from, to) in [(Gel, Azn), (Azn, Gel), (Usd, Gel)] {
            assert_eq!(rates.convert(100, from, to, "2026-12-04").unwrap_err().code(), Some("rates_missing"));
        }
    }
}
