use serde::Serialize;
use serde_json::Value;
use uuid::Uuid;

use crate::config::Env;
use crate::db::Conn;
use crate::errors::Res;
use crate::shared::settings::{UserSettings, read_settings};

/// The user's stored settings with every missing or no longer valid key at its default.
pub async fn load_settings(conn: &mut Conn, user_id: Uuid) -> Res<UserSettings> {
    let data: Option<Value> = sqlx::query_scalar("select data from user_settings where user_id = $1")
        .bind(user_id)
        .fetch_optional(conn)
        .await?;
    Ok(read_settings(data.as_ref()))
}

/// Replaces the patch's top-level keys, keeps the rest, and answers the settings as they read now.
pub async fn save_settings(conn: &mut Conn, user_id: Uuid, patch: &Value) -> Res<UserSettings> {
    let data: Value = sqlx::query_scalar(
        "insert into user_settings (user_id, data) values ($1, $2)
         on conflict (user_id) do update set data = user_settings.data || excluded.data, updated_at = now()
         returning data",
    )
    .bind(user_id)
    .bind(patch)
    .fetch_one(conn)
    .await?;
    Ok(read_settings(Some(&data)))
}

/// The zone in effect for settings: the user's, else `APP_TZ`, else Baku.
pub fn effective_time_zone(settings: &UserSettings, env: &Env) -> String {
    settings.time_zone.clone().unwrap_or_else(|| env.app_tz())
}

/// The stored settings, the zone in effect and the app's defaults, so a page can say what "default" means.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub settings: UserSettings,
    pub time_zone: String,
    pub defaults: SettingsDefaults,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDefaults {
    pub time_zone: String,
    pub weather_place: String,
}

pub fn settings_view(settings: UserSettings, env: &Env) -> SettingsView {
    SettingsView {
        time_zone: effective_time_zone(&settings, env),
        defaults: SettingsDefaults {
            time_zone: env.app_tz(),
            weather_place: env.get("WEATHER_PLACE").unwrap_or_else(|| "Baku".to_string()),
        },
        settings,
    }
}
