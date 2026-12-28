//! What the results add up to. The counting rules are in docs/superpowers/specs/2026-12-23-trading-design.md: everything
//! is counted in USD cents after fees, and each figure is converted once, by `show`, at the end.

use std::collections::BTreeMap;

use serde::Serialize;

use super::plan::{Plan, past_limit};
use super::schemas::StatsKind;
use super::trades::TradeRow;
use crate::errors::Res;
use crate::modules::money::public::RateBook;
use crate::shared::dates::{add_days, iso_weekday, month_of};
use crate::shared::money::{Currency, round_half_away_from_zero};
use crate::shared::periods::{PeriodKind, next_period, period_end, period_start};

/// USD cents to the display currency.
pub type Show<'a> = dyn Fn(i64) -> Res<i64> + Send + Sync + 'a;

/// Shows an amount at the rate of the day `on`. Zero is zero in any currency, so an empty journal needs no rates.
pub fn shown_in(rates: &RateBook, currency: Currency, on: &str) -> impl Fn(i64) -> Res<i64> + Send + Sync {
    move |minor| if minor == 0 { Ok(0) } else { rates.convert(minor, Currency::Usd, currency, on) }
}

/// One trading day: what its results came to.
#[derive(Clone, Debug, PartialEq)]
pub struct DayTotal {
    pub date: String,
    pub net: i64,
    pub results: usize,
}

/// The days with a result, oldest first; `rows` come sorted by date.
pub fn day_totals(rows: &[TradeRow]) -> Vec<DayTotal> {
    rows.chunk_by(|a, b| a.date == b.date)
        .map(|day| DayTotal { date: day[0].date.clone(), net: net_of(day), results: day.len() })
        .collect()
}

fn net_of(rows: &[TradeRow]) -> i64 {
    rows.iter().map(TradeRow::net).sum()
}

fn count(values: impl Iterator<Item = bool>) -> usize {
    values.filter(|yes| *yes).count()
}

fn win_rate(rows: &[TradeRow]) -> Option<f64> {
    let wins = count(rows.iter().map(|row| row.net() > 0));
    let losses = count(rows.iter().map(|row| row.net() < 0));
    (wins + losses > 0).then(|| wins as f64 / (wins + losses) as f64)
}

