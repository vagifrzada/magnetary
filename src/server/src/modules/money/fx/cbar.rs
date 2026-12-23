//! The Central Bank of Azerbaijan's daily bulletin.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;

use crate::shared::money::Currency;

pub fn cbar_url(date: &str) -> String {
    let (year, month, day) = (&date[..4], &date[5..7], &date[8..]);
    format!("https://www.cbar.az/currencies/{day}.{month}.{year}.xml")
}

pub struct Bulletin {
    pub date: String,
    /// AZN per 1 unit (`Value / Nominal`) of each supported foreign currency it has.
    pub rates: HashMap<Currency, f64>,
}

/// Reads the bulletin with patterns over `<Valute Code="X">…<Nominal>…<Value>`; an entry without a usable nominal or
/// value is left out.
pub fn parse_cbar_xml(xml: &str) -> Result<Bulletin, String> {
    static HEADER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"<ValCurs\b[^>]*\bDate="([0-9]{2})\.([0-9]{2})\.([0-9]{4})""#).unwrap());
    static VALUTE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"(?s)<Valute\s+Code="([A-Z]+)"\s*>(.*?)</Valute>"#).unwrap());
    static NOMINAL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<Nominal>\s*([0-9]+)").unwrap());
    static VALUE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"<Value>\s*([0-9]+(?:\.[0-9]+)?)\s*</Value>").unwrap());

    let header = HEADER.captures(xml).ok_or("CBAR xml has no ValCurs date")?;
    let positive = |pattern: &Regex, text: &str| -> Option<f64> {
        pattern.captures(text)?[1].parse().ok().filter(|number| *number > 0.0)
    };
    let mut rates = HashMap::new();
    for valute in VALUTE.captures_iter(xml) {
        let code = Currency::ALL.into_iter().find(|code| *code != Currency::Azn && code.code() == &valute[1]);
        if let (Some(code), Some(nominal), Some(value)) =
            (code, positive(&NOMINAL, &valute[2]), positive(&VALUE, &valute[2]))
        {
            // Eight decimals, as the column keeps.
            rates.insert(code, format!("{:.8}", value / nominal).parse().map_err(|_| "CBAR xml has a bad rate")?);
        }
    }
    Ok(Bulletin { date: format!("{}-{}-{}", &header[3], &header[2], &header[1]), rates })
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/test/fixtures/cbar-2026-12-04.xml"));

    #[test]
    fn keeps_exactly_the_supported_currencies_per_one_unit() {
        let bulletin = parse_cbar_xml(FIXTURE).unwrap();
        assert_eq!(bulletin.date, "2026-12-04");
        let expected = HashMap::from([
            (Currency::Usd, 1.7),
            (Currency::Eur, 1.8383),
            (Currency::Gel, 0.6563),
            (Currency::Gbp, 2.2031),
            (Currency::Rub, 0.020481),
            (Currency::Try, 0.0333),
        ]);
        assert_eq!(bulletin.rates, expected);
        assert_eq!(cbar_url("2026-12-05"), "https://www.cbar.az/currencies/05.12.2026.xml");
    }

    #[test]
    fn odd_bulletins() {
        let xml = r#"<ValCurs Date="04.12.2026"><Valute Code="USD"><Nominal>1 t.u.</Nominal><Value>1.7</Value></Valute>
            <Valute Code="EUR"><Nominal>0</Nominal><Value>1.8</Value></Valute></ValCurs>"#;
        assert_eq!(parse_cbar_xml(xml).unwrap().rates, HashMap::from([(Currency::Usd, 1.7)]));
        assert!(parse_cbar_xml("<html>Service unavailable</html>").is_err());
    }
}
