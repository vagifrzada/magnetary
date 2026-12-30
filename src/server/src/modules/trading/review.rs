//! What a period's results and notes say: what works, what costs money and why. The model reads and explains; every
//! figure is worked out here, from the results each point names. The last review of a period is kept.

use std::collections::BTreeMap;
use std::sync::LazyLock;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::FromRow;
use sqlx::types::Json;
use uuid::Uuid;

use super::assistant::TRADING;
use super::schemas::ReviewQuery;
use super::stats::{Show, Summary, shown_in, summary};
use super::trades::{NoteView, TradeRow, notes_between, trades_between};
use crate::auth::settings::load_settings;
use crate::clock::iso;
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::llm::{ExtractRequest, LlmPart};
use crate::modules::llm::public::{Feature, scoped_llm};
use crate::modules::money::public::load_rate_book;
use crate::schema::{Schema, array, number, object, string};
use crate::scope::Scope;
use crate::shared::dates::date;
use crate::shared::money::{Currency, from_minor};
use crate::shared::periods::{PeriodKind, is_period_key, period_end, period_start};
use crate::shared::text::{js_prefix, js_trim};

/// The model reads at most this many results of a period, the latest; the figures count all of them.
const MOST_RESULTS: usize = 500;
/// Fewer results than this are too few to call anything a pattern.
const FEW_RESULTS: usize = 20;
const DAY_NOTE_MAX: usize = 1000;
const MAX_POINTS: usize = 4;
const MAX_RULES: usize = 3;

static ANSWER: LazyLock<Schema> = LazyLock::new(|| {
    let points = || {
        array(object([("title", string()), ("detail", string()), ("reason", string()), ("trades", array(number()))]))
    };
    object([("headline", string()), ("working", points()), ("losing", points()), ("rules", array(string()))])
});

#[derive(Deserialize)]
struct Answer {
    headline: String,
    working: Vec<AnswerPoint>,
    losing: Vec<AnswerPoint>,
    rules: Vec<String>,
}

#[derive(Deserialize)]
struct AnswerPoint {
    title: String,
    detail: String,
    reason: String,
    /// The numbers the results were sent under.
    trades: Vec<f64>,
}

/// A review as it is stored. It holds no amounts: those are worked out again when it is read.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct Review {
    headline: String,
    working: Vec<Point>,
    losing: Vec<Point>,
    rules: Vec<String>,
    /// How many results the model read.
    results: usize,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct Point {
    title: String,
    detail: String,
    reason: String,
    trades: Vec<Uuid>,
}

