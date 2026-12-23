//! valyuta.com, which republishes CBAR's rates and answers from anywhere.

use std::time::Duration;

use serde_json::Value;

use super::ratebook::RateRow;
use crate::deps::{Http, failure_text};
use crate::shared::dates::is_date;
use crate::shared::money::Currency;

/// AZN per 1 unit of `code`, as CBAR published it on `date` or the closest earlier bulletin.
pub async fn fetch_valyuta_rate(http: &Http, code: Currency, date: &str, timeout: Duration) -> Result<RateRow, String> {
    let response = http
        .get(&format!("https://valyuta.com/api/calculator/{code}/AZN/{date}"))
        .timeout(timeout)
        .send()
        .await
        .map_err(failure_text)?;
    if !response.status().is_success() {
        return Err(format!("valyuta.com answered HTTP {} for {code}", response.status().as_u16()));
    }
    let payload: Value = response.json().await.map_err(failure_text)?;
    read_rate(code, &payload)
}

/// Unknown codes and bad dates also come back as HTTP 200, so the body decides.
fn read_rate(code: Currency, payload: &Value) -> Result<RateRow, String> {
    if payload.get("error").is_some() {
        return Err(format!("valyuta.com returned an error for {code}"));
    }
    let row = payload["body"]
        .get(0)
        .filter(|row| !row.is_null())
        .ok_or_else(|| format!("valyuta.com returned no rate for {code}"))?;
    match (row["result"].as_f64(), row["date"].as_str()) {
        (Some(azn_per_unit), Some(date)) if azn_per_unit > 0.0 && is_date(date) => {
            Ok(RateRow { date: date.to_string(), code: code.to_string(), azn_per_unit })
        }
        _ => Err(format!("valyuta.com returned an unusable rate for {code}")),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn only_a_positive_rate_with_its_date_counts() {
        let good =
            json!({ "body": [{ "from": "RUB", "to": "AZN", "result": 0.020481, "date": "2026-12-04" }], "code": 200 });
        let row = read_rate(Currency::Rub, &good).unwrap();
        assert_eq!((row.date.as_str(), row.code.as_str(), row.azn_per_unit), ("2026-12-04", "RUB", 0.020481));
        for bad in [
            json!({ "error": "Invalid date" }),
            json!({ "body": [], "code": 200 }),
            json!({ "body": [{ "result": 0, "date": "2026-12-04" }] }),
            json!({ "body": [{ "result": "1.7", "date": "2026-12-04" }] }),
            json!({ "body": [{ "result": 1.7 }] }),
            json!(null),
        ] {
            assert!(read_rate(Currency::Usd, &bad).unwrap_err().contains("valyuta.com"), "{bad}");
        }
    }
}
