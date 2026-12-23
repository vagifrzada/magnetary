use futures::FutureExt;
use serde_json::Value;
use sqlx::types::Json;

use super::config::{WeatherConfig, place_config, weather_config};
use super::open_meteo::fetch_forecast;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::JobSpec;
use crate::shared::settings::read_settings;

/// The forecasts are refreshed every 30 minutes and once at start. A failed place keeps its last good forecast.
pub const JOBS: &[JobSpec] = &[JobSpec {
    name: "forecast refresh",
    cron: "*/30 * * * *",
    run: |deps| refresh_forecasts(deps).boxed(),
    at_start: Some(|deps| refresh_forecasts(deps).boxed()),
}];

/// Fetches the place's forecast and files it under the place's key, replacing the one before.
pub async fn refresh_place(deps: &Deps, config: &WeatherConfig) -> Res<()> {
    let report = fetch_forecast(&deps.http, config).await?;
    sqlx::query(
        "insert into weather_reports (place_key, report, fetched_at) values ($1, $2, $3)
         on conflict (place_key) do update set report = excluded.report, fetched_at = excluded.fetched_at",
    )
    .bind(config.place_key())
    .bind(Json(report))
    .bind(deps.clock.now())
    .execute(&deps.db)
    .await?;
    Ok(())
}

/// The app's place, then each place an active user picked, each once.
async fn distinct_places(deps: &Deps) -> Res<Vec<WeatherConfig>> {
    let mut places = vec![weather_config(&deps.env).map_err(ApiError::Other)?];
    let rows: Vec<Value> = sqlx::query_scalar(
        "select s.data from user_settings s join users u on u.id = s.user_id where u.disabled_at is null",
    )
    .fetch_all(&deps.db)
    .await?;
    for config in rows.iter().filter_map(|data| read_settings(Some(data)).weather).map(place_config) {
        if places.iter().all(|known| known.place_key() != config.place_key()) {
            places.push(config);
        }
    }
    Ok(places)
}

/// Refreshes every distinct place. One place's failure is logged and the others go on.
async fn refresh_forecasts(deps: Deps) -> Res<()> {
    for config in distinct_places(&deps).await? {
        if let Err(error) = refresh_place(&deps, &config).await {
            eprintln!("[jobs] weather/forecast refresh failed for {}: {error}", config.place_key());
        }
    }
    Ok(())
}
