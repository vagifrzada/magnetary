use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;

use crate::deps::{Http, failure_text};
use crate::errors::{ApiError, Res};
use crate::shared::text::{js_trim, utf16_len};

const TODAY_URL: &str = "https://zenquotes.io/api/today";
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_LENGTH: usize = 500;

/// The free tier answers a fake quote credited to this author when it is rate limited or broken.
const NOTICE_AUTHOR: &str = "zenquotes.io";

#[derive(Debug, PartialEq)]
pub struct DailyQuote {
    pub text: String,
    pub author: String,
}

/// Only the quote and its author are read; the reply's other fields are ignored.
#[derive(Deserialize)]
struct Item {
    q: String,
    a: String,
}

/// ZenQuotes' quote of the day. Fails when the reply is unreadable, is not a real quote or is an error notice.
pub async fn fetch_quote_of_the_day(http: &Http) -> Res<DailyQuote> {
    let failed = |error| ApiError::other(failure_text(error));
    let response = http.get(TODAY_URL).timeout(FETCH_TIMEOUT).send().await.map_err(failed)?;
    if !response.status().is_success() {
        return Err(ApiError::other(format!("zenquotes.io answered HTTP {}", response.status().as_u16())));
    }
    read_quote(&response.json().await.map_err(failed)?).map_err(ApiError::other)
}

fn read_quote(reply: &Value) -> Result<DailyQuote, &'static str> {
    let item = reply.get(0).and_then(|item| Item::deserialize(item).ok());
    let Item { q, a } = item.ok_or("zenquotes.io returned an unexpected reply")?;
    let (text, author) = (js_trim(&q).to_string(), js_trim(&a).to_string());
    if author.to_lowercase() == NOTICE_AUTHOR {
        return Err("zenquotes.io answered with a notice, not a quote");
    }
    if [&text, &author].iter().any(|part| part.is_empty() || utf16_len(part) > MAX_LENGTH) {
        return Err("zenquotes.io returned an unusable quote");
    }
    Ok(DailyQuote { text, author })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const TODAY: &str = include_str!("../../../test/fixtures/zenquotes/today.json");
    const RATE_LIMITED: &str = include_str!("../../../test/fixtures/zenquotes/rate-limited.json");

    #[test]
    fn reads_a_real_quote_and_refuses_everything_else() {
        let quote = |text: &str, author: &str| DailyQuote { text: text.into(), author: author.into() };
        let read = |text: &str| read_quote(&serde_json::from_str(text).unwrap());
        assert_eq!(read(TODAY), Ok(quote("What we think, we become.", "Buddha")));
        assert!(read(RATE_LIMITED).unwrap_err().contains("a notice, not a quote"));
        assert!(read_quote(&json!([{ "q": "Slow down.", "a": "ZenQuotes.IO" }])).unwrap_err().contains("notice"));

        let unexpected =
            [json!({ "q": "Hi", "a": "Me" }), json!([]), json!([{ "q": "Hi" }]), json!([{ "q": 42, "a": "Me" }])];
        for reply in unexpected {
            assert!(read_quote(&reply).unwrap_err().contains("unexpected reply"), "{reply}");
        }
        let (longest, long) = ("x".repeat(500), "x".repeat(501));
        for (q, a) in [("   ", "Me"), ("Hi", ""), (&long, "Me"), ("Hi", &long)] {
            assert!(read_quote(&json!([{ "q": q, "a": a }])).unwrap_err().contains("unusable quote"));
        }
        assert_eq!(read_quote(&json!([{ "q": longest, "a": "Me" }, 1])), Ok(quote(&longest, "Me")));
    }
}