fn average(sum: i64, count: usize) -> Option<i64> {
    (count > 0).then(|| round_half_away_from_zero(sum as f64 / count as f64))
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayMark {
    pub date: String,
    pub net_minor: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    net_minor: i64,
    fees_minor: i64,
    days: usize,
    green_days: usize,
    red_days: usize,
    results: usize,
    wins: usize,
    losses: usize,
    win_rate: Option<f64>,
    profit_factor: Option<f64>,
    average_win_minor: Option<i64>,
    average_loss_minor: Option<i64>,
    best_day: Option<DayMark>,
    worst_day: Option<DayMark>,
}

pub fn summary(rows: &[TradeRow], show: &Show) -> Res<Summary> {
    let days = day_totals(rows);
    let nets = || rows.iter().map(TradeRow::net);
    let (won, lost): (i64, i64) = (nets().filter(|net| *net > 0).sum(), nets().filter(|net| *net < 0).sum());
    let (wins, losses) = (count(nets().map(|net| net > 0)), count(nets().map(|net| net < 0)));
    let mark = |day: Option<&DayTotal>| {
        day.map(|day| -> Res<DayMark> { Ok(DayMark { date: day.date.clone(), net_minor: show(day.net)? }) }).transpose()
    };
    Ok(Summary {
        net_minor: show(won + lost)?,
        fees_minor: show(rows.iter().map(|row| row.fee_minor).sum())?,
        days: days.len(),
        green_days: count(days.iter().map(|day| day.net > 0)),
        red_days: count(days.iter().map(|day| day.net < 0)),
        results: rows.len(),
        wins,
        losses,
        win_rate: win_rate(rows),
        profit_factor: (lost < 0).then(|| won as f64 / -lost as f64),
        average_win_minor: average(won, wins).map(show).transpose()?,
        average_loss_minor: average(lost, losses).map(show).transpose()?,
        best_day: mark(days.iter().filter(|day| day.net > 0).max_by_key(|day| day.net))?,
        worst_day: mark(days.iter().filter(|day| day.net < 0).min_by_key(|day| day.net))?,
    })
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Week {
    start: String,
    net_minor: i64,
    days: usize,
}

/// Every row of the month's calendar, Monday first, with the total of the month's own days in it.
pub fn weeks(month: &str, days: &[DayTotal], show: &Show) -> Res<Vec<Week>> {
    let first = period_start(PeriodKind::Month, month);
    let last = period_end(PeriodKind::Month, month);
    let mut start = add_days(&first, 1 - i64::from(iso_weekday(&first)));
    let mut found = vec![];
    while start <= last {
        let next = add_days(&start, 7);
        let own = || days.iter().filter(|day| month_of(&day.date) == month && day.date >= start && day.date < next);
        found.push(Week {
            net_minor: show(own().map(|day| day.net).sum())?,
            days: own().count(),
            start: start.clone(),
        });
        start = next;
    }
    Ok(found)
}

/// The largest fall of the running total from an earlier high, the start (0) included, at the end of each day.
fn biggest_drop(days: &[DayTotal]) -> i64 {
    let (mut total, mut high, mut drop) = (0, 0, 0);
    for day in days {
        total += day.net;
        high = high.max(total);
        drop = drop.max(high - total);
    }
    drop
}

/// The longest run of trading days in a row that `counts`; a flat day ends it, a day without results does not.
fn longest_run(days: &[DayTotal], counts: impl Fn(i64) -> bool) -> usize {
    let (mut run, mut best) = (0, 0);
    for day in days {
        run = if counts(day.net) { run + 1 } else { 0 };
        best = best.max(run);
    }
    best
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct CurvePoint {
    date: String,
    total_minor: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct MonthTotal {
    month: String,
    net_minor: i64,
    days: usize,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct WeekdayTotal {
    weekday: u32,
    net_minor: i64,
    days: usize,
    green_days: usize,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Slice {
    #[serde(skip_serializing_if = "Option::is_none")]
    symbol: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    side: Option<String>,
    net_minor: i64,
    results: usize,
    win_rate: Option<f64>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsView {
    kind: StatsKind,
    period: Option<String>,
    currency: Currency,
    summary: Summary,
    previous_net_minor: Option<i64>,
    curve: Vec<CurvePoint>,
    biggest_drop_minor: i64,
    green_run: usize,
    red_run: usize,
    over_limit_days: usize,
    months: Vec<MonthTotal>,
    weekdays: Vec<WeekdayTotal>,
    coins: Vec<Slice>,
    sides: Vec<Slice>,
}

/// What the stats are about. `previous` is the net of the period before, in USD cents.
pub struct StatsRange {
    pub kind: StatsKind,
    pub period: Option<String>,
    pub today: String,
    pub previous: Option<i64>,
    /// What every result before the period came to.
    pub before: i64,
}

pub fn stats_view(
    rows: &[TradeRow],
    range: StatsRange,
    plan: &Plan,
    currency: Currency,
    show: &Show,
) -> Res<StatsView> {
    let days = day_totals(rows);
    let mut total = 0;
    let curve = days
        .iter()
        .map(|day| {
            total += day.net;
            Ok(CurvePoint { date: day.date.clone(), total_minor: show(total)? })
        })
        .collect::<Res<Vec<_>>>()?;
    let weekdays = (1..=7)
        .filter_map(|weekday| {
            let nets: Vec<i64> =
                days.iter().filter(|day| iso_weekday(&day.date) == weekday).map(|day| day.net).collect();
            (!nets.is_empty()).then(|| {
                Ok(WeekdayTotal {
                    weekday,
                    net_minor: show(nets.iter().sum())?,
                    days: nets.len(),
                    green_days: count(nets.iter().map(|net| *net > 0)),
                })
            })
        })
        .collect::<Res<Vec<_>>>()?;
    let slices = |key: fn(&TradeRow) -> Option<&String>| -> Res<Vec<(String, i64, Slice)>> {
        let mut groups: BTreeMap<&String, Vec<TradeRow>> = BTreeMap::new();
        for row in rows {
            if let Some(name) = key(row) {
                groups.entry(name).or_default().push(row.clone());
            }
        }
        let mut found = groups
            .into_iter()
            .map(|(name, own)| {
                let net = net_of(&own);
                let slice = Slice {
                    symbol: None,
                    side: None,
                    net_minor: show(net)?,
                    results: own.len(),
                    win_rate: win_rate(&own),
                };
                Ok((name.clone(), net, slice))
            })
            .collect::<Res<Vec<_>>>()?;
        // The best first; the map already put equal ones in name order.
        found.sort_by_key(|(_, net, _)| std::cmp::Reverse(*net));
        Ok(found)
    };
    let coins = slices(|row| row.symbol.as_ref())?;
    let sides = slices(|row| row.side.as_ref())?;
    Ok(StatsView {
        summary: summary(rows, show)?,
        previous_net_minor: range.previous.map(show).transpose()?,
        curve,
        biggest_drop_minor: show(biggest_drop(&days))?,
        green_run: longest_run(&days, |net| net > 0),
        red_run: longest_run(&days, |net| net < 0),
        over_limit_days: count(
            days.iter().zip(plan.loss_limits(range.before, &days)).map(|(day, limit)| past_limit(day.net, limit)),
        ),
        months: month_totals(&days, &range, show)?,
        weekdays,
        coins: coins.into_iter().map(|(name, _, slice)| Slice { symbol: Some(name), ..slice }).collect(),
        sides: sides.into_iter().map(|(name, _, slice)| Slice { side: Some(name), ..slice }).collect(),
        kind: range.kind,
        period: range.period,
        currency,
    })
}

/// The twelve months of a year, or every month from the first result to today for all time; none for a month.
fn month_totals(days: &[DayTotal], range: &StatsRange, show: &Show) -> Res<Vec<MonthTotal>> {
    let (mut month, last) = match (range.kind, &range.period, days) {
        (StatsKind::Year, Some(year), _) => (format!("{year}-01"), format!("{year}-12")),
        (StatsKind::All, _, [first, ..]) => {
            // A move to a zone further west can leave a result dated after today.
            let last = days.last().map_or(&first.date, |day| &day.date).max(&range.today);
            (month_of(&first.date).to_string(), month_of(last).to_string())
        }
        _ => return Ok(vec![]),
    };
    let mut found = vec![];
    while month <= last {
        let own = || days.iter().filter(|day| month_of(&day.date) == month);
        found.push(MonthTotal {
            net_minor: show(own().map(|day| day.net).sum())?,
            days: own().count(),
            month: month.clone(),
        });
        month = next_period(PeriodKind::Month, &month);
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::*;

    fn row(date: &str, coin: Option<(&str, &str)>, pnl: i64, fee: i64) -> TradeRow {
        TradeRow {
            id: Uuid::nil(),
            date: date.into(),
            symbol: coin.map(|(symbol, _)| symbol.into()),
            side: coin.map(|(_, side)| side.into()),
            pnl_minor: pnl,
            fee_minor: fee,
            margin_minor: None,
            leverage: None,
            note: String::new(),
            image_ids: vec![],
        }
    }

    fn same(minor: i64) -> Res<i64> {
        Ok(minor)
    }

    /// Nov 30: +100, −40 (net of its fee). Dec 1: a whole day of −90. Dec 3: flat after its fee. Dec 7: +50.
    fn rows() -> Vec<TradeRow> {
        vec![
            row("2026-11-30", Some(("BTC", "long")), 11_000, 1_000),
            row("2026-11-30", Some(("ETH", "short")), -3_500, 500),
            row("2026-12-01", None, -9_000, 0),
            row("2026-12-03", Some(("BTC", "short")), 200, 200),
            row("2026-12-07", Some(("BTC", "long")), 5_000, 0),
        ]
    }

    fn view(kind: StatsKind, period: Option<&str>, rows: &[TradeRow]) -> StatsView {
        let range = StatsRange {
            kind,
            period: period.map(String::from),
            today: "2027-01-02".into(),
            previous: Some(-5),
            before: 0,
        };
        let plan = Plan { day_loss_limit_minor: Some(9_000), ..Plan::default() };
        stats_view(rows, range, &plan, Currency::Usd, &same).unwrap()
    }

    #[test]
    fn everything_counts_after_fees_and_a_flat_result_is_no_win_or_loss() {
        let found = summary(&rows(), &same).unwrap();
        assert_eq!((found.net_minor, found.fees_minor), (2_000, 1_700));
        assert_eq!((found.days, found.green_days, found.red_days), (4, 2, 1));
        assert_eq!((found.results, found.wins, found.losses, found.win_rate), (5, 2, 2, Some(0.5)));
        assert_eq!((found.average_win_minor, found.average_loss_minor), (Some(7_500), Some(-6_500)));
        assert_eq!(found.profit_factor, Some(15_000.0 / 13_000.0));
        assert_eq!(found.best_day, Some(DayMark { date: "2026-11-30".into(), net_minor: 6_000 }));
        assert_eq!(found.worst_day, Some(DayMark { date: "2026-12-01".into(), net_minor: -9_000 }));
    }

    #[test]
    fn nothing_divides_by_zero() {
        let empty = view(StatsKind::All, None, &[]);
        assert_eq!((empty.summary.win_rate, empty.summary.profit_factor), (None, None));
        assert!(empty.months.is_empty() && empty.curve.is_empty() && empty.summary.best_day.is_none());
        let won = summary(&rows()[..1], &same).unwrap();
        assert_eq!((won.win_rate, won.profit_factor, won.average_loss_minor), (Some(1.0), None, None));
    }

    #[test]
    fn a_week_counts_only_the_months_own_days() {
        let days = day_totals(&rows());
        let found = weeks("2026-12", &days, &same).unwrap();
        assert_eq!(found.len(), 5);
        assert_eq!(found[0], Week { start: "2026-11-30".into(), net_minor: -9_000, days: 2 });
        assert_eq!(found[1], Week { start: "2026-12-07".into(), net_minor: 5_000, days: 1 });
        // A month that starts on a Monday and fills four rows exactly.
        assert_eq!(weeks("2027-02", &[], &same).unwrap().len(), 4);
    }

    #[test]
    fn the_running_total_its_drop_and_the_runs() {
        let found = view(StatsKind::All, None, &rows());
        let totals: Vec<i64> = found.curve.iter().map(|point| point.total_minor).collect();
        assert_eq!(totals, [6_000, -3_000, -3_000, 2_000]);
        assert_eq!((found.biggest_drop_minor, found.over_limit_days), (9_000, 1));
        assert_eq!((found.green_run, found.red_run), (1, 1));
        // A first day in the red is a drop from the start.
        assert_eq!(biggest_drop(&day_totals(&rows()[2..3])), 9_000);
    }

    #[test]
    fn months_weekdays_coins_and_sides() {
        let found = view(StatsKind::All, None, &rows());
        let months: Vec<(&str, i64)> = found.months.iter().map(|m| (m.month.as_str(), m.net_minor)).collect();
        assert_eq!(months, [("2026-11", 6_000), ("2026-12", -4_000), ("2027-01", 0)]);
        assert_eq!(view(StatsKind::Year, Some("2026"), &rows()).months.len(), 12);
        assert!(view(StatsKind::Month, Some("2026-12"), &rows()[2..]).months.is_empty());
        let monday = &found.weekdays[0];
        assert_eq!((monday.weekday, monday.net_minor, monday.days, monday.green_days), (1, 11_000, 2, 2));
        // The whole day's −90 belongs to no coin and no side.
        let coins: Vec<_> = found.coins.iter().map(|c| (c.symbol.as_deref(), c.net_minor, c.results)).collect();
        assert_eq!(coins, [(Some("BTC"), 15_000, 3), (Some("ETH"), -4_000, 1)]);
        let sides: Vec<_> = found.sides.iter().map(|s| (s.side.as_deref(), s.net_minor)).collect();
        assert_eq!(sides, [(Some("long"), 15_000), (Some("short"), -4_000)]);
    }
}
