//! A day's to-dos: the stored rows, and how they show on one day.

use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use super::sub_items::SubItemView;

/// The columns of a `DayItemRow`.
pub const DAY_ITEM: &str = "id, created_for::text, text, sub_items, completed_on::text, completed_at, position,
    template_item_id, dropped_at is not null as dropped, archived_for::text";

#[derive(Clone, Debug, PartialEq, FromRow)]
pub struct DayItemRow {
    pub id: Uuid,
    pub created_for: String,
    pub text: String,
    #[sqlx(json)]
    pub sub_items: Vec<SubItemView>,
    pub completed_on: Option<String>,
    /// The moment the to-do was ticked (None before the column existed, and while it is not ticked).
    pub completed_at: Option<DateTime<Utc>>,
    pub position: i32,
    /// The template item the row was copied from; None for a one-off to-do.
    pub template_item_id: Option<Uuid>,
    pub dropped: bool,
    /// The day whose checklist was archived with this to-do in it; None while it is live.
    pub archived_for: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayItemView {
    pub id: String,
    pub text: String,
    pub done: bool,
    /// The date the item was created for when it is carried over from an earlier day.
    pub carried_from: Option<String>,
    pub template_item_id: Option<Uuid>,
    /// Not stored yet: a future day's item computed from the templates. Its id is `preview:<template_item_id>`.
    pub preview: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sub_items: Vec<SubItemView>,
}

impl DayItemRow {
    /// The to-do by itself: done means ticked on any day, and it is not shown as carried, as there is no day to measure
    /// against.
    pub fn view(&self) -> DayItemView {
        DayItemView {
            id: self.id.to_string(),
            text: self.text.clone(),
            done: self.completed_on.is_some(),
            carried_from: None,
            template_item_id: self.template_item_id,
            preview: false,
            sub_items: self.sub_items.clone(),
        }
    }

    /// The to-do as it shows on `date`.
    pub fn view_on(&self, date: &str) -> DayItemView {
        DayItemView {
            done: self.completed_on.as_deref() == Some(date),
            carried_from: (self.created_for != date).then(|| self.created_for.clone()),
            ..self.view()
        }
    }
}

/// The checklist of one day. Own items were created for `date`. Carried items were created earlier and are still
/// pending on `date` (open, or ticked on `date` or later); they never appear on a day after `today`. An item counts
/// as done only on the day it was ticked, so it still shows open on the days it was pending. Only one-off to-dos carry:
/// a template to-do stays on its own day.
pub fn day_view<'a>(rows: impl IntoIterator<Item = &'a DayItemRow>, date: &str, today: &str) -> Vec<DayItemView> {
    let pending = |row: &DayItemRow| row.completed_on.as_deref().is_none_or(|ticked| ticked >= date);
    let (mut own, mut carried) = (vec![], vec![]);
    for row in rows {
        if row.created_for == date {
            own.push(row);
        } else if date <= today && row.template_item_id.is_none() && row.created_for.as_str() < date && pending(row) {
            carried.push(row);
        }
    }
    carried.sort_by(|a, b| a.created_for.cmp(&b.created_for).then(a.position.cmp(&b.position)));
    own.sort_by_key(|row| row.position);
    carried.into_iter().chain(own).map(|row| row.view_on(date)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(id: u128, created_for: &str, completed_on: Option<&str>, position: i32) -> DayItemRow {
        DayItemRow {
            id: Uuid::from_u128(id),
            created_for: created_for.into(),
            text: format!("Item {id}"),
            sub_items: vec![],
            completed_on: completed_on.map(String::from),
            completed_at: None,
            position,
            template_item_id: None,
            dropped: false,
            archived_for: None,
        }
    }

    /// `<id>:<x when done>:<carried from>` for each to-do the day shows.
    fn shown(rows: &[DayItemRow], date: &str, today: &str) -> Vec<String> {
        day_view(rows, date, today)
            .iter()
            .map(|item| {
                let id = item.id.parse::<Uuid>().unwrap().as_u128();
                let done = if item.done { "x" } else { "o" };
                format!("{id}:{done}:{}", item.carried_from.as_deref().unwrap_or("-"))
            })
            .collect()
    }

    fn week() -> Vec<DayItemRow> {
        vec![
            row(1, "2026-12-05", None, 0),
            row(2, "2026-12-08", None, 0),
            row(3, "2026-12-07", Some("2026-12-07"), 1),
            row(4, "2026-12-06", Some("2026-12-08"), 0),
        ]
    }

    #[test]
    fn open_one_offs_carry_until_they_are_ticked() {
        assert_eq!(shown(&week(), "2026-12-08", "2026-12-08"), ["1:o:2026-12-05", "4:x:2026-12-06", "2:o:-"]);
        assert_eq!(shown(&week(), "2026-12-07", "2026-12-08"), ["1:o:2026-12-05", "4:o:2026-12-06", "3:x:-"]);
        assert_eq!(shown(&week(), "2026-12-09", "2026-12-09"), ["1:o:2026-12-05", "2:o:2026-12-08"]);
        assert!(shown(&week(), "2026-12-04", "2026-12-08").is_empty());
    }

    #[test]
    fn a_future_day_shows_only_its_own() {
        let mut rows = week();
        rows.push(row(5, "2026-12-10", None, 0));
        assert!(shown(&rows, "2026-12-09", "2026-12-08").is_empty());
        assert_eq!(shown(&rows, "2026-12-10", "2026-12-08"), ["5:o:-"]);
    }

    #[test]
    fn a_template_to_do_stays_on_its_day() {
        let routine = DayItemRow { template_item_id: Some(Uuid::from_u128(9)), ..row(1, "2026-12-08", None, 0) };
        let rows = [routine, row(2, "2026-12-08", None, 1)];
        assert_eq!(shown(&rows, "2026-12-08", "2026-12-09"), ["1:o:-", "2:o:-"]);
        assert_eq!(shown(&rows, "2026-12-09", "2026-12-09"), ["2:o:2026-12-08"]);
    }

    #[test]
    fn carried_items_go_by_day_then_position_and_own_ones_after_them() {
        let rows = [
            row(5, "2026-12-08", None, 2),
            row(4, "2026-12-08", None, 1),
            row(3, "2026-12-07", None, 0),
            row(2, "2026-12-06", None, 1),
            row(1, "2026-12-06", None, 0),
        ];
        let ids: Vec<String> = shown(&rows, "2026-12-08", "2026-12-08").iter().map(|item| item[..1].into()).collect();
        assert_eq!(ids, ["1", "2", "3", "4", "5"]);
    }
}
