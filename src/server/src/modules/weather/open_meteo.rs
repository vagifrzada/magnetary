use std::sync::LazyLock;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use url::Url;

use super::config::{WeatherConfig, js_text};
use crate::deps::{Http, failure_text};
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, array, literal, number, object, string};

const FORECAST_URL: &str = "https://api.open-meteo.com/v1/forecast";
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
/// Today and the six days after it, so the week ahead always covers the rest of this one.
const FORECAST_DAYS: i64 = 7;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherDayReport {
    /// The place's date, `YYYY-MM-DD`.
    pub date: String,
    /// A WMO weather code.
    pub code: i64,
    pub high: f64,
    pub low: f64,
    /// Percent, or None when Open-Meteo has no figure.
    pub rain_chance: Option<f64>,
    /// Local `HH:MM`.
    pub sunrise: String,
    pub sunset: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherNow {
    pub temperature: f64,
    pub feels_like: f64,
    pub code: i64,
    pub is_day: bool,
    pub wind_kmh: f64,
    pub humidity: f64,
}

/// What the tile needs of a forecast, in °C and km/h, as it is stored.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WeatherReport {
    pub current: WeatherNow,
    /// Today first, then the days after it.
    pub days: Vec<WeatherDayReport>,
}

/// Only the fields the tile reads; the reply's other fields are ignored.
static REPLY: LazyLock<Schema> = LazyLock::new(|| {
    let temperature = || number().min(-100).max(80);
    let percent = || number().min(0).max(100);
    let days = |item: Schema| array(item).min(FORECAST_DAYS).max(FORECAST_DAYS);
    let local_time = || string().regex(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$", "");
    object([
        (
            "current",
            object([
                ("temperature_2m", temperature()),
                ("apparent_temperature", temperature()),
                ("weather_code", number().int()),
                ("wind_speed_10m", number().min(0).max(500)),
                ("relative_humidity_2m", percent()),
                ("is_day", literal(vec![json!(0), json!(1)])),
            ]),
        ),
        (
            "daily",
            object([
                ("time", days(string().regex(r"^\d{4}-\d{2}-\d{2}$", ""))),
                ("weather_code", days(number().int())),
                ("temperature_2m_max", days(temperature())),
                ("temperature_2m_min", days(temperature())),
                ("precipitation_probability_max", days(percent().nullable())),
                ("sunrise", days(local_time())),
                ("sunset", days(local_time())),
            ]),
        ),
    ])
});

#[derive(Deserialize)]
struct Reply {
    current: ReplyNow,
    daily: ReplyDays,
}

#[derive(Deserialize)]
struct ReplyNow {
    temperature_2m: f64,
    apparent_temperature: f64,
    weather_code: i64,
    wind_speed_10m: f64,
    relative_humidity_2m: f64,
    is_day: f64,
}

#[derive(Deserialize)]
struct ReplyDays {
    time: Vec<String>,
    weather_code: Vec<i64>,
    temperature_2m_max: Vec<f64>,
    temperature_2m_min: Vec<f64>,
    precipitation_probability_max: Vec<Option<f64>>,
    sunrise: Vec<String>,
    sunset: Vec<String>,
}

fn forecast_url(config: &WeatherConfig) -> Url {
    let params = [
        ("latitude", js_text(config.latitude)),
        ("longitude", js_text(config.longitude)),
        (
            "current",
            "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day".to_string(),
        ),
        (
            "daily",
            "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset"
                .to_string(),
        ),
        ("temperature_unit", "celsius".to_string()),
        ("wind_speed_unit", "kmh".to_string()),
        ("timezone", config.time_zone.clone()),
        ("forecast_days", FORECAST_DAYS.to_string()),
    ];
    Url::parse_with_params(FORECAST_URL, params).expect("the forecast address is a URL")
}

/// Open-Meteo's forecast for the place. Fails when the call fails or the reply is not the shape the tile needs.
pub async fn fetch_forecast(http: &Http, config: &WeatherConfig) -> Res<WeatherReport> {
    let failed = |error| ApiError::other(failure_text(error));
    let response = http.get(forecast_url(config).as_str()).timeout(FETCH_TIMEOUT).send().await.map_err(failed)?;
    if !response.status().is_success() {
        return Err(ApiError::other(format!("open-meteo.com answered HTTP {}", response.status().as_u16())));
    }
    read_forecast(&response.json().await.map_err(failed)?)
        .ok_or_else(|| ApiError::other("open-meteo.com returned an unexpected reply"))
}

fn read_forecast(reply: &Value) -> Option<WeatherReport> {
    let Reply { current, daily } = REPLY.parse(Some(reply)).ok()?;
    // Each list has an entry per day and each time its 16 characters: the schema checked them.
    let clock = |time: &str| time[11..].to_string();
    let days = (0..daily.time.len()).map(|i| WeatherDayReport {
        date: daily.time[i].clone(),
        code: daily.weather_code[i],
        high: daily.temperature_2m_max[i],
        low: daily.temperature_2m_min[i],
        rain_chance: daily.precipitation_probability_max[i],
        sunrise: clock(&daily.sunrise[i]),
        sunset: clock(&daily.sunset[i]),
    });
    Some(WeatherReport {
        current: WeatherNow {
            temperature: current.temperature_2m,
            feels_like: current.apparent_temperature,
            code: current.weather_code,
            is_day: current.is_day == 1.0,
            wind_kmh: current.wind_speed_10m,
            humidity: current.relative_humidity_2m,
        },
        days: days.collect(),
    })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::config::Env;
    use crate::modules::weather::config::weather_config;

    fn fixture() -> Value {
        serde_json::from_str(include_str!("../../../test/fixtures/open-meteo/baku-forecast.json")).unwrap()
    }

    /// What the fixture reduces to: Baku from 2026-12-08.
    pub fn baku_report() -> WeatherReport {
        read_forecast(&fixture()).unwrap()
    }

    #[test]
    fn reduces_a_real_reply_to_what_the_tile_reads() {
        assert_eq!(
            serde_json::to_value(baku_report()).unwrap(),
            json!({
                "current": { "temperature": 11.4, "feelsLike": 8.6, "code": 2, "isDay": true, "windKmh": 23.7, "humidity": 71.0 },
                "days": [
                    { "date": "2026-12-08", "code": 2, "high": 12.3, "low": 6.2, "rainChance": 10.0, "sunrise": "07:21", "sunset": "17:12" },
                    { "date": "2026-12-09", "code": 61, "high": 10.8, "low": 7.4, "rainChance": 65.0, "sunrise": "07:22", "sunset": "17:12" },
                    { "date": "2026-12-10", "code": 3, "high": 9.5, "low": 5.9, "rainChance": null, "sunrise": "07:23", "sunset": "17:12" },
                    { "date": "2026-12-11", "code": 0, "high": 11.1, "low": 4.4, "rainChance": 0.0, "sunrise": "07:24", "sunset": "17:13" },
                    { "date": "2026-12-12", "code": 1, "high": 12.0, "low": 5.1, "rainChance": 5.0, "sunrise": "07:25", "sunset": "17:13" },
                    { "date": "2026-12-13", "code": 80, "high": 9.2, "low": 6.3, "rainChance": 70.0, "sunrise": "07:26", "sunset": "17:13" },
                    { "date": "2026-12-14", "code": 71, "high": 2.4, "low": -1.2, "rainChance": 55.0, "sunrise": "07:26", "sunset": "17:13" },
                ],
            })
        );
        let url = forecast_url(&weather_config(&Env::default()).unwrap());
        assert!(url.as_str().starts_with("https://api.open-meteo.com/v1/forecast?latitude=40.4093&longitude=49.8671&"));
        assert!(url.as_str().ends_with("&timezone=Asia%2FBaku&forecast_days=7"));
    }

    #[test]
    fn refuses_a_reply_of_another_shape() {
        let breaks: [fn(&mut Value); 9] = [
            |body| drop(body.as_object_mut().unwrap().remove("current")),
            |body| body["current"]["temperature_2m"] = json!(300),
            |body| body["current"]["relative_humidity_2m"] = json!(140),
            |body| body["current"]["is_day"] = json!(2),
            |body| drop(body["daily"]["time"].as_array_mut().unwrap().pop()),
            |body| drop(body["daily"]["weather_code"].as_array_mut().unwrap().pop()),
            |body| body["daily"]["sunrise"][0] = json!("07:21"),
            |body| body["daily"]["time"][1] = json!("tomorrow"),
            |body| body["daily"]["precipitation_probability_max"][0] = json!(101),
        ];
        for (at, break_it) in breaks.iter().enumerate() {
            let mut body = fixture();
            break_it(&mut body);
            assert!(read_forecast(&body).is_none(), "break {at}");
        }
        assert!(read_forecast(&json!({ "error": true, "reason": "Latitude must be in range." })).is_none());
    }
}
