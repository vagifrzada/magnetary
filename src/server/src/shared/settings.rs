//! One person's settings, kept in `user_settings.data`. A new key needs a default here (and in src/shared), never a
//! migration.

use std::sync::LazyLock;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::money::Currency;
use super::tiles::TILE_IDS;
use crate::clock::Zone;
use crate::schema::{Schema, array, boolean, display_currency, number, object, one_of, string};

pub fn time_zone() -> Schema {
    string().trim().min(1).max(64).refine(
        |value| value.as_str().is_some_and(|name| Zone::parse(name).is_some()),
        "Pick a time zone from the list.",
    )
}

/// A place the weather tile shows. `time_zone` is the place's own zone.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherPlace {
    pub name: String,
    pub latitude: f64,
    pub longitude: f64,
    pub time_zone: String,
}

pub fn weather_place() -> Schema {
    object([
        ("name", string().trim().min(1).max(100)),
        ("latitude", number().min(-90).max(90)),
        ("longitude", number().min(-180).max(180)),
        ("timeZone", time_zone()),
    ])
    .strict()
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct HomeLayout {
    pub hidden: Vec<String>,
    pub order: Vec<String>,
}

fn unique(value: &Value) -> bool {
    let items = value.as_array().map(Vec::as_slice).unwrap_or_default();
    items.iter().enumerate().all(|(i, item)| !items[..i].contains(item))
}

fn home_layout() -> Schema {
    let tiles = || array(one_of(&TILE_IDS)).max(TILE_IDS.len() as i64).refine(unique, "A tile is listed twice.");
    object([("hidden", tiles()), ("order", tiles())]).strict()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LlmSettings {
    pub enabled: bool,
    pub expenses: bool,
    pub screenshots: bool,
    pub reviews: bool,
}

/// The assistant's switch, then one for each thing it does (on unless turned off).
fn llm_settings() -> Schema {
    object([
        ("enabled", boolean()),
        ("expenses", boolean().default(true)),
        ("screenshots", boolean().default(true)),
        ("reviews", boolean().default(true)),
    ])
    .strict()
}

/// Kept as a coin's base, `BTC`, like a trade's.
fn tickers() -> Schema {
    array(string().regex("^[A-Z0-9]{1,20}$", "Enter a coin, like BTC."))
        .max(200)
        .refine(unique, "A ticker is listed twice.")
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSettings {
    pub currency: Currency,
    pub theme: String,
    /// The interface language, `en` or `az`; a new member starts in English.
    pub locale: String,
    /// None: the app's zone (`APP_TZ`).
    pub time_zone: Option<String>,
    /// None: the app's place (`WEATHER_*`, Baku by default).
    pub weather: Option<WeatherPlace>,
    /// True: `weather` follows where the user's internet connection is; false: they chose it.
    pub weather_auto: bool,
    pub home: HomeLayout,
    /// The assistant's switch; nothing is sent to a model while it is off.
    pub llm: LlmSettings,
    /// Tickers added by hand in the position calculator, newest first.
    pub tickers: Vec<String>,
}

fn fields() -> [(&'static str, Schema); 9] {
    [
        ("currency", display_currency()),
        ("theme", one_of(&["system", "light", "dark"])),
        ("locale", one_of(&["en", "az"])),
        ("timeZone", time_zone().nullable()),
        ("weather", weather_place().nullable()),
        ("weatherAuto", boolean()),
        ("home", home_layout()),
        ("llm", llm_settings()),
        ("tickers", tickers()),
    ]
}

/// `PATCH /api/account/settings`: any top-level keys, each replaced whole; an unknown key is a 400.
pub static SETTINGS_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object(fields())
        .strict()
        .partial()
        .refine(|patch| patch.as_object().is_some_and(|patch| !patch.is_empty()), "Nothing to change.")
});

pub static LOCATE_BODY: LazyLock<Schema> = LazyLock::new(|| object([("timeZone", time_zone())]).strict());

fn defaults() -> Map<String, Value> {
    let Value::Object(defaults) = json!({
        "currency": "USD", "theme": "system", "locale": "en", "timeZone": null, "weather": null, "weatherAuto": true,
        "home": { "hidden": [], "order": [] }, "llm": { "enabled": false, "expenses": true, "screenshots": true, "reviews": true },
        "tickers": [],
    }) else {
        unreachable!()
    };
    defaults
}

/// The stored settings, read leniently: a key that is missing or no longer valid (a tile that was removed) falls back
/// to its default instead of failing the request.
pub fn read_settings(data: Option<&Value>) -> UserSettings {
    static FIELDS: LazyLock<[(&'static str, Schema); 9]> = LazyLock::new(fields);
    let mut stored = data.and_then(Value::as_object).cloned().unwrap_or_default();
    if let Some(Value::Object(home)) = stored.get("home") {
        // Keep the tiles that still exist rather than dropping the whole layout for one removed tile.
        let known = |key: &str| {
            let mut ids: Vec<Value> = vec![];
            for id in home.get(key).and_then(Value::as_array).into_iter().flatten() {
                if id.as_str().is_some_and(|id| TILE_IDS.contains(&id)) && !ids.contains(id) {
                    ids.push(id.clone());
                }
            }
            ids
        };
        let home = json!({ "hidden": known("hidden"), "order": known("order") });
        stored.insert("home".into(), home);
    }
    let mut settings = defaults();
    for (key, field) in FIELDS.iter() {
        if let Ok(value) = field.check(stored.get(*key)) {
            settings.insert(key.to_string(), value);
        }
    }
    serde_json::from_value(Value::Object(settings)).expect("checked settings fit")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bad_key_falls_back_alone() {
        let settings = read_settings(Some(&json!({
            "currency": "EUR", "theme": "dark", "timeZone": "Mars/Base",
            "home": { "hidden": ["gone", "home-clock", "home-clock"], "order": "x" }, "tickers": ["wif"],
        })));
        assert_eq!((settings.currency, settings.theme.as_str()), (Currency::Usd, "dark"));
        assert_eq!(settings.time_zone, None);
        assert_eq!(settings.home, HomeLayout { hidden: vec!["home-clock".into()], order: vec![] });
        assert!(settings.weather_auto && !settings.llm.enabled && settings.tickers.is_empty());
        assert_eq!(read_settings(None), read_settings(Some(&json!([]))));
        // Saved before each feature had its own switch.
        let llm = read_settings(Some(&json!({ "llm": { "enabled": true } }))).llm;
        assert!(llm.enabled && llm.expenses && llm.screenshots && llm.reviews);
    }
}
