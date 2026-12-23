use url::Url;

use crate::config::Env;
use crate::schema::js_number;
use crate::shared::text::js_trim;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Provider {
    Gemini,
    OpenAiCompatible,
}

impl Provider {
    pub fn id(self) -> &'static str {
        match self {
            Provider::Gemini => "gemini",
            Provider::OpenAiCompatible => "openai-compatible",
        }
    }
}

/// Everything the wrapper needs to reach one model, read from the `LLM_*` keys. No `Debug`: it holds the key.
pub struct LlmConfig {
    pub provider: Provider,
    /// The provider's own model id.
    pub model: String,
    /// Never printed or logged.
    pub api_key: String,
    /// Without a trailing slash.
    pub base_url: String,
    /// Whether the model takes audio; off hides every mic.
    pub audio: bool,
    /// Each person's limit per month, input plus output tokens.
    pub monthly_tokens: i64,
    /// Names the provider on the Settings page ("Google Gemini", or the base URL's host).
    pub label: String,
}

const GEMINI_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MONTHLY_TOKENS: i64 = 2_000_000;
const MAX_SAFE: f64 = 9_007_199_254_740_991.0;

/// The value without the spaces around it, None when nothing is left.
fn value(env: &Env, name: &str) -> Option<String> {
    env.get(name).map(|value| js_trim(&value).to_string()).filter(|value| !value.is_empty())
}

fn required(env: &Env, name: &str) -> Result<String, String> {
    value(env, name).ok_or_else(|| format!("{name} is required when LLM_PROVIDER is set."))
}

fn monthly_tokens(env: &Env) -> Result<i64, String> {
    let Some(raw) = value(env, "LLM_MONTHLY_TOKENS") else {
        return Ok(DEFAULT_MONTHLY_TOKENS);
    };
    js_number(Some(&raw.into()))
        .filter(|n| n.fract() == 0.0 && *n > 0.0 && *n <= MAX_SAFE)
        .map(|n| n as i64)
        .ok_or_else(|| "LLM_MONTHLY_TOKENS must be a positive whole number.".to_string())
}

/// The model the app talks to, or None when `LLM_PROVIDER` is not set (every assistant feature is hidden then). Fails
/// on a bad value, naming the key, so a typo stops the server at boot instead of failing later.
pub fn llm_config(env: &Env) -> Result<Option<LlmConfig>, String> {
    let provider = match value(env, "LLM_PROVIDER").as_deref() {
        None => return Ok(None),
        Some("gemini") => Provider::Gemini,
        Some("openai-compatible") => Provider::OpenAiCompatible,
        Some(_) => return Err("LLM_PROVIDER must be gemini or openai-compatible.".to_string()),
    };
    let model = required(env, "LLM_MODEL")?;
    let api_key = required(env, "LLM_API_KEY")?;
    let base_url = match value(env, "LLM_BASE_URL") {
        Some(raw) => raw,
        None if provider == Provider::Gemini => GEMINI_BASE_URL.to_string(),
        None => {
            return Err("LLM_BASE_URL is required when LLM_PROVIDER is openai-compatible.".to_string());
        }
    };
    let url = Url::parse(&base_url)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https"))
        .ok_or("LLM_BASE_URL must be an http or https URL.")?;
    let host = url.host_str().unwrap_or_default();
    Ok(Some(LlmConfig {
        provider,
        model,
        api_key,
        base_url: base_url.trim_end_matches('/').to_string(),
        audio: match value(env, "LLM_AUDIO").as_deref() {
            None => provider == Provider::Gemini,
            Some("on") => true,
            Some("off") => false,
            Some(_) => return Err("LLM_AUDIO must be on, off or empty.".to_string()),
        },
        monthly_tokens: monthly_tokens(env)?,
        label: match (provider, url.port()) {
            (Provider::Gemini, _) => "Google Gemini".to_string(),
            (_, Some(port)) => format!("{host}:{port}"),
            (_, None) => host.to_string(),
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(extra: &[(&str, &str)]) -> Result<Option<LlmConfig>, String> {
        let mut pairs =
            [("LLM_PROVIDER", "openai-compatible"), ("LLM_MODEL", "m"), ("LLM_API_KEY", " k "), ("", ""), ("", "")];
        for (slot, pair) in pairs[3..].iter_mut().zip(extra) {
            *slot = *pair;
        }
        llm_config(&Env::from_pairs(pairs))
    }

    #[test]
    fn reads_the_keys_and_refuses_a_bad_value() {
        assert!(llm_config(&Env::default()).unwrap().is_none());
        let config = read(&[("LLM_BASE_URL", "https://api.example.com:8443/v1//"), ("LLM_MONTHLY_TOKENS", "5e3")]);
        let config = config.unwrap().unwrap();
        assert_eq!((config.api_key.as_str(), config.base_url.as_str()), ("k", "https://api.example.com:8443/v1"));
        assert_eq!((config.label.as_str(), config.audio, config.monthly_tokens), ("api.example.com:8443", false, 5000));

        let gemini = [("LLM_PROVIDER", "gemini"), ("LLM_MODEL", "m"), ("LLM_API_KEY", "k")];
        let config = llm_config(&Env::from_pairs(gemini)).unwrap().unwrap();
        assert_eq!((config.label.as_str(), config.audio, config.monthly_tokens), ("Google Gemini", true, 2_000_000));
        assert_eq!(config.base_url, GEMINI_BASE_URL);

        let failure = |extra: &[(&str, &str)]| read(extra).err().unwrap();
        let url = ("LLM_BASE_URL", "https://x");
        assert_eq!(failure(&[]), "LLM_BASE_URL is required when LLM_PROVIDER is openai-compatible.");
        assert_eq!(failure(&[("LLM_BASE_URL", "ftp://x")]), "LLM_BASE_URL must be an http or https URL.");
        assert_eq!(failure(&[url, ("LLM_AUDIO", "yes")]), "LLM_AUDIO must be on, off or empty.");
        assert_eq!(failure(&[url, ("LLM_MONTHLY_TOKENS", "0")]), "LLM_MONTHLY_TOKENS must be a positive whole number.");
        assert_eq!(failure(&[url, ("LLM_MODEL", " ")]), "LLM_MODEL is required when LLM_PROVIDER is set.");
        assert_eq!(failure(&[("LLM_PROVIDER", "x")]), "LLM_PROVIDER must be gemini or openai-compatible.");
    }
}
