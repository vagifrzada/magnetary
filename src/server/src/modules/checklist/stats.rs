//! The counting rules of the checklist stats (docs/superpowers/specs/2026-12-21-checklist-stats-design.md), as pure
//! functions over plain rows, so the stats page and the Home streak tile always agree.

use std::collections::HashMap;

use serde::Serialize;
use uuid::Uuid;

use super::sub_items::SubItemView;
use crate::collate;
use crate::shared::dates::{add_days, iso_weekday};
use crate::shared::periods::{PeriodKind, period_end, period_key, period_start, previous_period};
use crate::shared::schedules::ListSchedule;

/// `ends_on`: the first day (in the user's zone) it no longer counts: archived or deleted; None while in use.
#[derive(Clone, Debug)]
pub struct StatsTemplate {
    pub id: Uuid,
    pub name: String,
    pub schedule: ListSchedule,
    pub ends_on: Option<String>,
}

#[derive(Clone, Debug)]
pub struct StatsHabit {
    pub id: Uuid,
    pub template_id: Uuid,
    pub text: String,
    pub position: i32,
    pub ends_on: Option<String>,
}

/// One `day_items` row; `ticked` is `completed_at` as a day and a minute of it in the user's zone.
#[derive(Clone, Debug, Default)]
pub struct StatsRow {
    pub created_for: String,
    pub completed_on: Option<String>,
    pub template_item_id: Option<Uuid>,
    /// Neither removed from its day nor archived with it.
    pub live: bool,
    pub sub_items: Vec<SubItemView>,
    pub ticked: Option<(String, u32)>,
}

#[derive(Clone, Debug)]
pub struct StatsInput {
    pub templates: Vec<StatsTemplate>,
    pub habits: Vec<StatsHabit>,
    pub rows: Vec<StatsRow>,
    pub today: String,
}

/// How a habit did on one day. `Pending`: today, not done yet (left out of rates and streaks). `Rest`: removed from that
/// day or archived with it (excused). `NotDue`: its schedule skips the day. `None`: before the habit started, after
/// today, or once it was deleted.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HabitCellState {
    Done,
    Partial,
    Rest,
    Miss,
    Pending,
    NotDue,
    None,
}

/// `credit` is 0 to 1: 1 done, a share of the sub-items for partial, 0 otherwise.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HabitDayCell {
    pub date: String,
    pub state: HabitCellState,
    pub credit: f64,
}