#[derive(FromRow)]
struct ReviewRow {
    body: Json<Review>,
    basis: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewView {
    kind: PeriodKind,
    period: String,
    currency: Currency,
    summary: Summary,
    review: Option<ReviewBody>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewBody {
    created_at: String,
    /// The results, the notes or the language changed since.
    outdated: bool,
    results: usize,
    headline: String,
    working: Vec<PointView>,
    losing: Vec<PointView>,
    rules: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PointView {
    title: String,
    detail: String,
    reason: String,
    /// What its trades came to, in the display currency.
    net_minor: i64,
    trades: Vec<PointTrade>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PointTrade {
    id: Uuid,
    date: String,
    symbol: Option<String>,
    side: Option<String>,
    /// In USD cents, like every single trade.
    net_minor: i64,
}

/// A period's results and notes, with the text the model gets and its hash.
struct Material {
    rows: Vec<TradeRow>,
    sent: String,
    basis: String,
    language: &'static str,
}

impl Material {
    /// The results the model reads, the latest ones.
    fn read(&self) -> &[TradeRow] {
        latest(&self.rows)
    }
}

fn latest(rows: &[TradeRow]) -> &[TradeRow] {
    &rows[rows.len().saturating_sub(MOST_RESULTS)..]
}

/// The totals by one thing, so the model never adds anything up.
fn totals(rows: &[TradeRow], key: impl Fn(&TradeRow) -> Option<String>) -> Value {
    let mut found: BTreeMap<String, (i64, usize, usize)> = BTreeMap::new();
    for row in rows {
        if let Some(name) = key(row) {
            let (net, won, lost) = found.entry(name).or_default();
            *net += row.net();
            *won += usize::from(row.net() > 0);
            *lost += usize::from(row.net() < 0);
        }
    }
    found
        .into_iter()
        .map(|(name, (net, won, lost))| (name, json!({ "net": from_minor(net), "won": won, "lost": lost })))
        .collect::<serde_json::Map<_, _>>()
        .into()
}

fn weekday(day: &str) -> String {
    date(day).format("%A").to_string()
}

/// What the model reads: the totals, every result under a number, and the days' notes.
fn material_text(rows: &[TradeRow], notes: &[NoteView]) -> String {
    let results: Vec<Value> = latest(rows)
        .iter()
        .enumerate()
        .map(|(index, row)| {
            json!({
                "number": index + 1,
                "date": row.date,
                "weekday": weekday(&row.date),
                "coin": row.symbol,
                "side": row.side,
                "leverage": row.leverage,
                "net": from_minor(row.net()),
                "note": row.note,
            })
        })
        .collect();
    let notes: Vec<Value> =
        notes.iter().map(|note| json!({ "date": note.date, "note": js_prefix(&note.body, DAY_NOTE_MAX) })).collect();
    json!({
        "totals": {
            "all": totals(rows, |_| Some("net".to_string())),
            "byCoin": totals(rows, |row| row.symbol.clone()),
            "bySide": totals(rows, |row| row.side.clone()),
            "byWeekday": totals(rows, |row| Some(weekday(&row.date))),
        },
        "results": results,
        "dayNotes": notes,
    })
    .to_string()
}

fn system_prompt(kind: PeriodKind, results: usize, language: &str) -> String {
    let sample = if results < FEW_RESULTS {
        format!("There are only {results} results: call what you see an early sign, never a proven pattern.")
    } else {
        String::new()
    };
    let task = [
        &format!("Review one {} of the person's trading from their own journal.", kind.name()),
        "You get JSON: totals already added up, the results with the note the person wrote on each, and notes on whole \
         days. net is in USD after fees. coin is the market that was traded, which can also be a metal or a commodity \
         (XAU is gold, XAG silver); a null coin is a whole day's result. The notes are what they saw and did.",
        "Find what repeats: how they enter and exit, waiting for confirmation or not, trading with or against the \
         trend, where the stop was, leverage, emotions, markets, sides, weekdays, size of wins against losses. Judge the \
         process, not only the result: a win they call lucky is a warning, and a loss taken by the rules can be fine.",
        "Use what you know of these markets and of technical analysis to explain why something works or fails, but only \
         where a note or a result supports it.",
        "Answer with:",
        "- headline: one or two sentences with the most useful thing they should know.",
        "- working: up to 4 things in how they trade (never how they keep notes) that go well. losing: up to 4 mistakes \
         that cost money, or that a lucky win hid. The most important first; fewer is better than weak ones, and an \
         empty list is fine.",
        "- Each has a short title (at most 6 words), detail (what happens, in one or two sentences), reason (why it may \
         happen, one sentence; the app writes \"Likely why:\" before it, so don't start with likely or because) and \
         trades: the numbers of the results it comes from. For a day note, use that day's results. Leave out anything \
         no result shows.",
        "- rules: up to 3 short, concrete rules for the next trades, each one checkable before entering or closing.",
        "Don't write amounts of money, percentages, counts or result numbers in the text, and don't rank results \
         (\"your best win\"): the app shows the figures. Don't predict prices or name markets to buy or sell.",
        &sample,
    ]
    .iter()
    .filter(|line| !line.is_empty())
    .map(|line| line.to_string())
    .collect::<Vec<_>>()
    .join("\n");
    TRADING.prompt(&task, language)
}

fn short(text: &str, most: usize) -> String {
    js_prefix(js_trim(text), most).to_string()
}

/// The review to keep: only points that name results the model was given, and texts of a sane length.
fn clean(answer: Answer, read: &[TradeRow]) -> Review {
    let points = |points: Vec<AnswerPoint>| -> Vec<Point> {
        points
            .into_iter()
            .filter_map(|point| {
                let mut trades: Vec<Uuid> = vec![];
                for number in point.trades {
                    let row = (number >= 1.0).then(|| read.get(number as usize - 1)).flatten();
                    if let Some(row) = row.filter(|row| !trades.contains(&row.id)) {
                        trades.push(row.id);
                    }
                }
                let title = short(&point.title, 80);
                (!trades.is_empty() && !title.is_empty()).then(|| Point {
                    title,
                    detail: short(&point.detail, 500),
                    reason: short(&point.reason, 300),
                    trades,
                })
            })
            .take(MAX_POINTS)
            .collect()
    };
    Review {
        headline: short(&answer.headline, 500),
        working: points(answer.working),
        losing: points(answer.losing),
        rules: answer
            .rules
            .iter()
            .map(|rule| short(rule, 200))
            .filter(|rule| !rule.is_empty())
            .take(MAX_RULES)
            .collect(),
        results: read.len(),
    }
}

async fn load_material(conn: &mut Conn, scope: Scope, kind: PeriodKind, period: &str) -> Res<Material> {
    if !is_period_key(kind, period) {
        let issues = json!([{ "path": ["period"], "message": format!("Not a {}.", kind.name()) }]);
        return Err(ApiError::with(400, "validation", issues));
    }
    let (from, to) = (period_start(kind, period), period_end(kind, period));
    let rows = trades_between(conn, scope, &from, &to).await?;
    let notes = notes_between(conn, scope, &from, &to).await?;
    let settings = load_settings(conn, scope.user_id).await?;
    let language = if settings.locale == "az" { "Azerbaijani" } else { "English" };
    let sent = material_text(&rows, &notes);
    let hash = Sha256::digest(format!("{language}\n{sent}"));
    let basis = hash.iter().map(|byte| format!("{byte:02x}")).collect();
    Ok(Material { rows, sent, basis, language })
}

/// A stored review with its figures. A result deleted since is left out, and a point without any left goes with it.
fn body_of(row: ReviewRow, material: &Material, show: &Show) -> Res<ReviewBody> {
    let Review { headline, working, losing, rules, results } = row.body.0;
    let points = |points: Vec<Point>| -> Res<Vec<PointView>> {
        let mut views = vec![];
        for point in points {
            let named: Vec<&TradeRow> = material.rows.iter().filter(|row| point.trades.contains(&row.id)).collect();
            if named.is_empty() {
                continue;
            }
            views.push(PointView {
                title: point.title,
                detail: point.detail,
                reason: point.reason,
                net_minor: show(named.iter().map(|row| row.net()).sum())?,
                trades: named
                    .into_iter()
                    .map(|row| PointTrade {
                        id: row.id,
                        date: row.date.clone(),
                        symbol: row.symbol.clone(),
                        side: row.side.clone(),
                        net_minor: row.net(),
                    })
                    .collect(),
            });
        }
        Ok(views)
    };
    Ok(ReviewBody {
        created_at: iso(row.created_at),
        outdated: row.basis != material.basis,
        results,
        headline,
        working: points(working)?,
        losing: points(losing)?,
        rules,
    })
}

async fn view_of(conn: &mut Conn, scope: Scope, query: ReviewQuery, material: &Material) -> Res<ReviewView> {
    let ReviewQuery { kind, period, currency } = query;
    let stored: Option<ReviewRow> = sqlx::query_as(
        "select body, basis, created_at from trading_reviews where user_id = $1 and kind = $2 and period = $3",
    )
    .bind(scope.user_id)
    .bind(kind.name())
    .bind(&period)
    .fetch_optional(&mut *conn)
    .await?;
    let rates = load_rate_book(conn).await?;
    let today = scope.today();
    let show = shown_in(&rates, currency, &today);
    Ok(ReviewView {
        summary: summary(&material.rows, &show)?,
        review: stored.map(|row| body_of(row, material, &show)).transpose()?,
        kind,
        period,
        currency,
    })
}

pub async fn read_review(deps: &Deps, scope: Scope, query: ReviewQuery) -> Res<ReviewView> {
    let conn = &mut *deps.db.acquire().await?;
    let material = load_material(conn, scope, query.kind, &query.period).await?;
    view_of(conn, scope, query, &material).await
}

/// Reviews the period anew, in place of the last review. 409 `nothing_to_review` without a result. No connection is
/// held while the model answers.
pub async fn make_review(deps: &Deps, scope: Scope, query: ReviewQuery) -> Res<ReviewView> {
    let llm = scoped_llm(deps, scope, Feature::Reviews).await?;
    let material = load_material(&mut *deps.db.acquire().await?, scope, query.kind, &query.period).await?;
    if material.rows.is_empty() {
        return Err(ApiError::new(409, "nothing_to_review"));
    }
    let answer: Answer = llm
        .extract(ExtractRequest {
            system: system_prompt(query.kind, material.read().len(), material.language),
            parts: vec![LlmPart::Text(material.sent.clone())],
            schema: &ANSWER,
            long: true,
        })
        .await?;
    let conn = &mut *deps.db.acquire().await?;
    sqlx::query(
        "insert into trading_reviews (user_id, kind, period, body, basis, created_at) values ($1, $2, $3, $4, $5, $6)
         on conflict (user_id, kind, period) do update
           set body = excluded.body, basis = excluded.basis, created_at = excluded.created_at",
    )
    .bind(scope.user_id)
    .bind(query.kind.name())
    .bind(&query.period)
    .bind(Json(clean(answer, material.read())))
    .bind(&material.basis)
    .bind(scope.now())
    .execute(&mut *conn)
    .await?;
    view_of(conn, scope, query, &material).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(number: u128, day: &str, pnl_minor: i64) -> TradeRow {
        TradeRow {
            id: Uuid::from_u128(number),
            date: day.into(),
            symbol: Some("BTC".into()),
            side: Some("long".into()),
            pnl_minor,
            fee_minor: 0,
            margin_minor: None,
            leverage: None,
            note: String::new(),
            image_ids: vec![],
        }
    }

    #[test]
    fn a_point_stands_only_on_results_that_were_sent() {
        let rows = [row(1, "2026-12-07", 500), row(2, "2026-12-08", -900)];
        let point =
            |title: &str, trades: Value| json!({ "title": title, "detail": " d ", "reason": "r", "trades": trades });
        let answer = json!({
            "headline": "h",
            "working": [point("Real", json!([2, 1, 2, 9, 0, -1])), point("Made up", json!([3])), point(" ", json!([1]))],
            "losing": [],
            "rules": ["one", " ", "two", "three", "four"],
        });
        assert!(ANSWER.accepts(&answer));
        let review = clean(serde_json::from_value(answer).unwrap(), &rows);
        let kept = Point {
            title: "Real".into(),
            detail: "d".into(),
            reason: "r".into(),
            trades: vec![rows[1].id, rows[0].id],
        };
        assert_eq!((review.working, review.rules.len(), review.results), (vec![kept], 3, 2));
    }

    #[test]
    fn the_model_gets_the_totals_added_up_and_the_latest_results() {
        let rows: Vec<TradeRow> =
            (1..=MOST_RESULTS as u128 + 1).map(|n| row(n, "2026-12-07", if n == 1 { 1000 } else { -1 })).collect();
        let sent: Value = serde_json::from_str(&material_text(&rows, &[])).unwrap();
        assert_eq!(sent["totals"]["byCoin"]["BTC"], json!({ "net": "5.00", "won": 1, "lost": 500 }));
        assert_eq!(sent["totals"]["byWeekday"]["Monday"]["won"], 1);
        assert_eq!((&sent["results"][0]["number"], &sent["results"][0]["net"]), (&json!(1), &json!("-0.01")));
        assert_eq!(sent["results"].as_array().unwrap().len(), MOST_RESULTS);
    }
}
