//! The one source of "now" and "today". Nothing else reads the time (but for the job runner,
//! which waits for real minutes), so each person's day follows their zone.

use chrono::{DateTime, FixedOffset, Offset, TimeZone, Timelike, Utc};
use chrono_tz::Tz;

/// An IANA zone, or a plain offset such as `+04:00` (the browser accepts both).
#[derive(Clone, Copy, Debug)]
pub enum Zone {
    Named(Tz),
    Offset(FixedOffset),
}

impl Zone {
    /// None for a name no zone has. Names are matched without case, as the browser does.
    pub fn parse(name: &str) -> Option<Zone> {
        if let Ok(tz) = Tz::from_str_insensitive(name) {
            return Some(Zone::Named(tz));
        }
        let sign = match name.as_bytes().first()? {
            b'+' => 1,
            b'-' => -1,
            _ => return None,
        };
        let digits: String = name[1..].chars().filter(|c| *c != ':').collect();
        let shaped = matches!((name.len(), digits.len()), (3, 2) | (5, 4) | (6, 4))
            && (name.len() != 6 || name.as_bytes()[3] == b':')
            && digits.bytes().all(|b| b.is_ascii_digit());
        if !shaped {
            return None;
        }
        let hours: i32 = digits[..2].parse().ok()?;
        let minutes: i32 = digits.get(2..4).map_or(Ok(0), str::parse).ok()?;
        if hours > 23 || minutes > 59 {
            return None;
        }
        FixedOffset::east_opt(sign * (hours * 3600 + minutes * 60)).map(Zone::Offset)
    }

    pub fn local(&self, moment: DateTime<Utc>) -> DateTime<FixedOffset> {
        match self {
            Zone::Named(tz) => {
                let offset = tz.offset_from_utc_datetime(&moment.naive_utc()).fix();
                moment.with_timezone(&offset)
            }
            Zone::Offset(offset) => moment.with_timezone(offset),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Clock {
    zone: Zone,
    fixed: Option<DateTime<Utc>>,
}

impl Clock {
    /// The system clock read in `zone`.
    pub fn system(zone: Zone) -> Clock {
        Clock { zone, fixed: None }
    }

    /// A clock that stands still at `now`, for unit tests.
    pub fn fixed(now: DateTime<Utc>, zone: Zone) -> Clock {
        Clock { zone, fixed: Some(now) }
    }

    /// The same moments read in another zone.
    pub fn zoned(&self, zone: Zone) -> Clock {
        Clock { zone, fixed: self.fixed }
    }

    /// Now, in whole milliseconds (what the API shows and the database compares).
    pub fn now(&self) -> DateTime<Utc> {
        #[cfg(feature = "test-hooks")]
        if let Some(now) = crate::test_hooks::now() {
            return now;
        }
        let now = self.fixed.unwrap_or_else(Utc::now);
        DateTime::from_timestamp_millis(now.timestamp_millis()).expect("now is in range")
    }

    /// The calendar date now in the clock's zone, YYYY-MM-DD.
    pub fn today(&self) -> String {
        self.day_of(self.now())
    }

    /// The calendar date of `moment` in the clock's zone, YYYY-MM-DD.
    pub fn day_of(&self, moment: DateTime<Utc>) -> String {
        self.zone.local(moment).format("%Y-%m-%d").to_string()
    }

    /// Minutes since midnight now, in the clock's zone (0 to 1439).
    pub fn minute_of_day(&self) -> u32 {
        self.minute_of(self.now())
    }

    /// Minutes since midnight at `moment`, in the clock's zone (0 to 1439).
    pub fn minute_of(&self, moment: DateTime<Utc>) -> u32 {
        let local = self.zone.local(moment);
        local.hour() * 60 + local.minute()
    }

    pub fn zone(&self) -> Zone {
        self.zone
    }
}

/// `2026-12-08T12:00:00.000Z`, as JavaScript's `toISOString` writes it.
pub fn iso(moment: DateTime<Utc>) -> String {
    moment.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> DateTime<Utc> {
        text.parse().unwrap()
    }

    #[test]
    fn today_is_the_date_in_the_zone() {
        let late = at("2026-12-08T21:30:00Z");
        assert_eq!(Clock::fixed(late, Zone::parse("Asia/Baku").unwrap()).today(), "2026-12-09");
        assert_eq!(Clock::fixed(late, Zone::parse("utc").unwrap()).today(), "2026-12-08");
        assert_eq!(Clock::fixed(late, Zone::parse("America/New_York").unwrap()).minute_of_day(), 16 * 60 + 30);
    }

    #[test]
    fn zones_are_iana_names_or_offsets() {
        for good in ["Asia/Baku", "asia/baku", "UTC", "+04:00", "-0330", "+04"] {
            assert!(Zone::parse(good).is_some(), "{good}");
        }
        for bad in ["", "X/Y", "+4", "+25:00", "04:00", "+04:0"] {
            assert!(Zone::parse(bad).is_none(), "{bad}");
        }
    }
}
