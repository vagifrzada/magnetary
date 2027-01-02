use chrono::{DateTime, TimeDelta, Utc};
use futures::FutureExt;
use serde::Serialize;
use serde_json::{Value, json};
use sqlx::types::Json;

use super::conditions::condition_of;
use super::config::{WeatherConfig, place_config, weather_config};
use super::jobs::refresh_place;
use super::open_meteo::WeatherReport;
use crate::clock::Zone;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::{TileContext, TileProvider};

pub const NOW: TileProvider = TileProvider { id: "weather-now", load: |deps, ctx| weather_now(deps, ctx).boxed() };

/// A forecast older than this is shown as out of date.
const STALE_AFTER: TimeDelta = TimeDelta::hours(3);

#[derive(Debug, PartialEq, Serialize)]
struct WeatherDay {
    /// `YYYY-MM-DD`.
    date: String,
    kind: &'static str,
    label: &'static str,
    /// Whole degrees Celsius.
    high: i64,
    low: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct WeatherSummary {
    place: String,
    /// Whole degrees Celsius and whole km/h.
    temperature: i64,
    feels_like: i64,
    kind: &'static str,
    label: &'static str,
    is_day: bool,
    wind_kmh: i64,
    /// Percent, 0 to 100.
    humidity: i64,
    high: i64,
    low: i64,
    /// The day's chance of rain in percent, or None when the forecast has none.
    rain_chance: Option<i64>,
    /// Local `HH:MM`.
    sunrise: String,
    sunset: String,
    /// Today first, then the days after it: seven in all from a fresh forecast.
    days: Vec<WeatherDay>,
    /// More than 3 hours since the last refresh worked, so the numbers may be out of date.
    stale: bool,
    /// Whole minutes since the last refresh worked.
    age_minutes: i64,
}

/// The nearest whole number, a half up (JavaScript's `Math.round`).
fn round(n: f64) -> i64 {
    (n + 0.5).floor() as i64
}

type StoredReport = (Json<WeatherReport>, DateTime<Utc>);

async fn read_report(deps: &Deps, place_key: &str) -> Res<Option<StoredReport>> {
    let row = sqlx::query_as("select report, fetched_at from weather_reports where place_key = $1").bind(place_key);
    Ok(row.fetch_optional(&deps.db).await?)
}

/// The forecast for the user's place, else the app's. The app's place is only read (the job refreshes it). A place the
/// user just picked has no forecast yet, so the tile fetches and stores it once; a failure gives none.
async fn weather_now(deps: Deps, ctx: TileContext) -> Res<Value> {
    let picked = ctx.settings.weather.is_some();
    let config = match ctx.settings.weather {
        Some(place) => place_config(place),
        None => weather_config(&deps.env).map_err(ApiError::Other)?,
    };
    let place_key = config.place_key();
    let mut row = read_report(&deps, &place_key).await?;
    if row.is_none() && picked {
        match refresh_place(&deps, &config).await {
            Ok(()) => row = read_report(&deps, &place_key).await?,
            Err(error) => eprintln!("[weather] forecast for {place_key} failed: {error}"),
        }
    }
    let zone = Zone::parse(&config.time_zone)
        .ok_or_else(|| ApiError::other(format!("Invalid time zone specified: {}", config.time_zone)))?;
    let weather =
        row.and_then(|(Json(report), fetched_at)| summary(report, fetched_at, config, zone, deps.clock.now()));
    Ok(json!({ "weather": weather }))
}

/// The forecast shaped for the tile: the days from today on, in the place's own zone. None when the stored
/// forecast no longer reaches today.
fn summary(
    report: WeatherReport,
    fetched_at: DateTime<Utc>,
    config: WeatherConfig,
    zone: Zone,
    now: DateTime<Utc>,
) -> Option<WeatherSummary> {
    let WeatherReport { current, days } = report;
    let today = zone.local(now).format("%Y-%m-%d").to_string();
    let days: Vec<_> = days.into_iter().skip_while(|day| day.date != today).collect();
    let first = days.first()?.clone();
    let age = (now - fetched_at).max(TimeDelta::zero());
    let (kind, label) = condition_of(current.code);
    Some(WeatherSummary {
        place: config.place,
        temperature: round(current.temperature),
        feels_like: round(current.feels_like),
        kind,
        label,
        is_day: current.is_day,
        wind_kmh: round(current.wind_kmh),
        humidity: round(current.humidity),
        high: round(first.high),
        low: round(first.low),
        rain_chance: first.rain_chance.map(round),
        sunrise: first.sunrise,
        sunset: first.sunset,
        days: days
            .into_iter()
            .map(|day| {
                let (kind, label) = condition_of(day.code);
                WeatherDay { date: day.date, kind, label, high: round(day.high), low: round(day.low) }
            })
            .collect(),
        stale: age > STALE_AFTER,
        age_minutes: age.num_minutes(),
    })
}

#[cfg(test)]
mod tests {
    use super::super::open_meteo::tests::baku_report;
    use super::*;
    use crate::config::Env;

