//! Exact math on raw token amounts: an integer string plus the token's decimals. No float ever holds an amount.

use num_bigint::BigUint;

use crate::shared::money::MAX_SAFE_INTEGER;

/// A raw integer token amount as a plain decimal string: no trailing zeros, no exponent.
pub fn raw_to_decimal(raw: &str, decimals: i32) -> String {
    let decimals = usize::try_from(decimals).unwrap_or(0);
    let digits = format!("{:0>width$}", raw.trim_start_matches('0'), width = decimals + 1);
    let (whole, fraction) = digits.split_at(digits.len() - decimals);
    match fraction.trim_end_matches('0') {
        "" => whole.to_string(),
        fraction => format!("{whole}.{fraction}"),
    }
}

/// The USD value of a raw token amount in cents, exact, rounded half away from zero. A value above `MAX_SAFE_INTEGER`
/// cents is not a believable price, and the `bigint` columns could not hold it, so it is None: the caller treats the
/// token as unpriced.
pub fn usd_minor_of(raw: &str, decimals: i32, price_usd: f64) -> Option<i64> {
    if !price_usd.is_finite() || price_usd < 0.0 {
        return None;
    }
    // The price's first 15 digits as `mantissa × 10^exponent`, so no float math is involved.
    let price = format!("{price_usd:.14e}");
    let (digits, exponent) = price.split_once('e')?;
    let mantissa: BigUint = digits.replace('.', "").parse().ok()?;
    let exponent = exponent.parse::<i32>().ok()? - 14;
    // The value in cents is amount × mantissa × 10^exponent × 100 / 10^decimals.
    let numerator = raw.parse::<BigUint>().ok()? * mantissa * 100u32;
    let scale = decimals - exponent;
    let power = BigUint::from(10u32).pow(scale.unsigned_abs());
    let cents = if scale <= 0 {
        numerator * power
    } else {
        let half_up = &numerator % &power * 2u32 >= power;
        numerator / power + u32::from(half_up)
    };
    i64::try_from(cents).ok().filter(|cents| *cents <= MAX_SAFE_INTEGER)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_amounts_read_as_plain_decimals() {
        for (raw, decimals, shown) in [
            ("1500000", 6, "1.5"),
            ("5", 9, "0.000000005"),
            ("0", 18, "0"),
            ("0", 0, "0"),
            ("123456789012345678901234", 18, "123456.789012345678901234"),
            ("2000000", 6, "2"),
            ("7", 0, "7"),
            ("70", 0, "70"),
            ("1000000000000000000", 18, "1"),
        ] {
            assert_eq!(raw_to_decimal(raw, decimals), shown, "{raw}");
        }
    }

    #[test]
    fn usd_values_are_exact_cents() {
        for (raw, decimals, price, cents) in [
            ("1000000000000000000000", 9, 3e-9, Some(300_000)),
            ("123456789012345678901234", 18, 1485.114332, Some(18_334_744_674)),
            ("5", 0, 0.001, Some(1)),
            ("4", 0, 0.001, Some(0)),
            ("1", 0, 0.015, Some(2)),
            ("0", 18, 1485.114332, Some(0)),
            ("2500000", 6, 1.0, Some(250)),
            ("1000000000000000000", 18, 1e9, Some(100_000_000_000)),
            ("1000000000000000000", 18, 4.2e-7, Some(0)),
            ("1000000000000000000000000", 18, 4.2e-7, Some(42)),
            // The largest value that stays exact, and just past it.
            ("9007199254740991", 0, 0.01, Some(9_007_199_254_740_991)),
            ("9007199254740992", 0, 0.01, None),
            ("90071992547409", 0, 1.0, Some(9_007_199_254_740_900)),
            ("90071992547410", 0, 1.0, None),
            ("1000000000000000000", 9, 1e12, None),
            ("5", 0, 0.0, Some(0)),
        ] {
            assert_eq!(usd_minor_of(raw, decimals, price), cents, "{raw} at {price}");
        }
    }
}
