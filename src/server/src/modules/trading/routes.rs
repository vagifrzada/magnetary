//! /api/trading: the month's calendar, the stats, the reviews, the results, the days' notes, the plan, the balance and
//! the calculator's setups and screenshots.

use axum::Router;
use axum::extract::{Path, Request, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post, put};
use serde::Serialize;
use serde_json::json;

use super::balance::{load_totals, set_balance};
use super::images;
use super::plan::{Plan, load_plan, past_limit, save_plan};
use super::review;
use super::schemas::*;
use super::screenshot;
use super::setups;
use super::stats::{StatsRange, Summary, Week, day_totals, shown_in, stats_view, summary, weeks};
use super::trades::{self, NoteView, TradeView};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::money::public::load_rate_book;
use crate::schema::{iso_date, month};
use crate::scope::Scope;
use crate::shared::dates::add_days;
use crate::shared::money::Currency;
use crate::shared::periods::{PeriodKind, is_period_key, period_end, period_key, period_start, previous_period};
use crate::web::{Body, Query, created, id_param, no_content, ok, read_file};

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/months/{month}", get(read_month))
        .route("/stats", get(read_stats))
        .route("/reviews", get(read_review).post(make_review))
        .route("/trades", post(create))
        .route("/trades/{id}", patch(edit).delete(remove))
        .route("/images/{image}", get(read_image).put(add_image))
        .route("/days/{date}/note", put(note))
        .route("/plan", put(edit_plan))
        .route("/balance", put(edit_balance))
        .route("/setups", get(read_setups).post(add_setup).delete(clear_setups))
        .route("/setups/{id}", delete(remove_setup))
        .route("/screenshots", post(read_screenshot))
}

/// Before the first and after the last day the app takes.
const ALL_TIME: (&str, &str) = ("1900-01-01", "2999-12-31");

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DayView {
    date: String,
    net_minor: i64,
    results: usize,
    /// The most to lose that day, in USD.
    loss_limit_minor: Option<i64>,
    over_limit: bool,
}

#[derive(Serialize)]
struct Target {
    minor: i64,
    reached: f64,
}

/// As of today, whichever month was asked for.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BalanceView {
    usd_minor: Option<i64>,
    minor: Option<i64>,
    week_minor: i64,
    month_minor: i64,
    year_minor: i64,
    /// In USD: what the results before today came to, so the plan can work out the balance today opened with.
    usd_before_today_minor: i64,
}

/// The daily loss limit today, and what is left of it after today's results.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RiskView {
    limit_minor: i64,
    left_minor: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MonthView {
    month: String,
    currency: Currency,
    summary: Summary,
    return_rate: Option<f64>,
    target: Option<Target>,
    days: Vec<DayView>,
    weeks: Vec<Week>,
    trades: Vec<TradeView>,
    notes: Vec<NoteView>,
    plan: Plan,
    balance: BalanceView,
    risk: Option<RiskView>,
    coins: Vec<String>,
}

/// What every result dated before `from` came to.
async fn net_before(conn: &mut Conn, scope: Scope, from: &str) -> Res<i64> {
    Ok(trades::net_between(conn, scope, ALL_TIME.0, &add_days(from, -1)).await?.unwrap_or(0))
}

async fn read_month(State(deps): State<Deps>, scope: Scope, Path(key): Path<String>, query: Query) -> Res<Response> {
    let key: String = month().parse(Some(&json!(key)))?;
    let MonthQuery { currency } = query.parse(&MONTH_QUERY)?;
    let (from, to) = (period_start(PeriodKind::Month, &key), period_end(PeriodKind::Month, &key));
    let conn = &mut *deps.db.acquire().await?;
    let rows = trades::trades_between(conn, scope, &from, &to).await?;
    let notes = trades::notes_between(conn, scope, &from, &to).await?;
    let coins = trades::usual_coins(conn, scope).await?;
    let plan = load_plan(conn, scope).await?;
    let made = load_totals(conn, scope).await?;
    let balance = made.balance(&plan);
    let before = net_before(conn, scope, &from).await?;
    let rates = load_rate_book(conn).await?;
    let today = scope.today();
    let show = shown_in(&rates, currency, &today);

    let totals = day_totals(&rows);
    let limits = plan.loss_limits(before, &totals);
    let limit = plan.loss_limit(made.before_today);
    let net: i64 = totals.iter().map(|day| day.net).sum();
    let share_of = |whole: i64| net as f64 / whole as f64;
    ok(MonthView {
        currency,
        summary: summary(&rows, &show)?,
        return_rate: plan.capital_minor.map(share_of),
        target: plan
            .month_target_minor
            .map(|target| Ok::<_, ApiError>(Target { minor: show(target)?, reached: share_of(target) }))
            .transpose()?,
        days: totals
            .iter()
            .zip(limits)
            .map(|(day, limit)| {
                Ok(DayView {
                    date: day.date.clone(),
                    net_minor: show(day.net)?,
                    results: day.results,
                    loss_limit_minor: limit,
                    over_limit: past_limit(day.net, limit),
                })
            })
            .collect::<Res<_>>()?,
        weeks: weeks(&key, &totals, &show)?,
        trades: rows.into_iter().map(TradeView::from).collect(),
        notes,
        balance: BalanceView {
            usd_minor: balance,
            minor: balance.map(&show).transpose()?,
            week_minor: show(made.week)?,
            month_minor: show(made.month)?,
            year_minor: show(made.year)?,
            usd_before_today_minor: made.before_today,
        },
        risk: limit
            .map(|limit| {
                let left = (limit + made.today()).max(0);
                Ok::<_, ApiError>(RiskView { limit_minor: show(limit)?, left_minor: show(left)? })
            })
            .transpose()?,
        plan: Plan { day_loss_limit_minor: limit, ..plan },
        coins,
        month: key,
    })
}

