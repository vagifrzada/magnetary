//! Chains, wallet families, addresses, and the rules that keep private keys out of the app (src/shared's crypto.ts).

use std::fmt;
use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::shared::text::js_trim;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Chain {
    Solana,
    Ethereum,
}

impl Chain {
    /// In the order a wallet shows them.
    pub const ALL: [Chain; 2] = [Chain::Solana, Chain::Ethereum];

    /// As it is stored, and DefiLlama's name for it in a coin id.
    pub fn id(self) -> &'static str {
        match self {
            Chain::Solana => "solana",
            Chain::Ethereum => "ethereum",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Chain::Solana => "Solana",
            Chain::Ethereum => "Ethereum",
        }
    }

    pub fn native_symbol(self) -> &'static str {
        match self {
            Chain::Solana => "SOL",
            Chain::Ethereum => "ETH",
        }
    }
}

impl fmt::Display for Chain {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.id())
    }
}

/// The token key of a chain's own coin. An SPL mint is kept as given, an EVM contract is lowercased.
pub const NATIVE_TOKEN: &str = "native";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Family {
    Solana,
    Evm,
}

impl Family {
    pub fn of(chain: Chain) -> Family {
        match chain {
            Chain::Solana => Family::Solana,
            Chain::Ethereum => Family::Evm,
        }
    }

    /// What people call it: every EVM address is an Ethereum one.
    pub fn name(self) -> &'static str {
        match self {
            Family::Solana => "Solana",
            Family::Evm => "Ethereum",
        }
    }

    /// The chains a new wallet of this family is synced on.
    pub fn chains(self) -> &'static [Chain] {
        match self {
            Family::Solana => &[Chain::Solana],
            Family::Evm => &[Chain::Ethereum],
        }
    }

    /// The address in its stored form (EVM lowercased, Solana as given), or None when it is not valid for the family.
    pub fn normalize_address(self, raw: &str) -> Option<String> {
        let address = js_trim(raw);
        match self {
            Family::Evm => {
                let digits = address.strip_prefix("0x")?;
                (digits.len() == 40 && digits.bytes().all(|b| b.is_ascii_hexdigit())).then(|| address.to_lowercase())
            }
            Family::Solana => {
                ((32..=44).contains(&address.len()) && address.chars().all(is_base58)).then(|| address.to_string())
            }
        }
    }
}

/// What the user chose for a token; `auto` shows it only when it has a price.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum TokenMode {
    Auto,
    Hidden,
    Shown,
}

impl TokenMode {
    pub fn shows(self, priced: bool) -> bool {
        match self {
            TokenMode::Shown => true,
            TokenMode::Hidden => false,
            TokenMode::Auto => priced,
        }
    }
}

fn is_base58(c: char) -> bool {
    c.is_ascii_alphanumeric() && !matches!(c, '0' | 'O' | 'I' | 'l')
}

fn has_run(text: &str, length: usize, of: impl Fn(char) -> bool) -> bool {
    text.split(|c| !of(c)).any(|run| run.len() >= length)
}

/// True when a private key or seed phrase sits anywhere in the text, with an address or other words around it:
/// 12 alphabetic words in a row, a run of 64 hex characters or of 64 base58 characters (a base58 Solana secret key has
/// 87 or 88, a public address at most 44), or a list of 32 or more bytes. A word glued to the end or the start of
/// another token still counts, and the "1." or "1)" a numbered phrase puts in front of each word does not.
pub fn contains_secret(text: &str) -> bool {
    static BYTE_LIST: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\[\s*[0-9]{1,3}(\s*,\s*[0-9]{1,3}){31,}\s*\]").expect("a tested pattern"));
    if has_run(text, 64, |c| c.is_ascii_hexdigit()) || has_run(text, 64, is_base58) || BYTE_LIST.is_match(text) {
        return true;
    }
    let mut run = 0;
    for token in text.split(|c: char| c.is_whitespace() || c == '\u{feff}' || c == ',') {
        let token = token.trim_matches(|c: char| !c.is_ascii_alphanumeric());
        if token.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        if token.starts_with(|c: char| c.is_ascii_alphabetic()) {
            run += 1;
        }
        if run >= 12 {
            return true;
        }
        if !token.bytes().all(|b| b.is_ascii_alphabetic()) {
            run = usize::from(token.ends_with(|c: char| c.is_ascii_alphabetic()));
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOL: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const ETH: &str = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
    const PHRASE: &str = "abandon ability able about above absent absorb abstract absurd abuse access accident";

    #[test]
    fn addresses_are_checked_per_family() {
        assert_eq!(Family::Evm.normalize_address(" 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 ").as_deref(), Some(ETH));
        assert_eq!(Family::Solana.normalize_address(SOL).as_deref(), Some(SOL));
        assert_eq!(Family::Solana.normalize_address(ETH), None);
        assert_eq!(Family::Evm.normalize_address(SOL), None);
        // 0 is not base58.
        assert_eq!(Family::Solana.normalize_address(&SOL.replace("Dt1v", "Dt0v")), None);
    }

    #[test]
    fn spots_a_secret_anywhere() {
        let hex = "1a".repeat(32);
        let bytes = serde_json::to_string(&(0..64).collect::<Vec<u8>>()).unwrap();
        let numbered = |mark: &str| {
            PHRASE.split(' ').enumerate().map(|(i, word)| format!("{}{mark} {word}", i + 1)).collect::<Vec<_>>()
        };
        for secret in [
            PHRASE.to_string(),
            PHRASE.replace(' ', ", "),
            ["legal"; 24].join("\n"),
            hex.clone(),
            format!("0x{hex}"),
            format!("x{hex}"),
            "4".repeat(88),
            bytes.clone(),
            numbered(".").join("\n"),
            numbered(")").join(" "),
            numbered("").join(" "),
            format!("{SOL} {PHRASE}"),
            format!("{SOL}{PHRASE}"),
            format!("{ETH} 0x{hex}"),
            format!("{ETH}0x{hex}"),
            format!("{ETH} {hex}"),
            format!("my seed is: {PHRASE}, thanks"),
            format!("\"{PHRASE}\""),
            format!("{SOL}\n{}", numbered(".").join("\n")),
            format!("{SOL} {}", "4".repeat(88)),
            format!("{SOL} {bytes}"),
        ] {
            assert!(contains_secret(&secret), "{secret}");
        }
        let words: Vec<&str> = PHRASE.split(' ').collect();
        let split = format!("{} {SOL} {}", words[..6].join(" "), words[6..].join(" "));
        for plain in [ETH, SOL, "my main wallet", &words[..11].join(" "), &split, ""] {
            assert!(!contains_secret(plain), "{plain}");
        }
    }

    #[test]
    fn a_token_shows_by_its_mode_then_its_price() {
        assert!(TokenMode::Auto.shows(true) && !TokenMode::Auto.shows(false));
        assert!(!TokenMode::Hidden.shows(true) && TokenMode::Shown.shows(false));
    }
}
