//! The checklist's tiles on Home.

use futures::FutureExt;
use serde_json::json;

use super::days::{DayView, day_for};
use super::stats::streak_tile;
use super::stats_input::load_streak_input;
use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::{TileContext, TileProvider};
use crate::shared::notes::note_excerpt;

pub const TILES: &[TileProvider] = &[
    TileProvider {
        id: "checklist-greeting",
        load: |deps, ctx| {
            async move {
                let items = today(&deps, &ctx).await?.items;
                let open = items.iter().filter(|item| !item.done).count();
                Ok(json!({ "date": ctx.today, "open": open, "total": items.len() }))
            }
            .boxed()
        },
    },
    TileProvider {
        id: "checklist-today",
        load: |deps, ctx| {
            async move { Ok(json!({ "date": ctx.today, "items": today(&deps, &ctx).await?.items })) }.boxed()
        },
    },
    TileProvider {
        id: "checklist-note",
        load: |deps, ctx| {
            async move {
                let (excerpt, more) = note_excerpt(&today(&deps, &ctx).await?.note);
                Ok(json!({ "date": ctx.today, "excerpt": excerpt, "more": more }))
            }
            .boxed()
        },
    },
    TileProvider {
        id: "checklist-streak",
        load: |deps, ctx| {
            async move {
                let input = load_streak_input(&mut *deps.db.acquire().await?, ctx.scope).await?;
                Ok(json!(streak_tile(&input)))
            }
            .boxed()
        },
    },
];

async fn today(deps: &Deps, ctx: &TileContext) -> Res<DayView> {
    day_for(&mut *deps.db.acquire().await?, ctx.scope, &ctx.today, &ctx.today).await
}