async fn read_stats(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let StatsQuery { kind, period, currency } = query.parse(&STATS_QUERY)?;
    let today = scope.today();
    let of_kind = match kind {
        StatsKind::Month => Some((PeriodKind::Month, "Use a month like 2026-12.")),
        StatsKind::Year => Some((PeriodKind::Year, "Use a year like 2026.")),
        StatsKind::All => None,
    };
    let conn = &mut *deps.db.acquire().await?;
    let (period, rows, previous, earlier) = match of_kind {
        None => (None, trades::trades_between(conn, scope, ALL_TIME.0, ALL_TIME.1).await?, None, 0),
        Some((of, message)) => {
            let key = period.unwrap_or_else(|| period_key(of, &today));
            if !is_period_key(of, &key) {
                return Err(ApiError::with(400, "validation", json!([{ "path": ["period"], "message": message }])));
            }
            let rows = trades::trades_between(conn, scope, &period_start(of, &key), &period_end(of, &key)).await?;
            let before = previous_period(of, &key);
            let net = trades::net_between(conn, scope, &period_start(of, &before), &period_end(of, &before)).await?;
            let earlier = net_before(conn, scope, &period_start(of, &key)).await?;
            (Some(key), rows, net, earlier)
        }
    };
    let plan = load_plan(conn, scope).await?;
    let rates = load_rate_book(conn).await?;
    let show = shown_in(&rates, currency, &today);
    let range = StatsRange { kind, period, today: today.clone(), previous, before: earlier };
    ok(stats_view(&rows, range, &plan, currency, &show)?)
}

async fn read_review(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    ok(review::read_review(&deps, scope, query.parse(&REVIEW_QUERY)?).await?)
}

async fn make_review(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    ok(review::make_review(&deps, scope, query.parse(&REVIEW_QUERY)?).await?)
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let trade = body.parse(&TRADE_CREATE)?;
    let (view, new) = trades::create_trade(&mut *deps.db.acquire().await?, scope, trade).await?;
    created(view, new)
}

async fn edit(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let patch: TradePatch = body.parse(&TRADE_PATCH)?;
    if patch == TradePatch::default() {
        return Err(ApiError::with(400, "validation", "Send at least one field."));
    }
    let (view, dropped) = trades::patch_trade(&mut *deps.db.acquire().await?, scope, id, patch).await?;
    images::clear_now(&deps, scope, &dropped).await;
    ok(view)
}

async fn remove(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let dropped = trades::delete_trade(&mut *deps.db.acquire().await?, scope, id_param(&id)?).await?;
    images::clear_now(&deps, scope, &dropped).await;
    no_content()
}

/// The body is the file itself. Sending it again under the same id changes nothing.
async fn add_image(
    State(deps): State<Deps>,
    scope: Scope,
    Path(image): Path<String>,
    request: Request,
) -> Res<Response> {
    let image = id_param(&image)?;
    let file = read_file(request, images::MAX_IMAGE_BYTES, "image_too_large").await?;
    let new = images::add_image(&deps, scope, image, file).await?;
    created(json!({ "id": image }), new)
}

async fn read_image(State(deps): State<Deps>, scope: Scope, Path(image): Path<String>) -> Res<Response> {
    let (kind, file) = images::read_image(&deps, scope, id_param(&image)?).await?;
    let headers = [
        (header::CONTENT_TYPE, kind.as_str()),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        // A browser two people share keeps no copy; the page holds on to what it shows.
        (header::CACHE_CONTROL, "private, no-store"),
    ];
    Ok((headers, file).into_response())
}

async fn note(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>, body: Body) -> Res<Response> {
    let date: String = iso_date().parse(Some(&json!(date)))?;
    let TradingNote { body } = body.parse(&TRADING_NOTE)?;
    trades::save_note(&mut *deps.db.acquire().await?, scope, &date, &body).await?;
    no_content()
}

async fn edit_plan(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let plan = body.parse(&PLAN_BODY)?;
    save_plan(&mut *deps.db.acquire().await?, scope, plan).await?;
    no_content()
}

async fn edit_balance(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let BalanceBody { balance } = body.parse(&BALANCE_BODY)?;
    set_balance(&mut *deps.db.acquire().await?, scope, &balance).await?;
    no_content()
}

async fn read_setups(State(deps): State<Deps>, scope: Scope) -> Res<Response> {
    ok(setups::list_setups(&mut *deps.db.acquire().await?, scope).await?)
}

async fn add_setup(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let setup = body.parse(&SETUP_CREATE)?;
    let (view, new) = setups::create_setup(&mut *deps.db.acquire().await?, scope, setup).await?;
    created(view, new)
}

async fn remove_setup(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    setups::delete_setup(&mut *deps.db.acquire().await?, scope, id_param(&id)?).await?;
    no_content()
}

async fn clear_setups(State(deps): State<Deps>, scope: Scope) -> Res<Response> {
    setups::clear_setups(&mut *deps.db.acquire().await?, scope).await?;
    no_content()
}

/// The body is the picture itself; it is read and let go, never stored.
async fn read_screenshot(State(deps): State<Deps>, scope: Scope, request: Request) -> Res<Response> {
    let file = read_file(request, images::MAX_IMAGE_BYTES, "image_too_large").await?;
    ok(screenshot::read_position(&deps, scope, &file).await?)
}
