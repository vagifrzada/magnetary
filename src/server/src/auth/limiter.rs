use std::collections::HashMap;
use std::sync::Mutex;

use chrono::{DateTime, Duration, Utc};

const WINDOW: Duration = Duration::minutes(15);

/// Counts failures per key (an IP, an email or a user) in a sliding 15 minutes, in memory.
pub struct Limiter {
    max: usize,
    failures: Mutex<HashMap<String, Vec<DateTime<Utc>>>>,
}

impl Limiter {
    pub fn new(max: usize) -> Limiter {
        Limiter { max, failures: Mutex::default() }
    }

    fn with_recent<T>(&self, key: &str, now: DateTime<Utc>, use_it: impl FnOnce(&mut Vec<DateTime<Utc>>) -> T) -> T {
        #[cfg(feature = "test-hooks")]
        let key = &crate::test_hooks::own(key);
        let mut failures = self.failures.lock().expect("no holder panics");
        let recent = failures.entry(key.to_string()).or_default();
        recent.retain(|at| *at > now - WINDOW);
        let result = use_it(recent);
        if recent.is_empty() {
            failures.remove(key as &str);
        }
        result
    }

    /// True once `max` failures for this key fall inside the window.
    pub fn is_blocked(&self, key: &str, now: DateTime<Utc>) -> bool {
        self.with_recent(key, now, |recent| recent.len() >= self.max)
    }

    pub fn record_failure(&self, key: &str, now: DateTime<Utc>) {
        self.with_recent(key, now, |recent| recent.push(now));
    }

    pub fn reset(&self, key: &str, now: DateTime<Utc>) {
        self.with_recent(key, now, Vec::clear);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_until_the_window_passes() {
        let limiter = Limiter::new(2);
        let start: DateTime<Utc> = "2026-12-08T12:00:00Z".parse().unwrap();
        limiter.record_failure("a", start);
        assert!(!limiter.is_blocked("a", start));
        limiter.record_failure("a", start + Duration::minutes(1));
        assert!(limiter.is_blocked("a", start + Duration::minutes(14)) && !limiter.is_blocked("b", start));
        assert!(!limiter.is_blocked("a", start + Duration::minutes(15)));
        limiter.record_failure("a", start + Duration::minutes(15));
        limiter.reset("a", start + Duration::minutes(15));
        assert!(!limiter.is_blocked("a", start + Duration::minutes(15)));
    }
}
