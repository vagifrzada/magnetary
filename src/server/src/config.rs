//! Settings from the environment, with the repo's root `.env` as the fallback.

use std::collections::HashMap;

use crate::clock::Zone;

/// The process environment. A module reads only its own keys and stays idle without them.
#[derive(Clone, Debug, Default)]
pub struct Env(HashMap<String, String>);

impl Env {
    /// The process environment, with the root `.env` for what it does not set.
    pub fn load() -> Env {
        let mut values = env_file().map(|text| env_pairs(&text)).unwrap_or_default();
        values.extend(std::env::vars_os().filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?))));
        Env(values)
    }

    pub fn from_pairs<const N: usize>(pairs: [(&str, &str); N]) -> Env {
        Env(pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
    }

    /// The value, or None when it is unset or empty (compose passes unset keys as empty).
    pub fn get(&self, key: &str) -> Option<String> {
        #[cfg(feature = "test-hooks")]
        if let Some(value) = crate::test_hooks::env(key) {
            return Some(value).filter(|value| !value.is_empty());
        }
        self.0.get(key).filter(|value| !value.is_empty()).cloned()
    }

    /// `APP_TZ`, Baku by default.
    pub fn app_tz(&self) -> String {
        self.get("APP_TZ").unwrap_or_else(|| "Asia/Baku".to_string())
    }
}

/// The text of the `.env` in this folder or the nearest one above it.
fn env_file() -> Option<String> {
    let start = std::env::current_dir().ok()?;
    let file = start.ancestors().map(|folder| folder.join(".env")).find(|file| file.is_file())?;
    std::fs::read_to_string(&file).inspect_err(|error| eprintln!("Could not read {}: {error}", file.display())).ok()
}

/// The pairs of a `.env`, read as Node reads one: `KEY=value`, a value in quotes as it stands (line breaks too, and
/// `\n` in double quotes), one without up to a `#`. A line that is neither is skipped, and never shown: it can hold a
/// secret.
fn env_pairs(text: &str) -> HashMap<String, String> {
    let text = text.replace("\r\n", "\n");
    let mut rest = text.as_str();
    let mut pairs = HashMap::new();
    while !rest.is_empty() {
        let (line, after) = rest.split_once('\n').unwrap_or((rest, ""));
        let start = rest;
        rest = after;
        if line.trim_start().starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        let key = key.trim();
        let key = key.strip_prefix("export ").unwrap_or(key).trim();
        let value = value.trim();
        let quoted = value.chars().next().filter(|first| "\"'`".contains(*first)).and_then(|quote| {
            let open = line.len() - line[line.find('=')? + 1..].trim_start().len() + 1;
            let length = start[open..].find(quote)?;
            Some((quote, &start[open..open + length], &start[open + length..]))
        });
        let value = match quoted {
            Some((quote, value, tail)) => {
                rest = tail.split_once('\n').map_or("", |(_, after)| after);
                if quote == '"' { value.replace("\\n", "\n") } else { value.to_string() }
            }
            None => value.split('#').next().unwrap_or_default().trim_end().to_string(),
        };
        if !key.is_empty() {
            pairs.insert(key.to_string(), value);
        }
    }
    pairs
}

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    /// The owner's hash, email and name are only read to finish setting up the owner account (`bootstrap_owner`).
    pub password_hash: String,
    pub owner_email: String,
    pub owner_name: String,
    pub app_zone: Zone,
    pub port: u16,
    pub secure_cookies: bool,
    /// False only for MAGNETARY_JOBS=off.
    pub jobs_enabled: bool,
}

impl Config {
    pub fn from_env(env: &Env) -> Result<Config, String> {
        let app_tz = env.app_tz();
        Ok(Config {
            database_url: env.get("DATABASE_URL").ok_or("DATABASE_URL is not set. Copy .env.example to .env.")?,
            password_hash: env.get("MAGNETARY_PASSWORD_HASH").unwrap_or_default(),
            owner_email: env.get("MAGNETARY_OWNER_EMAIL").unwrap_or_default(),
            owner_name: env.get("MAGNETARY_OWNER_NAME").unwrap_or_else(|| "Owner".to_string()),
            app_zone: Zone::parse(&app_tz).ok_or_else(|| format!("APP_TZ \"{app_tz}\" is not a valid time zone."))?,
            port: match env.get("PORT") {
                None => 4000,
                Some(port) => port.parse().map_err(|_| format!("PORT \"{port}\" is not a port number."))?,
            },
            secure_cookies: env.get("COOKIE_SECURE").as_deref() == Some("true"),
            jobs_enabled: env.get("MAGNETARY_JOBS").as_deref() != Some("off"),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_env_file_reads_as_in_node() {
        let text = "# note\nA=1\nNAME=A B # me\n  export B = x\nHASH='$2b$12$a#b'\nIT=it's\nnot a pair\nC=\"a\\nb\" rest\n\
                    D=\"two\nlines\"\nE=\nF=ab$cd\r\nG=a\\b\nH='open\nURL=postgres://x/y?a=b";
        let pairs = env_pairs(text);
        for (key, value) in [
            ("A", "1"),
            ("NAME", "A B"),
            ("B", "x"),
            ("HASH", "$2b$12$a#b"),
            ("IT", "it's"),
            ("C", "a\nb"),
            ("D", "two\nlines"),
            ("E", ""),
            ("F", "ab$cd"),
            ("G", "a\\b"),
            ("H", "'open"),
            ("URL", "postgres://x/y?a=b"),
        ] {
            assert_eq!(pairs.get(key).map(String::as_str), Some(value), "{key}");
        }
        assert_eq!(pairs.len(), 12);
    }

    #[test]
    fn has_defaults_and_refuses_a_bad_zone() {
        let config = Config::from_env(&Env::from_pairs([("DATABASE_URL", "postgres://x/y")])).unwrap();
        assert_eq!((config.port, config.secure_cookies, config.jobs_enabled), (4000, false, true));
        assert_eq!(config.owner_name, "Owner");
        assert!(Config::from_env(&Env::default()).unwrap_err().contains("DATABASE_URL"));
        let bad = Env::from_pairs([("DATABASE_URL", "postgres://x/y"), ("APP_TZ", "Mars/Base")]);
        assert!(Config::from_env(&bad).unwrap_err().contains("Mars/Base"));
    }
}
