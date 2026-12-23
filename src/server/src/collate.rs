//! Names in the order people expect ("apple" before "Banana"), the same order the browser's `localeCompare` gives.

use std::cmp::Ordering;
use std::sync::LazyLock;

use icu_collator::options::CollatorOptions;
use icu_collator::{Collator, CollatorBorrowed};
use icu_locale_core::locale;

static COLLATOR: LazyLock<CollatorBorrowed<'static>> = LazyLock::new(|| {
    Collator::try_new(locale!("en-US").into(), CollatorOptions::default()).expect("the collation data is built in")
});

pub fn compare(a: &str, b: &str) -> Ordering {
    COLLATOR.compare(a, b)
}

#[cfg(test)]
mod tests {
    use super::compare;

    #[test]
    fn ignores_case_before_letters() {
        let mut names = vec!["Zebra", "apple", "Əli", "Banana", "éclair", "Apple", "zoo"];
        names.sort_by(|a, b| compare(a, b));
        assert_eq!(names, ["apple", "Apple", "Banana", "éclair", "Əli", "Zebra", "zoo"]);
    }
}