/// The year view: one cell per ISO week with a day in the year; `rate` is None when no day counted.
#[derive(Debug, Serialize)]
pub struct HabitWeekCell {
    pub week: String,
    pub rate: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitStats {
    pub template_item_id: Uuid,
    pub template_id: Uuid,
    pub template_name: String,
    pub text: String,
    /// Sum of credits over the counted days of the range (done, partial, miss), 0 to 1; None when none counted.
    pub done_rate: Option<f64>,
    pub current_streak: u32,
    pub best_streak: u32,
    /// The median minute of the day it gets ticked in the range (ticks made on its own day), None without any.
    pub usual_minute: Option<u32>,
    /// Every day of the range for a week or a month; empty for a year.
    pub days: Vec<HabitDayCell>,
    /// Every week of the year for a year; empty otherwise.
    pub weeks: Vec<HabitWeekCell>,
}

/// One day of the range; `score` is 0 to 1, None when nothing counted that day or it is still to come.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayScore {
    pub date: String,
    pub score: Option<f64>,
    pub in_progress: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsSummary {
    /// Mean score of the range's days before today that have one.
    pub average: Option<f64>,
    /// The same for the period before.
    pub previous_average: Option<f64>,
    pub perfect_days: usize,
    /// ISO weekday (1 Monday … 7 Sunday); None with fewer than two weekdays to compare.
    pub best_weekday: Option<u32>,
    pub worst_weekday: Option<u32>,
    /// Today's, as the Home tile has it, whatever period is shown.
    pub longest_streak: u32,
}

#[derive(Debug, Serialize)]
pub struct ChecklistStatsView {
    pub kind: PeriodKind,
    pub period: String,
    pub from: String,
    pub to: String,
    pub today: String,
    pub habits: Vec<HabitStats>,
    pub days: Vec<DayScore>,
    pub summary: StatsSummary,
    /// Ticks per hour of the day in the range (ticks made on the day they count for).
    pub hours: [u32; 24],
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Streak {
    pub template_item_id: Uuid,
    pub text: String,
    pub current: u32,
    pub best: u32,
}

/// The current streaks of the habits still in use, the longest first.
#[derive(Debug, PartialEq, Serialize)]
pub struct StreakTile {
    pub date: String,
    pub habits: Vec<Streak>,
}

struct Habit<'a> {
    habit: &'a StatsHabit,
    template: &'a StatsTemplate,
    /// The day it first landed on a list.
    start: &'a str,
    /// The first day it no longer counts, None while in use.
    ends: Option<&'a str>,
    by_day: HashMap<&'a str, &'a StatsRow>,
}

/// How many leaf sub-items are ticked, and how many there are.
fn leaves(items: &[SubItemView]) -> (u32, u32) {
    items.iter().fold((0, 0), |(done, total), item| {
        let (ticked, all) = if item.sub_items.is_empty() { (u32::from(item.done), 1) } else { leaves(&item.sub_items) };
        (done + ticked, total + all)
    })
}

/// What a row earns on `day`: 1 when ticked that day, or a template to-do ticked at all (it never carries); 0 for a
/// one-off ticked on another day; otherwise the share of its leaf sub-items ticked.
fn credit_of(row: &StatsRow, day: &str) -> f64 {
    match &row.completed_on {
        Some(ticked) if ticked == day || row.template_item_id.is_some() => 1.0,
        Some(_) => 0.0,
        None => match leaves(&row.sub_items) {
            (_, 0) => 0.0,
            (done, total) => f64::from(done) / f64::from(total),
        },
    }
}

fn each_day(from: &str, to: &str) -> Vec<String> {
    let next = |day: &String| Some(add_days(day, 1));
    std::iter::successors(Some(from.to_string()), next).take_while(|day| day.as_str() <= to).collect()
}

/// The habits that ever landed on a list, by template name, then position.
fn habits_of(input: &StatsInput) -> Vec<Habit<'_>> {
    let templates: HashMap<Uuid, &StatsTemplate> = input.templates.iter().map(|one| (one.id, one)).collect();
    let mut days_of: HashMap<Uuid, HashMap<&str, &StatsRow>> = HashMap::new();
    for row in &input.rows {
        if let Some(id) = row.template_item_id {
            days_of.entry(id).or_default().insert(&row.created_for, row);
        }
    }
    let mut habits: Vec<Habit> = input
        .habits
        .iter()
        .filter_map(|habit| {
            let template = *templates.get(&habit.template_id)?;
            let by_day = days_of.remove(&habit.id)?;
            let start = by_day.keys().copied().min()?;
            let ends = [&habit.ends_on, &template.ends_on].into_iter().flatten().map(String::as_str).min();
            Some(Habit { habit, template, start, ends, by_day })
        })
        .collect();
    habits.sort_by(|a, b| {
        collate::compare(&a.template.name, &b.template.name)
            .then(a.template.id.cmp(&b.template.id))
            .then(a.habit.position.cmp(&b.habit.position))
    });
    habits
}

/// How a habit did on `day`: a row on the day or its schedule makes it due; removal or archiving excuses it. A template
/// filled by hand (`None`) is due every day, so a day without its row is a miss. A scheduled one is filled by the job on
/// every day it is on, so a scheduled day without a row is one it was not filling (switched off, archived, or not on
/// this schedule yet): not due, as no on/off or archive history is stored.
fn state_of(h: &Habit, day: &str, today: &str) -> (HabitCellState, f64) {
    if day < h.start || day > today || h.ends.is_some_and(|ends| day >= ends) {
        return (HabitCellState::None, 0.0);
    }
    let row = h.by_day.get(day).copied();
    let schedule = &h.template.schedule;
    let due = *schedule == ListSchedule::None || (day == today && schedule.occurrence_in(day).is_some());
    if row.is_none() && !due {
        return (HabitCellState::NotDue, 0.0);
    }
    let credit = row.map_or(0.0, |row| credit_of(row, day));
    if credit == 1.0 {
        return (HabitCellState::Done, credit);
    }
    if day == today {
        return (HabitCellState::Pending, credit);
    }
    if row.is_some_and(|row| !row.live) {
        return (HabitCellState::Rest, 0.0);
    }
    (if credit > 0.0 { HabitCellState::Partial } else { HabitCellState::Miss }, credit)
}

