//! The weather on Home, from Open-Meteo (free, no key), for the user's city, and the city search.

mod conditions;
mod config;
mod geocoding;
mod jobs;
mod open_meteo;
mod tile;

use std::sync::LazyLock;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::get;
use serde::Deserialize;
use serde_json::json;

use super::ServerModule;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, object, string};
use crate::web::{Query, ok};

pub const MODULE: ServerModule =
    ServerModule { router: Some(router), jobs: jobs::JOBS, tiles: &[tile::NOW], ..ServerModule::new("weather") };

/// `GET /api/weather/places?q=`: a city search through Open-Meteo's geocoding.
static PLACES_QUERY: LazyLock<Schema> = LazyLock::new(|| object([("q", string().trim().min(2).max(100))]));

#[derive(Deserialize)]
struct PlacesQuery {
    q: String,
}

fn router() -> Router<Deps> {
    Router::new().route("/places", get(places))
}

async fn places(State(deps): State<Deps>, query: Query) -> Res<Response> {
    let PlacesQuery { q } = query.parse(&PLACES_QUERY)?;
    let places = geocoding::search_places(&deps.http, &q).await.map_err(|error| {
        eprintln!("[weather] place search failed: {error}");
        ApiError::new(502, "weather_unavailable")
    })?;
    ok(json!({ "places": places }))
}
