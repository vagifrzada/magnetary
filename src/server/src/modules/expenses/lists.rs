//! How a month's bill list is stored.

use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::bills::{BILL_COLUMNS, BillRow};
use crate::db::Conn;
use crate::errors::Res;
use crate::lists::{EnsureMode, Ensured, ListCandidate, PeriodListStore, ensure_period};
use crate::scope::Scope;
use crate::shared::periods::PeriodKind;
use crate::shared::schedules::{ListSchedule, PeriodState, period_state};

/// A bill that may fill a month.
pub struct BillCandidate {
    pub bill: BillRow,
    schedule: ListSchedule,
}

impl BillCandidate {
    /// The date the bill falls due in `month`; it is on every due candidate's month.
    pub fn due_date(&self, month: &str) -> Option<String> {
        self.schedule.occurrence_in(month)
    }
}

impl ListCandidate for BillCandidate {
    fn schedule(&self) -> &ListSchedule {
        &self.schedule
    }

    fn active_from(&self) -> Option<&str> {
        self.bill.active_from.as_deref()
    }
}

/// The month lists' store for the list toolkit. Candidates are the bills not archived, by name then id. Each missing
/// row copies the bill's fields and is stored in one statement: the unique (bill_id, month) index decides which of
/// several concurrent callers stores a row.
struct BillsStore {
    scope: Scope,
    lock_bills: bool,
}

impl PeriodListStore for BillsStore {
    type Candidate = BillCandidate;
    const KIND: PeriodKind = PeriodKind::Month;

    async fn candidates(&self, conn: &mut Conn) -> Res<Vec<BillCandidate>> {
        let lock = if self.lock_bills { "for share" } else { "" };
        let rows = sqlx::query(crate::sql!(
            "select {BILL_COLUMNS} from bills where user_id = $1 and archived_at is null order by name, id {lock}"
        ))
        .bind(self.scope.user_id)
        .fetch_all(conn)
        .await?;
        let candidate = |row| {
            let bill = BillRow::from_row(row)?;
            Ok(BillCandidate { schedule: bill.schedule(), bill })
        };
        rows.iter().map(candidate).collect()
    }

    async fn insert_missing(&self, conn: &mut Conn, month: &str, due: &[BillCandidate]) -> Res<u64> {
        let bills = || due.iter().map(|candidate| &candidate.bill);
        let stored = sqlx::query(
            "insert into month_bills
               (user_id, month, bill_id, name, amount_minor, currency, category_id, account_id, due_date)
             select $1, $2, due.* from
               unnest($3::uuid[], $4::text[], $5::bigint[], $6::text[], $7::uuid[], $8::uuid[], $9::text[]::date[]) due
             on conflict (bill_id, month) do nothing",
        )
        .bind(self.scope.user_id)
        .bind(month)
        .bind(bills().map(|bill| bill.id).collect::<Vec<_>>())
        .bind(bills().map(|bill| bill.name.clone()).collect::<Vec<_>>())
        .bind(bills().map(|bill| bill.amount_minor).collect::<Vec<_>>())
        .bind(bills().map(|bill| bill.currency.code()).collect::<Vec<_>>())
        .bind(bills().map(|bill| bill.category_id).collect::<Vec<_>>())
        .bind(bills().map(|bill| bill.account_id).collect::<Vec<Option<Uuid>>>())
        .bind(due.iter().map(|candidate| candidate.due_date(month)).collect::<Vec<_>>())
        .execute(conn)
        .await?;
        Ok(stored.rows_affected())
    }
}

/// Stores the month's missing rows when the month is the current one (or, when acting, a future one). A future month
/// is stored in a transaction that holds a share lock on the bills it copies, so a bill edit (`patch_bill` takes `for
/// no key update` on its bill, then follows the stored later months) either commits before the copy is read or waits
/// for the month to be stored, and `follow_bill_in_later_months` then updates the new rows. Both take their locks in
/// the bills' own order and never wait for each other's month rows, so they cannot deadlock.
pub async fn ensure_month(
    conn: &mut Conn,
    scope: Scope,
    month: &str,
    today: &str,
    mode: EnsureMode,
) -> Res<Ensured<BillCandidate>> {
    if mode == EnsureMode::Act && period_state(PeriodKind::Month, month, today) == PeriodState::Future {
        let mut tx = conn.begin().await?;
        let store = BillsStore { scope, lock_bills: true };
        let ensured = ensure_period(&mut tx, &store, month, today, mode).await?;
        tx.commit().await?;
        return Ok(ensured);
    }
    ensure_period(conn, &BillsStore { scope, lock_bills: false }, month, today, mode).await
}