fn cell_of(h: &Habit, day: &str, today: &str) -> HabitDayCell {
    let (state, credit) = state_of(h, day, today);
    HabitDayCell { date: day.to_string(), state, credit }
}

fn counts(cell: &HabitDayCell) -> bool {
    matches!(cell.state, HabitCellState::Done | HabitCellState::Partial | HabitCellState::Miss)
}

fn mean(values: impl Iterator<Item = f64>) -> Option<f64> {
    let (sum, n) = values.fold((0.0, 0.0), |(sum, n), value| (sum + value, n + 1.0));
    (n > 0.0).then(|| sum / n)
}

fn rate_of(cells: &[HabitDayCell]) -> Option<f64> {
    mean(cells.iter().filter(|cell| counts(cell)).map(|cell| cell.credit))
}

/// Every day from the first habit's start to today, for `streaks`.
fn calendar(habits: &[Habit], today: &str) -> Vec<String> {
    habits.iter().map(|h| h.start).min().map_or(vec![], |first| each_day(first, today))
}

/// The current streak and the best one. Done days in a row up to today (today only once done); rest and not-due days
/// are skipped. `calendar` holds every day from the habit's start, or earlier, to today.
fn streaks(h: &Habit, calendar: &[String], today: &str) -> (u32, u32) {
    let (mut run, mut best) = (0, 0);
    for day in &calendar[calendar.partition_point(|day| day.as_str() < h.start)..] {
        match state_of(h, day, today).0 {
            HabitCellState::Done => run += 1,
            HabitCellState::Rest | HabitCellState::NotDue | HabitCellState::Pending => {}
            HabitCellState::Partial | HabitCellState::Miss | HabitCellState::None => run = 0,
        }
        best = best.max(run);
    }
    (run, best)
}

/// Ticks made on the day they count for, with `completed_on` in the range, as minutes of that day.
fn tick_minutes<'a>(rows: impl Iterator<Item = &'a StatsRow>, from: &str, to: &str) -> Vec<u32> {
    rows.filter_map(|row| {
        let (day, minute) = row.ticked.as_ref()?;
        let counted = row.completed_on.as_ref()?;
        (counted == day && counted.as_str() >= from && counted.as_str() <= to).then_some(*minute)
    })
    .collect()
}

/// The lower of the two middle ones when their number is even.
fn median(mut values: Vec<u32>) -> Option<u32> {
    values.sort_unstable();
    values.get(values.len().saturating_sub(1) / 2).copied()
}

/// `cells` are a whole range's, in order.
fn week_cells(cells: &[HabitDayCell]) -> Vec<HabitWeekCell> {
    let week = |cell: &HabitDayCell| period_key(PeriodKind::Week, &cell.date);
    cells
        .chunk_by(|a, b| week(a) == week(b))
        .map(|days| HabitWeekCell { week: week(&days[0]), rate: rate_of(days) })
        .collect()
}

/// Each day's share done: its own live rows by credit, plus one-offs carried in and ticked on it (at 1).
fn day_scores(rows: &[StatsRow], from: &str, to: &str, today: &str) -> Vec<DayScore> {
    let mut credits: HashMap<&str, Vec<f64>> = HashMap::new();
    for row in rows.iter().filter(|row| row.live) {
        credits.entry(&row.created_for).or_default().push(credit_of(row, &row.created_for));
        if let (None, Some(ticked)) = (row.template_item_id, &row.completed_on)
            && *ticked > row.created_for
        {
            credits.entry(ticked).or_default().push(1.0);
        }
    }
    each_day(from, to)
        .into_iter()
        .map(|date| {
            let earned = credits.get(date.as_str()).filter(|_| date.as_str() <= today);
            DayScore { score: earned.and_then(|earned| mean(earned.iter().copied())), in_progress: date == today, date }
        })
        .collect()
}

/// The days before today that have a score.
fn scored<'a>(days: &'a [DayScore], today: &str) -> impl Iterator<Item = (&'a str, f64)> {
    days.iter().filter(move |day| day.date.as_str() < today).filter_map(|day| Some((day.date.as_str(), day.score?)))
}

