//! What the chain providers answer, and how they fail.

use std::fmt;

use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;

use crate::errors::ApiError;

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "test-hooks", derive(serde::Deserialize), serde(rename_all = "camelCase"))]
pub struct Holding {
    pub token: String,
    pub symbol: String,
    pub name: String,
    pub decimals: i32,
    pub amount_raw: String,
    /// The token's icon, an https address from the provider.
    pub logo: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, sqlx::Type)]
#[cfg_attr(feature = "test-hooks", derive(serde::Deserialize))]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Direction {
    In,
    Out,
}

impl Direction {
    pub fn id(self) -> &'static str {
        match self {
            Direction::In => "in",
            Direction::Out => "out",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "test-hooks", derive(serde::Deserialize), serde(rename_all = "camelCase"))]
pub struct ChainTransfer {
    pub tx_id: String,
    /// Tells apart several transfers inside one transaction.
    pub seq: String,
    pub token: String,
    pub symbol: String,
    pub decimals: i32,
    pub direction: Direction,
    /// Always positive.
    pub amount_raw: String,
    #[cfg_attr(feature = "test-hooks", serde(deserialize_with = "crate::test_hooks::moment"))]
    pub at: DateTime<Utc>,
}

/// One page of transfers, oldest first. `cursor` is opaque: the caller stores the one it gets back after every page and
/// passes it in next time. `done` means the provider has caught up to the chain head.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "test-hooks", derive(serde::Deserialize), serde(rename_all = "camelCase"))]
pub struct HistoryPage {
    pub transfers: Vec<ChainTransfer>,
    pub cursor: Option<String>,
    pub done: bool,
}

/// Why a provider call or a sync failed. Every message but `Other`'s is shown to the user as it is and never contains
/// a key.
#[derive(Debug)]
pub enum CryptoError {
    /// A provider key is not set.
    MissingKey(&'static str),
    /// A provider call failed.
    Provider(String),
    /// Alchemy answered, but with an error or an empty result: the call itself worked, so the reply may be skipped.
    Refused(String),
    /// Anything unexpected: logged, never shown.
    Other(ApiError),
}

impl CryptoError {
    pub fn provider(message: impl Into<String>) -> CryptoError {
        CryptoError::Provider(message.into())
    }
}

impl fmt::Display for CryptoError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CryptoError::MissingKey(message) => f.write_str(message),
            CryptoError::Provider(message) | CryptoError::Refused(message) => f.write_str(message),
            CryptoError::Other(error) => write!(f, "{error}"),
        }
    }
}

impl From<ApiError> for CryptoError {
    fn from(error: ApiError) -> CryptoError {
        CryptoError::Other(error)
    }
}

impl From<sqlx::Error> for CryptoError {
    fn from(error: sqlx::Error) -> CryptoError {
        CryptoError::Other(error.into())
    }
}

impl From<CryptoError> for ApiError {
    fn from(error: CryptoError) -> ApiError {
        match error {
            CryptoError::Other(error) => error,
            shown => ApiError::other(shown),
        }
    }
}

const MAX_DECIMALS: f64 = 255.0;

/// A token's decimals as a JSON number from 0 to 255; None for anything else a provider may send.
pub fn decimals_of(value: &Value) -> Option<i32> {
    value.as_f64().filter(|n| n.fract() == 0.0 && (0.0..=MAX_DECIMALS).contains(n)).map(|n| n as i32)
}

/// A provider's icon address if it is a plain https URL of a sane length: provider replies are untrusted.
pub fn logo_url(value: &Value) -> Option<String> {
    let text = value.as_str()?;
    let plain = !text.contains(|c: char| c.is_whitespace() || c.is_control() || "\"'<>".contains(c));
    let sound = text.len() <= 1000 && text.starts_with("https://") && plain && url::Url::parse(text).is_ok();
    sound.then(|| text.to_string())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn icons_are_plain_https_addresses() {
        let good = json!("https://static.alchemyapi.io/images/assets/3408.png");
        assert_eq!(logo_url(&good).as_deref(), good.as_str());
        let long = format!("https://x.test/{}", "a".repeat(1000));
        for bad in [json!(null), json!(7), json!("http://x.test/a.png"), json!("https://x.test/\"a"), json!(long)] {
            assert_eq!(logo_url(&bad), None, "{bad}");
        }
        assert_eq!(logo_url(&json!("https://")), None);
    }

    #[test]
    fn decimals_are_whole_and_in_range() {
        assert_eq!([json!(0), json!(6.0), json!(255)].map(|n| decimals_of(&n)), [Some(0), Some(6), Some(255)]);
        for bad in [json!(-1), json!(256), json!(1.5), json!("6"), json!(null)] {
            assert_eq!(decimals_of(&bad), None, "{bad}");
        }
    }
}
