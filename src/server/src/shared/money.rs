//! Money is integer minor units; the API takes and gives decimal strings.

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::errors::{ApiError, Res};

pub const CURRENCIES: [&str; 7] = ["AZN", "USD", "EUR", "GEL", "TRY", "RUB", "GBP"];
pub const DISPLAY_CURRENCIES: [&str; 2] = ["USD", "AZN"];
/// The largest integer JavaScript holds exactly; no amount may pass it.
pub const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

/// An account's currency. Totals are only ever shown in USD or AZN (`display_currency()` checks that).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "UPPERCASE")]
#[sqlx(type_name = "text", rename_all = "UPPERCASE")]
pub enum Currency {
    Azn,
    Usd,
    Eur,
    Gel,
    Try,
    Rub,
    Gbp,
}

impl Currency {
    pub const ALL: [Currency; 7] =
        [Currency::Azn, Currency::Usd, Currency::Eur, Currency::Gel, Currency::Try, Currency::Rub, Currency::Gbp];

    pub fn code(self) -> &'static str {
        match self {
            Currency::Azn => "AZN",
            Currency::Usd => "USD",
            Currency::Eur => "EUR",
            Currency::Gel => "GEL",
            Currency::Try => "TRY",
            Currency::Rub => "RUB",
            Currency::Gbp => "GBP",
        }
    }
}

impl fmt::Display for Currency {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code())
    }
}

/// '12.5' → 1250, without floats. None for anything but up to 2 decimals, or an amount too large.
pub fn to_minor(major: &str) -> Option<i64> {
    let (negative, digits) = match major.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, major),
    };
    let (whole, fraction) = digits.split_once('.').unwrap_or((digits, "00"));
    let numeric = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    if !numeric(whole) || !numeric(fraction) || fraction.len() > 2 {
        return None;
    }
    let minor = whole.parse::<i64>().ok()?.checked_mul(100)?.checked_add(format!("{fraction:0<2}").parse().ok()?)?;
    if minor > MAX_SAFE_INTEGER {
        return None;
    }
    Some(if negative { -minor } else { minor })
}

/// -1250 → '-12.50'
pub fn from_minor(minor: i64) -> String {
    let abs = minor.unsigned_abs();
    format!("{}{}.{:02}", if minor < 0 { "-" } else { "" }, abs / 100, abs % 100)
}

/// Rust's `round` already goes half away from zero.
pub fn round_half_away_from_zero(x: f64) -> i64 {
    x.round() as i64
}

/// An amount as the API takes it ('1500.00') becomes minor units; one too large to store is a 400.
pub fn amount_to_minor(amount: &str, field: &str) -> Res<i64> {
    to_minor(amount).ok_or_else(|| {
        ApiError::with(
            400,
            "validation",
            serde_json::json!([{ "path": [field], "message": "That amount is too large." }]),
        )
    })
}

/// The same for an amount that may be missing, which stays None.
pub fn optional_amount_to_minor(amount: Option<&str>, field: &str) -> Res<Option<i64>> {
    amount.map(|amount| amount_to_minor(amount, field)).transpose()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LimitState {
    Ok,
    Warn,
    Over,
}

/// ok below 80% of the limit, warn from 80%, over from 100%.
pub fn limit_state(spent_minor: i64, limit_minor: i64) -> LimitState {
    if limit_minor <= 0 {
        if spent_minor > 0 { LimitState::Over } else { LimitState::Ok }
    } else if spent_minor >= limit_minor {
        LimitState::Over
    } else if i128::from(spent_minor) * 5 >= i128::from(limit_minor) * 4 {
        LimitState::Warn
    } else {
        LimitState::Ok
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decimal_strings_to_minor_units() {
        for (text, minor) in [("12.5", 1250), ("12.50", 1250), ("0", 0), ("-0.07", -7), ("-0.00", 0), ("007", 700)] {
            assert_eq!(to_minor(text), Some(minor), "{text}");
        }
        for bad in ["", "-", ".5", "1.", "1.234", "1,5", "+1", " 1", "1e3", "90071992547409.92", "99999999999999999999"]
        {
            assert_eq!(to_minor(bad), None, "{bad}");
        }
        assert_eq!(to_minor("90071992547409.91"), Some(MAX_SAFE_INTEGER));
        for (minor, text) in [(0, "0.00"), (-7, "-0.07"), (123456, "1234.56")] {
            assert_eq!(from_minor(minor), text);
        }
    }

    #[test]
    fn rounding_and_limits() {
        for (x, rounded) in [(0.5, 1), (-0.5, -1), (1.4999, 1), (-2.5, -3), (0.49999999999999994, 0)] {
            assert_eq!(round_half_away_from_zero(x), rounded, "{x}");
        }
        for (spent, limit, state) in [
            (79, 100, LimitState::Ok),
            (80, 100, LimitState::Warn),
            (100, 100, LimitState::Over),
            (0, 0, LimitState::Ok),
            (1, 0, LimitState::Over),
        ] {
            assert_eq!(limit_state(spent, limit), state, "{spent} of {limit}");
        }
    }
}