fn average_of(days: &[DayScore], today: &str) -> Option<f64> {
    mean(scored(days, today).map(|(_, score)| score))
}

/// The best and the worst weekday by mean score, the earlier one on a tie.
fn weekdays(days: &[DayScore], today: &str) -> (Option<u32>, Option<u32>) {
    let means: Vec<(u32, f64)> = (1..=7)
        .filter_map(|weekday| {
            let its = scored(days, today).filter(|(date, _)| iso_weekday(date) == weekday);
            Some((weekday, mean(its.map(|(_, score)| score))?))
        })
        .collect();
    if means.len() < 2 {
        return (None, None);
    }
    let best = means.iter().copied().reduce(|best, day| if day.1 > best.1 { day } else { best });
    let worst = means.iter().copied().reduce(|worst, day| if day.1 < worst.1 { day } else { worst });
    (best.map(|day| day.0), worst.map(|day| day.0))
}

/// The stats of one week, month or year; `period` must be a key of `kind` (the route checks it).
pub fn checklist_stats(input: &StatsInput, kind: PeriodKind, period: &str) -> ChecklistStatsView {
    let today = input.today.as_str();
    let (from, to) = (period_start(kind, period), period_end(kind, period));
    let last = to.as_str().min(today);

    let every_habit = habits_of(input);
    let calendar = calendar(&every_habit, today);
    let range = each_day(&from, &to);
    let habits = every_habit
        .iter()
        .filter(|h| h.start <= last && h.ends.is_none_or(|ends| ends > from.as_str()))
        .map(|h| (h, range.iter().map(|day| cell_of(h, day, today)).collect::<Vec<_>>()))
        // A habit no longer in use is only noise in a period where none of its days counted.
        .filter(|(h, cells)| h.ends.is_none_or(|ends| ends > today) || cells.iter().any(counts))
        .map(|(h, cells)| {
            let (current_streak, best_streak) = streaks(h, &calendar, today);
            let by_week = kind == PeriodKind::Year;
            HabitStats {
                template_item_id: h.habit.id,
                template_id: h.template.id,
                template_name: h.template.name.clone(),
                text: h.habit.text.clone(),
                done_rate: rate_of(&cells),
                current_streak,
                best_streak,
                usual_minute: median(tick_minutes(h.by_day.values().copied(), &from, &to)),
                weeks: if by_week { week_cells(&cells) } else { vec![] },
                days: if by_week { vec![] } else { cells },
            }
        })
        .collect();

    let days = day_scores(&input.rows, &from, &to, today);
    let previous = previous_period(kind, period);
    let previous_days = day_scores(&input.rows, &period_start(kind, &previous), &period_end(kind, &previous), today);
    let mut hours = [0; 24];
    for minute in tick_minutes(input.rows.iter(), &from, &to) {
        hours[minute as usize / 60] += 1;
    }
    let (best_weekday, worst_weekday) = weekdays(&days, today);
    let summary = StatsSummary {
        average: average_of(&days, today),
        previous_average: average_of(&previous_days, today),
        perfect_days: days.iter().filter(|day| day.score == Some(1.0)).count(),
        best_weekday,
        worst_weekday,
        longest_streak: current_streaks(&every_habit, &calendar, today)
            .iter()
            .map(|habit| habit.current)
            .max()
            .unwrap_or(0),
    };
    ChecklistStatsView {
        kind,
        period: period.to_string(),
        from,
        to,
        today: today.to_string(),
        habits,
        days,
        summary,
        hours,
    }
}

/// The Home tile: the habits still in use, the longest current streak first.
pub fn streak_tile(input: &StatsInput) -> StreakTile {
    let today = input.today.as_str();
    let habits = habits_of(input);
    StreakTile { date: today.to_string(), habits: current_streaks(&habits, &calendar(&habits, today), today) }
}

fn current_streaks(habits: &[Habit], calendar: &[String], today: &str) -> Vec<Streak> {
    let mut streaks: Vec<Streak> = habits
        .iter()
        .filter(|h| h.start <= today && h.ends.is_none_or(|ends| ends > today))
        .map(|h| {
            let (current, best) = streaks(h, calendar, today);
            Streak { template_item_id: h.habit.id, text: h.habit.text.clone(), current, best }
        })
        .collect();
    // A stable sort keeps the template and position order among equal streaks.
    streaks.sort_by(|a, b| b.current.cmp(&a.current).then(b.best.cmp(&a.best)));
    streaks
}

