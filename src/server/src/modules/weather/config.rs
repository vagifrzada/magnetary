use serde_json::json;

use crate::config::Env;
use crate::schema::js_number;
use crate::shared::settings::WeatherPlace;
use crate::shared::text::js_trim;

#[derive(Clone, Debug, PartialEq)]
pub struct WeatherConfig {
    pub latitude: f64,
    pub longitude: f64,
    /// The name the tile shows.
    pub place: String,
    /// Open-Meteo's `timezone`: the place's own zone, so its days are the place's days (the app's for the default).
    pub time_zone: String,
}

impl WeatherConfig {
    /// What a stored forecast is filed under, so a changed place never shows another place's weather.
    pub fn place_key(&self) -> String {
        format!("{},{}", js_text(self.latitude), js_text(self.longitude))
    }
}

/// A coordinate as JavaScript writes it, which the stored keys follow: `40`, `-0.5`, `1e-7`.
pub fn js_text(n: f64) -> String {
    if n == 0.0 {
        "0".to_string()
    } else if n.abs() < 1e-6 {
        format!("{n:e}")
    } else {
        n.to_string()
    }
}

fn coordinate(env: &Env, name: &str, fallback: f64, limit: f64) -> Result<f64, String> {
    let raw = env.get(name).unwrap_or_default();
    if js_trim(&raw).is_empty() {
        return Ok(fallback);
    }
    js_number(Some(&json!(raw)))
        .filter(|value| value.abs() <= limit)
        .ok_or_else(|| format!("{name} must be a number from -{limit} to {limit}."))
}

/// The place the weather is for (Baku unless `WEATHER_*` say otherwise) and the app's time zone. Fails on a bad number.
pub fn weather_config(env: &Env) -> Result<WeatherConfig, String> {
    let place = env.get("WEATHER_PLACE").unwrap_or_default();
    Ok(WeatherConfig {
        latitude: coordinate(env, "WEATHER_LATITUDE", 40.4093, 90.0)?,
        longitude: coordinate(env, "WEATHER_LONGITUDE", 49.8671, 180.0)?,
        place: Some(js_trim(&place)).filter(|place| !place.is_empty()).unwrap_or("Baku").to_string(),
        time_zone: env.app_tz(),
    })
}

/// The forecast settings of a place a user picked: its key is built the same way as the default place's.
pub fn place_config(place: WeatherPlace) -> WeatherConfig {
    WeatherConfig {
        latitude: place.latitude,
        longitude: place.longitude,
        place: place.name,
        time_zone: place.time_zone,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_to_baku_and_refuses_a_bad_coordinate() {
        let baku = weather_config(&Env::default()).unwrap();
        assert_eq!((baku.place.as_str(), baku.time_zone.as_str()), ("Baku", "Asia/Baku"));
        assert_eq!(baku.place_key(), "40.4093,49.8671");
        let blank = Env::from_pairs([("WEATHER_LATITUDE", ""), ("WEATHER_LONGITUDE", "  "), ("WEATHER_PLACE", " ")]);
        assert_eq!(weather_config(&blank).unwrap(), baku);

        let tbilisi = weather_config(&Env::from_pairs([
            ("WEATHER_LATITUDE", "-90"),
            ("WEATHER_LONGITUDE", " 44.80 "),
            ("WEATHER_PLACE", " Tbilisi "),
            ("APP_TZ", "Asia/Tbilisi"),
        ]));
        let tbilisi = tbilisi.unwrap();
        assert_eq!((tbilisi.place.as_str(), tbilisi.time_zone.as_str()), ("Tbilisi", "Asia/Tbilisi"));
        assert_eq!(tbilisi.place_key(), "-90,44.8");

        let failure = |name, value| weather_config(&Env::from_pairs([(name, value)])).unwrap_err();
        for bad in ["91", "-90.5", "north", "Infinity"] {
            assert_eq!(failure("WEATHER_LATITUDE", bad), "WEATHER_LATITUDE must be a number from -90 to 90.");
        }
        assert_eq!(failure("WEATHER_LONGITUDE", "181"), "WEATHER_LONGITUDE must be a number from -180 to 180.");
    }

    #[test]
    fn coordinates_read_as_javascript_writes_them() {
        let shown = [40.0, -0.0, 1.5e-7, -13.405, 0.000001].map(js_text);
        assert_eq!(shown, ["40", "0", "1.5e-7", "-13.405", "0.000001"]);
    }
}
