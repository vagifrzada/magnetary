use std::sync::LazyLock;
use std::time::Duration;

use serde_json::{Value, json};
use url::Url;

use crate::deps::{Http, failure_text};
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, any, array, number, object, string};
use crate::shared::settings::weather_place;
use crate::shared::text::js_trim;

const SEARCH_URL: &str = "https://geocoding-api.open-meteo.com/v1/search";
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_RESULTS: &str = "8";

/// A reply with no match has no `results` key at all. An item is checked one by one, so a bad one is only skipped.
static REPLY: LazyLock<Schema> = LazyLock::new(|| object([("results", array(any()).optional())]));

static ITEM: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("name", string()),
        ("latitude", number()),
        ("longitude", number()),
        ("timezone", string()),
        ("admin1", string().optional()),
        ("country", string().optional()),
    ])
});

static PLACE: LazyLock<Schema> = LazyLock::new(weather_place);

/// "Baku, Baku City, Azerbaijan": the name, region and country, leaving out a part that repeats an earlier one.
fn label_of(parts: [&Value; 3]) -> String {
    let mut label: Vec<&str> = vec![];
    for part in parts.into_iter().filter_map(Value::as_str).map(js_trim) {
        if !part.is_empty() && !label.iter().any(|used| used.to_lowercase() == part.to_lowercase()) {
            label.push(part);
        }
    }
    label.join(", ")
}

/// Open-Meteo's city search: places to store, each with a `label` that tells same-named ones apart. Fails when the call
/// fails or the reply is not a search reply; an item with a bad zone or coordinates is skipped.
pub async fn search_places(http: &Http, query: &str) -> Res<Vec<Value>> {
    let failed = |error| ApiError::other(failure_text(error));
    let response = http.get(search_url(query).as_str()).timeout(FETCH_TIMEOUT).send().await.map_err(failed)?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        return Err(ApiError::other(format!("geocoding-api.open-meteo.com answered HTTP {status}")));
    }
    read_places(&response.json().await.map_err(failed)?)
        .ok_or_else(|| ApiError::other("geocoding-api.open-meteo.com returned an unexpected reply"))
}

fn search_url(query: &str) -> Url {
    let params = [("name", query), ("count", MAX_RESULTS), ("language", "en"), ("format", "json")];
    Url::parse_with_params(SEARCH_URL, params).expect("the search address is a URL")
}

fn read_places(reply: &Value) -> Option<Vec<Value>> {
    let reply = REPLY.check(Some(reply)).ok()?;
    let items = reply["results"].as_array().into_iter().flatten();
    let places = items.filter_map(|raw| {
        let item = ITEM.check(Some(raw)).ok()?;
        let place = json!({
            "name": item["name"], "latitude": item["latitude"], "longitude": item["longitude"],
            "timeZone": item["timezone"],
        });
        let mut place = PLACE.check(Some(&place)).ok()?;
        place["label"] = json!(label_of([&place["name"], &item["admin1"], &item["country"]]));
        Some(place)
    });
    Some(places.collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Value {
        serde_json::from_str(include_str!("../../../test/fixtures/open-meteo/baku-geocoding.json")).unwrap()
    }

    #[test]
    fn labels_the_places_of_a_real_reply() {
        assert_eq!(
            search_url("New York").as_str(),
            "https://geocoding-api.open-meteo.com/v1/search?name=New+York&count=8&language=en&format=json"
        );
        let places = read_places(&fixture()).unwrap();
        assert_eq!(places.len(), 8);
        assert_eq!(
            places[0],
            json!({
                "name": "Baku", "latitude": 40.37767, "longitude": 49.89201, "timeZone": "Asia/Baku",
                "label": "Baku, Baku City, Azerbaijan",
            })
        );
        assert_eq!(places[1]["label"], "Baku, Bas-Uele, Democratic Republic of Congo");
        let mut twice = fixture();
        twice["results"][0]["name"] = json!("Berlin");
        twice["results"][0]["admin1"] = json!("berlin");
        assert_eq!(read_places(&twice).unwrap()[0]["label"], "Berlin, Azerbaijan");
    }

    #[test]
    fn skips_a_bad_item_and_refuses_a_bad_reply() {
        assert_eq!(read_places(&json!({ "generationtime_ms": 0.2 })), Some(vec![]));
        assert_eq!(read_places(&json!({ "results": "x" })), None);
        let mut reply = fixture();
        reply["results"][0]["timezone"] = json!("Mars/Olympus");
        reply["results"][1]["latitude"] = json!(123);
        reply["results"][2].as_object_mut().unwrap().remove("timezone");
        assert_eq!(read_places(&reply).unwrap().len(), 5);
    }
}