#[cfg(test)]
mod tests {
    use super::HabitCellState::*;
    use super::*;

    const TODAY: &str = "2026-12-21"; // a Monday
    const HABIT: Uuid = Uuid::from_u128(1);
    const TEMPLATE: Uuid = Uuid::from_u128(100);
    const MONTH: (PeriodKind, &str) = (PeriodKind::Month, "2026-12");

    fn row(date: &str) -> StatsRow {
        StatsRow { created_for: date.into(), template_item_id: Some(HABIT), live: true, ..StatsRow::default() }
    }

    fn done(date: &str) -> StatsRow {
        StatsRow { completed_on: Some(date.into()), ..row(date) }
    }

    /// Removed from the day or archived with it.
    fn away(row: StatsRow) -> StatsRow {
        StatsRow { live: false, ..row }
    }

    fn scheduled(rows: Vec<StatsRow>, schedule: ListSchedule) -> StatsInput {
        StatsInput {
            templates: vec![StatsTemplate { id: TEMPLATE, name: "Routine".into(), schedule, ends_on: Option::None }],
            habits: vec![habit(HABIT, "Read book", 0)],
            rows,
            today: TODAY.into(),
        }
    }

    fn input(rows: Vec<StatsRow>) -> StatsInput {
        scheduled(rows, ListSchedule::None)
    }

    fn habit(id: Uuid, text: &str, position: i32) -> StatsHabit {
        StatsHabit { id, template_id: TEMPLATE, text: text.into(), position, ends_on: Option::None }
    }

    fn ended(mut input: StatsInput, on: &str) -> StatsInput {
        input.habits[0].ends_on = Some(on.into());
        input
    }

    fn stats(input: &StatsInput, (kind, period): (PeriodKind, &str)) -> ChecklistStatsView {
        checklist_stats(input, kind, period)
    }

    fn only_habit(input: &StatsInput) -> HabitStats {
        let mut view = stats(input, MONTH);
        assert_eq!(view.habits.len(), 1);
        view.habits.remove(0)
    }

    fn state(habit: &HabitStats, date: &str) -> HabitCellState {
        habit.days.iter().find(|day| day.date == date).unwrap().state
    }

    fn score(view: &ChecklistStatsView, date: &str) -> Option<f64> {
        view.days.iter().find(|day| day.date == date).unwrap().score
    }

    fn close(value: Option<f64>, expected: f64) -> bool {
        value.is_some_and(|value| (value - expected).abs() < 1e-9)
    }

    /// Dec 12–14 done, 15 removed from the day, 16 never opened, 17–20 done.
    fn history() -> Vec<StatsRow> {
        let mut rows: Vec<StatsRow> = [12, 13, 14, 17, 18, 19, 20].map(|day| done(&format!("2026-12-{day}"))).into();
        rows.push(away(row("2026-12-15")));
        rows
    }

    fn with(mut rows: Vec<StatsRow>, more: StatsRow) -> Vec<StatsRow> {
        rows.push(more);
        rows
    }

    fn sub(text: &str, done: bool, sub_items: Vec<SubItemView>) -> SubItemView {
        SubItemView { text: text.into(), done, sub_items }
    }

    #[test]
    fn a_never_opened_day_is_a_miss_and_a_removed_one_is_rest() {
        let h = only_habit(&input(history()));
        assert_eq!(state(&h, "2026-12-15"), Rest);
        assert_eq!(state(&h, "2026-12-16"), Miss);
        assert_eq!(state(&h, "2026-12-11"), None);
        assert_eq!((h.current_streak, h.best_streak), (4, 4));
        // Counted: 12, 13, 14, 16, 17, 18, 19, 20 (the rest day and today are left out); 7 done.
        assert!(close(h.done_rate, 7.0 / 8.0));
    }

    #[test]
    fn a_rest_day_keeps_the_streak() {
        let rows = vec![done("2026-12-18"), away(row("2026-12-19")), done("2026-12-20")];
        assert_eq!(only_habit(&input(rows)).current_streak, 2);
    }

