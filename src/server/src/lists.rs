//! When a period's stored list is filled. Checklist (days) and Expenses (months) both give this toolkit their
//! candidates and a store; the rules for past, current and future periods live here once.

use crate::db::Conn;
use crate::errors::Res;
use crate::shared::periods::PeriodKind;
use crate::shared::schedules::{ListSchedule, PeriodState, is_active_in, period_state};

pub trait ListCandidate {
    fn schedule(&self) -> &ListSchedule;
    /// The later of the template's and the item's start; None while the template is switched off.
    fn active_from(&self) -> Option<&str>;
}

#[allow(async_fn_in_trait)]
pub trait PeriodListStore {
    type Candidate: ListCandidate;
    const KIND: PeriodKind;

    /// Every candidate in list order: items not archived, of templates not archived.
    async fn candidates(&self, conn: &mut Conn) -> Res<Vec<Self::Candidate>>;

    /// Stores a row for each candidate that has none in the period (a dropped row counts as one), after the period's
    /// other rows, in the given order; safe under concurrent calls (unique index, `on conflict do nothing`). Returns
    /// how many rows it stored.
    async fn insert_missing(&self, conn: &mut Conn, key: &str, due: &[Self::Candidate]) -> Res<u64>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnsureMode {
    Read,
    Act,
}

pub struct Ensured<C> {
    pub state: PeriodState,
    pub due: Vec<C>,
    pub stored: u64,
}

/// The candidates active in the period whose schedule falls in it, in their order.
pub fn due_candidates<C: ListCandidate>(candidates: Vec<C>, kind: PeriodKind, key: &str) -> Vec<C> {
    candidates
        .into_iter()
        .filter(|c| is_active_in(c.active_from(), kind, key) && c.schedule().occurrence_in(key).is_some())
        .collect()
}

/// past: reads and stores nothing. current: stores the missing due rows in either mode. future: `Read` only returns
/// the due candidates (the preview); `Act` stores them too.
pub async fn ensure_period<S: PeriodListStore>(
    conn: &mut Conn,
    store: &S,
    key: &str,
    today: &str,
    mode: EnsureMode,
) -> Res<Ensured<S::Candidate>> {
    let state = period_state(S::KIND, key, today);
    if state == PeriodState::Past {
        return Ok(Ensured { state, due: vec![], stored: 0 });
    }
    let due = due_candidates(store.candidates(conn).await?, S::KIND, key);
    if due.is_empty() || (state == PeriodState::Future && mode == EnsureMode::Read) {
        return Ok(Ensured { state, due, stored: 0 });
    }
    let stored = store.insert_missing(conn, key, &due).await?;
    Ok(Ensured { state, due, stored })
}
