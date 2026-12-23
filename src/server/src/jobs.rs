//! Runs every module's jobs inside the API process, on cron expressions read in APP_TZ.

use std::time::Duration;

use chrono::{DateTime, Datelike, FixedOffset, Timelike, Utc};
use futures::future::BoxFuture;

use crate::clock::Zone;
use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::MODULES;

/// Minute, hour, day of month, month and weekday (0 or 7 is Sunday). A field is `*`, `*/n`, `a`, `a-b` or a list.
pub struct Cron([Vec<u32>; 5]);

impl Cron {
    pub fn parse(text: &str) -> Option<Cron> {
        let fields: Vec<&str> = text.split_whitespace().collect();
        let ranges = [(0, 59), (0, 23), (1, 31), (1, 12), (0, 7)];
        if fields.len() != ranges.len() {
            return None;
        }
        let parsed: Option<Vec<Vec<u32>>> =
            fields.iter().zip(ranges).map(|(field, (low, high))| values(field, low, high)).collect();
        parsed?.try_into().ok().map(Cron)
    }

    fn matches(&self, at: &DateTime<FixedOffset>) -> bool {
        let [minutes, hours, days, months, weekdays] = &self.0;
        let weekday = at.weekday().num_days_from_sunday();
        minutes.contains(&at.minute())
            && hours.contains(&at.hour())
            && days.contains(&at.day())
            && months.contains(&at.month())
            && (weekdays.contains(&weekday) || (weekday == 0 && weekdays.contains(&7)))
    }
}

fn values(field: &str, low: u32, high: u32) -> Option<Vec<u32>> {
    let mut found = vec![];
    for part in field.split(',') {
        let (range, step) = match part.split_once('/') {
            Some((range, step)) => (range, step.parse().ok().filter(|step| *step > 0)?),
            None => (part, 1),
        };
        let (from, to) = match range.split_once('-') {
            _ if range == "*" => (low, high),
            Some((from, to)) => (from.parse().ok()?, to.parse().ok()?),
            None => {
                let one = range.parse().ok()?;
                (one, one)
            }
        };
        if from < low || to > high || from > to {
            return None;
        }
        found.extend((from..=to).step_by(step));
    }
    Some(found)
}

/// Schedules every module's jobs, then runs each `at_start` once, in registry and array order. A failure is logged as
/// `[jobs] <module>/<name> failed:` and stops nothing. Never returns.
pub async fn run_jobs(deps: Deps, zone: Zone) {
    tokio::spawn(run_starts(deps.clone()));
    let jobs: Vec<_> = MODULES
        .iter()
        .flat_map(|module| module.jobs.iter().map(move |job| (module.id, job)))
        .map(|(id, job)| (format!("{id}/{}", job.name), job, Cron::parse(job.cron).expect("a job's cron is tested")))
        .collect();
    let mut last = Utc::now().timestamp() / 60;
    loop {
        let now = Utc::now().timestamp_millis();
        let wait = 60_000 - now.rem_euclid(60_000);
        tokio::time::sleep(Duration::from_millis(wait as u64 + 5)).await;
        let minute = Utc::now().timestamp() / 60;
        if !is_due(minute, last) {
            continue;
        }
        last = minute;
        let local = zone.local(DateTime::from_timestamp(minute * 60, 0).expect("now is in range"));
        for (label, job, cron) in &jobs {
            if cron.matches(&local) {
                let (label, work) = (label.clone(), (job.run)(deps.clone()));
                tokio::spawn(async move { logged(&label, work).await });
            }
        }
    }
}

/// Whether `minute` still has to run after `last` did. The Mac may have slept or the clock moved: missed minutes are not
/// replayed, and a small step back repeats none. After a larger one the jobs go on from the new time.
fn is_due(minute: i64, last: i64) -> bool {
    !(last - 5..=last).contains(&minute)
}

/// Each job's `at_start`, one after another.
pub async fn run_starts(deps: Deps) {
    for module in MODULES {
        for job in module.jobs {
            if let Some(start) = job.at_start {
                logged(&format!("{}/{}", module.id, job.name), start(deps.clone())).await;
            }
        }
    }
}

async fn logged(label: &str, work: BoxFuture<'static, Res<()>>) {
    if let Some(error) = failure(work).await {
        eprintln!("[jobs] {label} failed: {error}");
    }
}

/// How a run failed, if it did. It runs on a task of its own, so a panic costs this run and not the runs after it.
async fn failure(work: BoxFuture<'static, Res<()>>) -> Option<String> {
    match tokio::spawn(work).await {
        Ok(done) => done.err().map(|error| error.to_string()),
        Err(stopped) => Some(stopped.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use futures::FutureExt;

    use super::*;
    use crate::errors::ApiError;

    fn runs(cron: &str, at: &str) -> bool {
        Cron::parse(cron).unwrap().matches(&at.parse().unwrap())
    }

    #[test]
    fn a_minute_runs_once_however_the_clock_moves() {
        assert!(is_due(101, 100) && is_due(700, 100), "the next minute, or the first one after a sleep");
        assert!(!is_due(100, 100) && !is_due(97, 100), "the same minute again, or a small step back");
        assert!(is_due(40, 100), "an hour back");
    }

    #[tokio::test]
    async fn a_panic_costs_only_its_own_run() {
        assert!(failure(async { panic!("boom") }.boxed()).await.unwrap().contains("boom"));
        assert_eq!(failure(async { Err(ApiError::other("no rates")) }.boxed()).await.as_deref(), Some("no rates"));
        assert_eq!(failure(async { Ok(()) }.boxed()).await, None);
    }

    #[test]
    fn cron_fields() {
        assert!(runs("15 10 * * *", "2026-12-08T10:15:00+04:00") && !runs("15 10 * * *", "2026-12-08T10:16:00+04:00"));
        assert!(runs("*/15 * * * *", "2026-12-08T10:45:00Z") && !runs("*/15 * * * *", "2026-12-08T10:50:00Z"));
        assert!(runs("0 */6 * * *", "2026-12-08T18:00:00Z") && !runs("0 */6 * * *", "2026-12-08T19:00:00Z"));
        assert!(runs("0 0 * * 7", "2026-12-13T00:00:00Z") && runs("0 0 1-9,13 12 *", "2026-12-13T00:00:00Z"));
        for bad in ["", "* * * *", "60 * * * *", "*/0 * * * *", "a * * * *"] {
            assert!(Cron::parse(bad).is_none(), "{bad}");
        }
    }
}