    #[test]
    fn today_is_left_out_until_it_is_done() {
        let open = only_habit(&input(with(history(), row(TODAY))));
        assert_eq!((state(&open, TODAY), open.current_streak), (Pending, 4));
        assert!(close(open.done_rate, 7.0 / 8.0));
        let ticked = only_habit(&input(with(history(), done(TODAY))));
        assert_eq!((state(&ticked, TODAY), ticked.current_streak, ticked.best_streak), (Done, 5, 5));
    }

    #[test]
    fn leaf_sub_items_give_partial_credit_that_breaks_the_streak() {
        let mail = sub("Mail", false, vec![sub("Work", true, vec![]), sub("Home", false, vec![])]);
        let partly = StatsRow { sub_items: vec![sub("News", true, vec![]), mail], ..row("2026-12-19") };
        let h = only_habit(&input(vec![done("2026-12-18"), partly, done("2026-12-20")]));
        let cell = h.days.iter().find(|day| day.date == "2026-12-19").unwrap();
        assert_eq!((cell.state, cell.credit), (Partial, 2.0 / 3.0));
        assert_eq!(h.current_streak, 1);
    }

    #[test]
    fn a_ticked_row_is_done_even_when_removed_or_archived() {
        let h = only_habit(&input(vec![away(done("2026-12-19")), away(done("2026-12-20"))]));
        assert_eq!((state(&h, "2026-12-19"), state(&h, "2026-12-20"), h.current_streak), (Done, Done, 2));
    }

    #[test]
    fn days_the_schedule_does_not_fill_are_skipped() {
        // Weekdays only: Fri 18 done, the weekend not due, Mon 21 (today) open.
        let h = only_habit(&scheduled(vec![done("2026-12-17"), done("2026-12-18")], ListSchedule::Weekdays));
        assert_eq!((state(&h, "2026-12-19"), state(&h, "2026-12-20"), h.current_streak), (NotDue, NotDue, 2));
        assert_eq!(state(&h, TODAY), Pending);
    }

    #[test]
    fn a_scheduled_day_with_no_row_was_not_being_filled() {
        // Daily: done 12–14, archived 15–18 (the job filled nothing), restored and done 19–20.
        let rows: Vec<StatsRow> = [12, 13, 14, 19, 20].map(|day| done(&format!("2026-12-{day}"))).into();
        let h = only_habit(&scheduled(rows.clone(), ListSchedule::Daily));
        assert_eq!((state(&h, "2026-12-16"), h.done_rate, h.current_streak), (NotDue, Some(1.0), 5));
        // A filled day left unticked is still a miss.
        let missed = only_habit(&scheduled(with(rows, row("2026-12-17")), ListSchedule::Daily));
        assert_eq!(state(&missed, "2026-12-17"), Miss);
    }

    #[test]
    fn a_past_period_shows_todays_longest_streak() {
        let view = stats(&input(history()), (PeriodKind::Month, "2026-11"));
        assert!(view.habits.is_empty());
        assert_eq!(view.summary.longest_streak, streak_tile(&input(history())).habits[0].current);
    }

    #[test]
    fn a_habit_stops_the_day_it_was_deleted() {
        let deleted = ended(input(history()), "2026-12-17");
        let h = only_habit(&deleted);
        assert_eq!((state(&h, "2026-12-17"), state(&h, "2026-12-16")), (None, Miss));
        assert_eq!((h.current_streak, h.best_streak), (0, 3));
        assert!(streak_tile(&deleted).habits.is_empty());
    }

    #[test]
    fn a_carried_one_off_counts_on_the_day_it_is_ticked() {
        let one_off =
            StatsRow { template_item_id: Option::None, completed_on: Some("2026-12-18".into()), ..row("2026-12-15") };
        let view = stats(&StatsInput { habits: vec![], templates: vec![], ..input(vec![one_off]) }, MONTH);
        let scores = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"].map(|date| score(&view, date));
        assert_eq!(scores, [Some(0.0), Option::None, Option::None, Some(1.0)]);
        assert_eq!(view.summary.perfect_days, 1);
    }

