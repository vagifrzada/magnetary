use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use super::settings::{SettingsView, load_settings, settings_view};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::Res;

#[derive(Serialize, FromRow)]
pub struct MeUser {
    id: Uuid,
    email: String,
    name: String,
    role: String,
}

/// Whether this server has a model (`LLM_PROVIDER`) and whether it hears audio, so the web knows what to show.
#[derive(Serialize)]
pub struct MeLlm {
    available: bool,
    audio: bool,
}

#[derive(Serialize)]
pub struct MeView {
    user: MeUser,
    llm: MeLlm,
    #[serde(flatten)]
    settings: SettingsView,
}

/// What `/api/auth/me` and `PATCH /api/account/profile` answer: the user, their settings and what the assistant can do.
pub async fn load_me(conn: &mut Conn, deps: &Deps, user_id: Uuid) -> Res<MeView> {
    let user = sqlx::query_as("select id, email, name, role from users where id = $1")
        .bind(user_id)
        .fetch_one(&mut *conn)
        .await?;
    Ok(MeView {
        user,
        llm: MeLlm { available: deps.llm.is_some(), audio: deps.llm.as_ref().is_some_and(|llm| llm.audio()) },
        settings: settings_view(load_settings(conn, user_id).await?, &deps.env),
    })
}
