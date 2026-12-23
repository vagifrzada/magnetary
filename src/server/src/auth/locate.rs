//! The city of a request's IP address, from ipwho.is (free, HTTPS, no key).

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use chrono::{DateTime, TimeDelta, Utc};
use serde_json::{Value, json};

use crate::deps::{Deps, failure_text};
use crate::schema::{Schema, literal, number, object, string};
use crate::shared::settings::{WeatherPlace, weather_place};

const URL_BASE: &str = "https://ipwho.is/";
const FIELDS: &str = "fields=success,message,city,latitude,longitude,timezone";
const FETCH_TIMEOUT: Duration = Duration::from_secs(5);
const FOUND_TTL: TimeDelta = TimeDelta::hours(6);
const MISSED_TTL: TimeDelta = TimeDelta::minutes(30);

static REPLY: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("success", literal(vec![json!(true)])),
        ("city", string()),
        ("latitude", number()),
        ("longitude", number()),
        ("timezone", object([("id", string())])),
    ])
});

/// A found place is remembered for 6 hours and a miss for 30 minutes, per address, so a page load does not call the
/// service.
#[derive(Default)]
pub struct LocateCache(Mutex<HashMap<String, (Option<WeatherPlace>, DateTime<Utc>)>>);

/// True for an address that means "this machine or this network", which no IP service can place.
fn is_local(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

async fn lookup(deps: &Deps, address: &str) -> Result<WeatherPlace, String> {
    let url = format!("{URL_BASE}{address}?{FIELDS}");
    let response = deps.http.get(&url).timeout(FETCH_TIMEOUT).send().await.map_err(failure_text)?;
    if !response.status().is_success() {
        return Err(format!("ipwho.is answered {}", response.status().as_u16()));
    }
    let body: Value = response.json().await.map_err(failure_text)?;
    let Ok(reply) = REPLY.check(Some(&body)) else {
        return Err(body["message"].as_str().unwrap_or("unexpected reply").to_string());
    };
    let place = json!({
        "name": reply["city"], "latitude": reply["latitude"], "longitude": reply["longitude"],
        "timeZone": reply["timezone"]["id"],
    });
    weather_place().parse(Some(&place)).map_err(|_| "unusable place".to_string())
}

/// With no usable address (none, or a loopback or private one) it asks for the server's own public address, which is
/// the user's connection when the app runs at home. Never fails: a failure is logged once and answers None.
pub async fn locate(deps: &Deps, ip: &str) -> Option<WeatherPlace> {
    let address = ip.parse::<IpAddr>().ok().map(|ip| ip.to_canonical()).filter(|ip| !is_local(ip));
    let address = address.map(|ip| ip.to_string()).unwrap_or_default();
    #[cfg(feature = "test-hooks")]
    let key = crate::test_hooks::own(&address);
    #[cfg(not(feature = "test-hooks"))]
    let key = address.clone();
    let now = deps.clock.now();
    let cached = deps.auth.places.0.lock().expect("no holder panics").get(&key).cloned();
    if let Some((place, until)) = cached
        && until > now
    {
        return place;
    }
    let place = match lookup(deps, &address).await {
        Ok(place) => Some(place),
        Err(error) => {
            let who = if address.is_empty() { "the server address" } else { &address };
            eprintln!("[locate] lookup for {who} failed: {error}");
            None
        }
    };
    let until = now + if place.is_some() { FOUND_TTL } else { MISSED_TTL };
    deps.auth.places.0.lock().expect("no holder panics").insert(key, (place.clone(), until));
    place
}