    /// The tile of `report`, fetched `age` before noon in Baku on 2026-12-08.
    fn tile(report: WeatherReport, age: TimeDelta) -> Option<Value> {
        let now: DateTime<Utc> = "2026-12-08T08:00:00Z".parse().unwrap();
        let zone = Zone::parse("Asia/Baku").unwrap();
        let shown = summary(report, now - age, weather_config(&Env::default()).unwrap(), zone, now);
        shown.map(|weather| serde_json::to_value(weather).unwrap())
    }

    #[test]
    fn shapes_today_and_the_week_ahead_in_whole_numbers() {
        assert_eq!(
            tile(baku_report(), TimeDelta::seconds(25 * 60 + 30)).unwrap(),
            json!({
                "place": "Baku", "temperature": 11, "feelsLike": 9, "kind": "partly-cloudy", "label": "Partly cloudy",
                "isDay": true, "windKmh": 24, "humidity": 71, "high": 12, "low": 6, "rainChance": 10,
                "sunrise": "07:21", "sunset": "17:12",
                "days": [
                    { "date": "2026-12-08", "kind": "partly-cloudy", "label": "Partly cloudy", "high": 12, "low": 6 },
                    { "date": "2026-12-09", "kind": "rain", "label": "Light rain", "high": 11, "low": 7 },
                    { "date": "2026-12-10", "kind": "cloudy", "label": "Overcast", "high": 10, "low": 6 },
                    { "date": "2026-12-11", "kind": "clear", "label": "Clear sky", "high": 11, "low": 4 },
                    { "date": "2026-12-12", "kind": "clear", "label": "Mostly clear", "high": 12, "low": 5 },
                    { "date": "2026-12-13", "kind": "rain", "label": "Light showers", "high": 9, "low": 6 },
                    { "date": "2026-12-14", "kind": "snow", "label": "Light snow", "high": 2, "low": -1 },
                ],
                "stale": false, "ageMinutes": 25,
            })
        );
        assert_eq!([round(-2.5), round(-0.4), round(2.5)], [-2, 0, 3]);
    }

    #[test]
    fn starts_at_today_and_gives_none_once_the_forecast_ended() {
        let mut earlier = baku_report();
        earlier.days.insert(
            0,
            super::super::open_meteo::WeatherDayReport {
                date: "2026-12-07".into(),
                high: 20.0,
                ..earlier.days[0].clone()
            },
        );
        let shown = tile(earlier, TimeDelta::zero()).unwrap();
        assert_eq!((&shown["high"], &shown["days"][0]["date"]), (&json!(12), &json!("2026-12-08")));

        let mut last_day = baku_report();
        last_day.days.truncate(1);
        last_day.days[0].rain_chance = None;
        last_day.current.code = 1234;
        let shown = tile(last_day.clone(), TimeDelta::zero()).unwrap();
        assert_eq!(
            (&shown["rainChance"], shown["days"].as_array().unwrap().len(), &shown["label"]),
            (&Value::Null, 1, &json!("Cloudy"))
        );

        last_day.days[0].date = "2026-12-07".into();
        assert_eq!(tile(last_day, TimeDelta::zero()), None);
    }

    #[test]
    fn is_stale_past_three_hours_and_never_younger_than_new() {
        let age = |age: TimeDelta| {
            let shown = tile(baku_report(), age).unwrap();
            (shown["stale"].as_bool().unwrap(), shown["ageMinutes"].as_i64().unwrap())
        };
        assert_eq!(age(TimeDelta::hours(3)), (false, 180));
        assert_eq!(age(TimeDelta::minutes(181)), (true, 181));
        assert_eq!(age(TimeDelta::hours(-1)), (false, 0));
    }
}