    #[test]
    fn a_day_scores_by_credit_and_the_average_is_of_the_days_before_today() {
        let half = StatsRow {
            template_item_id: Option::None,
            sub_items: vec![sub("a", true, vec![]), sub("b", false, vec![])],
            ..row("2026-12-14")
        };
        let rows = input(vec![done("2026-12-14"), half, done("2026-12-15"), done(TODAY)]);
        let view = stats(&rows, (PeriodKind::Week, "2026-W51"));
        assert_eq!(view.days.len(), 7);
        assert!(close(score(&view, "2026-12-14"), 0.75) && close(view.summary.average, 0.875));
        assert_eq!((score(&view, "2026-12-15"), score(&view, "2026-12-16")), (Some(1.0), Option::None));
        assert_eq!((view.summary.best_weekday, view.summary.worst_weekday), (Some(2), Some(1)));
        let this_week = stats(&rows, (PeriodKind::Week, "2026-W52"));
        assert_eq!(this_week.days[0], DayScore { date: TODAY.into(), score: Some(1.0), in_progress: true });
        assert_eq!(this_week.summary.average, Option::None);
        assert!(close(this_week.summary.previous_average, 0.875));
    }

    #[test]
    fn a_week_to_come_is_empty() {
        let view = stats(&input(history()), (PeriodKind::Week, "2026-W53"));
        assert_eq!((view.from.as_str(), view.to.as_str()), ("2026-12-28", "2027-01-03"));
        assert!(view.habits.iter().all(|h| h.done_rate.is_none() && h.days.iter().all(|day| day.state == None)));
        assert!(view.days.iter().all(|day| day.score.is_none()) && view.summary.average.is_none());
        assert_eq!(view.habits.len(), 1);
    }

    #[test]
    fn a_year_has_one_cell_per_iso_week() {
        let mut view = stats(&input(history()), (PeriodKind::Year, "2026"));
        let h = view.habits.remove(0);
        assert!(h.days.is_empty());
        assert_eq!((h.weeks[0].week.as_str(), h.weeks.last().unwrap().week.as_str()), ("2026-W01", "2026-W53"));
        let rate = |week: &str| h.weeks.iter().find(|cell| cell.week == week).unwrap().rate;
        assert!(close(rate("2026-W50"), 1.0)); // Dec 12–13
        assert_eq!(rate("2026-W01"), Option::None);
    }

    #[test]
    fn tick_hours_count_only_ticks_made_on_their_own_day() {
        let ticked = |date: &str, day: &str, minute| StatsRow { ticked: Some((day.into(), minute)), ..done(date) };
        let view = stats(
            &input(vec![
                ticked("2026-12-17", "2026-12-17", 7 * 60 + 30),
                ticked("2026-12-18", "2026-12-18", 8 * 60),
                ticked("2026-12-19", "2026-12-20", 60),
            ]),
            MONTH,
        );
        assert_eq!((view.hours[7], view.hours[8], view.hours[1]), (1, 1, 0));
        assert_eq!(view.habits[0].usual_minute, Some(7 * 60 + 30));
    }

    #[test]
    fn a_deleted_habit_with_nothing_counted_is_hidden() {
        let base = input(vec![away(row("2026-12-12")), away(row("2026-12-13"))]);
        assert!(stats(&ended(base.clone(), "2026-12-14"), MONTH).habits.is_empty());
        // A habit still in use stays, even with nothing counted yet.
        assert_eq!(stats(&base, MONTH).habits.len(), 1);
    }

    #[test]
    fn a_habit_that_never_landed_on_a_list_is_not_listed() {
        assert!(stats(&input(vec![]), MONTH).habits.is_empty());
        assert!(streak_tile(&input(vec![])).habits.is_empty());
    }

    #[test]
    fn the_tile_agrees_with_the_page_and_puts_the_longest_streak_first() {
        let plan = Uuid::from_u128(2);
        let mut both = input(with(history(), StatsRow { template_item_id: Some(plan), ..done("2026-12-20") }));
        both.habits.insert(0, habit(plan, "Plan", 1));
        let streak =
            |id, text: &str, days| Streak { template_item_id: id, text: text.into(), current: days, best: days };
        let habits = vec![streak(HABIT, "Read book", 4), streak(plan, "Plan", 1)];
        assert_eq!(streak_tile(&both), StreakTile { date: TODAY.into(), habits });
    }
}
