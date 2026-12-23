//! A quote a day on Home, from ZenQuotes. No router: the tile reads what the jobs stored.

mod zenquotes;

use futures::FutureExt;
use serde_json::{Value, json};

use super::{JobSpec, ServerModule, TileContext, TileProvider};
use crate::deps::Deps;
use crate::errors::Res;

pub const MODULE: ServerModule = ServerModule { jobs: JOBS, tiles: &[TODAY_TILE], ..ServerModule::new("quotes") };

/// The quote is fetched at 00:05 and once at start when today has no row. The retry runs every 30 minutes and is a
/// cheap no-op once today has its quote.
const JOBS: &[JobSpec] = &[
    JobSpec {
        name: "quote fetch",
        cron: "5 0 * * *",
        run: |deps| fetch_todays_quote(deps).boxed(),
        at_start: Some(|deps| fetch_if_missing(deps).boxed()),
    },
    JobSpec { name: "quote retry", cron: "*/30 * * * *", run: |deps| fetch_if_missing(deps).boxed(), at_start: None },
];

const TODAY_TILE: TileProvider = TileProvider { id: "quotes-today", load: |deps, ctx| today_tile(deps, ctx).boxed() };

async fn fetch_todays_quote(deps: Deps) -> Res<()> {
    let day = deps.clock.today();
    let quote = zenquotes::fetch_quote_of_the_day(&deps.http).await?;
    sqlx::query("insert into daily_quotes (day, text, author) values ($1::date, $2, $3) on conflict (day) do nothing")
        .bind(&day)
        .bind(quote.text)
        .bind(quote.author)
        .execute(&deps.db)
        .await?;
    println!("[jobs] quote for {day} stored");
    Ok(())
}

/// Calls ZenQuotes only while today has no row, so a day costs a handful of calls at most.
async fn fetch_if_missing(deps: Deps) -> Res<()> {
    let stored: bool = sqlx::query_scalar("select exists (select from daily_quotes where day = $1::date)")
        .bind(deps.clock.today())
        .fetch_one(&deps.db)
        .await?;
    if stored { Ok(()) } else { fetch_todays_quote(deps).await }
}

/// Today's quote from the database, else the most recent one (yesterday's while today's is on its way), else none.
/// It never calls ZenQuotes: the jobs do.
async fn today_tile(deps: Deps, ctx: TileContext) -> Res<Value> {
    let row: Option<(String, String)> =
        sqlx::query_as("select text, author from daily_quotes where day <= $1::date order by day desc limit 1")
            .bind(&ctx.today)
            .fetch_optional(&deps.db)
            .await?;
    Ok(json!({ "quote": row.map(|(text, author)| json!({ "text": text, "author": author })) }))
}
