//! Brings one wallet up to date with its chains: what it holds, its transfers and their prices.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use super::chain::{Chain, Family};
use super::evm::EvmProvider;
use super::prices::{PriceClient, price_id, unique};
use super::solana::SolanaProvider;
use super::types::{ChainTransfer, CryptoError, HistoryPage, Holding};
use super::units::usd_minor_of;
use crate::clock::Clock;
use crate::errors::Res;

/// Most history pages one run reads; the rest waits for the next run, so one big wallet does not hold up the queue.
const MAX_HISTORY_PAGES: u32 = 50;
/// Most transfers or token ids priced in one call.
const PRICE_BATCH: i64 = 100;
const GENERIC_ERROR: &str = "Couldn’t sync. Try again later.";
const STUCK_ERROR: &str = "The provider’s history stopped moving forward. Try again later.";

pub struct Syncer {
    pub db: PgPool,
    pub clock: Clock,
    pub solana: SolanaProvider,
    pub evm: EvmProvider,
    pub prices: PriceClient,
}

/// A wallet's chain while it is synced.
struct Target<'a> {
    wallet: Uuid,
    user: Uuid,
    family: Family,
    address: &'a str,
    chain: Chain,
}

/// The text a chain row shows: a provider's own message, or a generic one for anything unexpected, which is logged.
fn message_of(error: &CryptoError, target: &Target) -> String {
    if let CryptoError::Other(error) = error {
        eprintln!("[sync] wallet {} {} sync failed: {error}", target.wallet, target.chain);
        return GENERIC_ERROR.to_string();
    }
    error.to_string()
}

/// A page that is not done but leaves no new cursor is no progress, so a provider that repeats itself ends in `error`
/// instead of queuing the wallet again forever.
fn check_progress(page: &HistoryPage, cursor: Option<&str>) -> Result<(), CryptoError> {
    let stuck = !page.done && (page.cursor.is_none() || page.cursor.as_deref() == cursor);
    if stuck { Err(CryptoError::provider(STUCK_ERROR)) } else { Ok(()) }
}

/// What the test's fake provider answers. None outside a test's request.
#[cfg(feature = "test-hooks")]
async fn faked<T: serde::de::DeserializeOwned>(
    call: &str,
    target: &Target<'_>,
    cursor: Option<&str>,
) -> Option<Result<T, CryptoError>> {
    let ask = serde_json::json!({ "family": target.family, "address": target.address, "chain": target.chain, "cursor": cursor });
    let answer = crate::test_hooks::fake_chain(call, ask).await?;
    Some(match (answer["error"].as_str(), answer["kind"].as_str()) {
        (Some(message), Some("provider")) => Err(CryptoError::provider(message)),
        (Some(message), _) => Err(CryptoError::Other(crate::errors::ApiError::other(message))),
        _ => serde_json::from_value(answer).map_err(|error| CryptoError::Other(crate::errors::ApiError::other(error))),
    })
}

/// A holding's price and value. A value too large to store makes the token unpriced, not the whole chain a failure.
fn priced(raw: &str, decimals: i32, price: Option<f64>) -> (Option<f64>, Option<i64>) {
    let value = price.and_then(|price| usd_minor_of(raw, decimals, price));
    (price.filter(|_| value.is_some()), value)
}

impl Syncer {
    /// Syncs every chain of a wallet. True when a chain stopped at the page limit with history left, so the wallet
    /// needs another run.
    pub async fn sync_wallet(&self, wallet: Uuid) -> bool {
        self.sync_chains(wallet).await.unwrap_or_else(|error| {
            eprintln!("[sync] wallet sync failed: {error}");
            false
        })
    }

    async fn sync_chains(&self, wallet: Uuid) -> Res<bool> {
        let found: Option<(Uuid, Family, String, bool)> = sqlx::query_as(
            "select w.user_id, w.family, w.address, a.archived
             from wallets w join accounts a on a.id = w.account_id where w.account_id = $1",
        )
        .bind(wallet)
        .fetch_optional(&self.db)
        .await?;
        let Some((user, family, address, archived)) = found else { return Ok(false) };
        // A wallet archived while it waited is not synced, and its `queued` chains rest as `ok`; everything else stays,
        // so an archived wallet never keeps the web polling for a sync that will not come.
        if archived {
            sqlx::query("update wallet_chains set status = 'ok' where wallet_id = $1 and status = 'queued'")
                .bind(wallet)
                .execute(&self.db)
                .await?;
            return Ok(false);
        }
        let cursors: HashMap<Chain, Option<String>> = sqlx::query_as::<_, (Chain, Option<String>)>(
            "select chain, cursor from wallet_chains where wallet_id = $1",
        )
        .bind(wallet)
        .fetch_all(&self.db)
        .await?
        .into_iter()
        .collect();
        let mut more = false;
        for chain in Chain::ALL {
            let Some(cursor) = cursors.get(&chain) else { continue };
            let target = Target { wallet, user, family, address: &address, chain };
            sqlx::query("update wallet_chains set status = 'syncing' where wallet_id = $1 and chain = $2")
                .bind(wallet)
                .bind(chain)
                .execute(&self.db)
                .await?;
            match self.sync_chain(&target, cursor.clone()).await {
                Ok(caught_up) => more |= !caught_up,
                Err(error) => {
                    sqlx::query(
                        "update wallet_chains set status = 'error', error = $3 where wallet_id = $1 and chain = $2",
                    )
                    .bind(wallet)
                    .bind(chain)
                    .bind(message_of(&error, &target))
                    .execute(&self.db)
                    .await?;
                }
            }
        }
        Ok(more)
    }

    /// Returns whether the chain is caught up. One with history left waits for its next turn as `queued`, not `ok`.
    async fn sync_chain(&self, target: &Target<'_>, cursor: Option<String>) -> Result<bool, CryptoError> {
        self.sync_holdings(target).await?;
        let caught_up = self.sync_history(target, cursor).await?;
        self.price_transfers(target).await?;
        sqlx::query(
            "update wallet_chains set status = $3, last_synced_at = $4, error = null where wallet_id = $1 and chain = $2",
        )
        .bind(target.wallet)
        .bind(target.chain)
        .bind(if caught_up { "ok" } else { "queued" })
        .bind(self.clock.now())
        .execute(&self.db)
        .await?;
        Ok(caught_up)
    }

    async fn holdings(&self, target: &Target<'_>) -> Result<Vec<Holding>, CryptoError> {
        #[cfg(feature = "test-hooks")]
        if let Some(holdings) = faked("holdings", target, None).await {
            return holdings;
        }
        match target.family {
            Family::Solana => self.solana.holdings(target.address).await,
            Family::Evm => self.evm.holdings(target.address, target.chain).await,
        }
    }

    async fn history_page(&self, target: &Target<'_>, cursor: Option<&str>) -> Result<HistoryPage, CryptoError> {
        #[cfg(feature = "test-hooks")]
        if let Some(page) = faked("history", target, cursor).await {
            return page;
        }
        match target.family {
            Family::Solana => self.solana.history_page(target.address, cursor).await,
            Family::Evm => self.evm.history_page(target.address, target.chain, cursor).await,
        }
    }

    /// Replaces what the chain holds with what the provider reports now, priced. A failure before the write keeps the
    /// old rows.
    async fn sync_holdings(&self, target: &Target<'_>) -> Result<(), CryptoError> {
        let holdings = self.holdings(target).await?;
        let ids: Vec<String> = holdings.iter().map(|holding| price_id(target.chain, &holding.token)).collect();
        let quotes = self.prices.current(&ids).await?;
        let updated_at = self.clock.now();
        let mut tx = self.db.begin().await?;
        sqlx::query("delete from wallet_tokens where wallet_id = $1 and chain = $2")
            .bind(target.wallet)
            .bind(target.chain)
            .execute(&mut *tx)
            .await?;
        for (holding, id) in holdings.iter().zip(&ids) {
            let (price, value) = priced(&holding.amount_raw, holding.decimals, quotes.get(id).copied());
            sqlx::query(
                "insert into wallet_tokens (wallet_id, user_id, chain, token, symbol, name, decimals, logo, amount_raw,
                   price_usd, value_usd_minor, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9::numeric, $10, $11, $12)",
            )
            .bind(target.wallet)
            .bind(target.user)
            .bind(target.chain)
            .bind(&holding.token)
            .bind(&holding.symbol)
            .bind(&holding.name)
            .bind(holding.decimals)
            .bind(&holding.logo)
            .bind(&holding.amount_raw)
            .bind(price)
            .bind(value)
            .bind(updated_at)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// Stores history page by page, saving the cursor with each page, until the provider is caught up or the page
    /// limit. Returns whether it is caught up.
    async fn sync_history(&self, target: &Target<'_>, mut cursor: Option<String>) -> Result<bool, CryptoError> {
        for _ in 0..MAX_HISTORY_PAGES {
            let mut page = self.history_page(target, cursor.as_deref()).await?;
            // Checked before anything is stored, so a page with no cursor cannot wipe the saved position.
            check_progress(&page, cursor.as_deref())?;
            self.fill_symbols(target, &mut page.transfers).await?;
            let mut tx = self.db.begin().await?;
            // Providers re-read the block or slot they stopped at, so repeats are expected.
            for transfer in &page.transfers {
                sqlx::query(
                    "insert into wallet_transfers (wallet_id, user_id, chain, tx_id, seq, token, symbol, decimals,
                       direction, amount_raw, at)
                     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::numeric, $11) on conflict do nothing",
                )
                .bind(target.wallet)
                .bind(target.user)
                .bind(target.chain)
                .bind(&transfer.tx_id)
                .bind(&transfer.seq)
                .bind(&transfer.token)
                .bind(&transfer.symbol)
                .bind(transfer.decimals)
                .bind(transfer.direction)
                .bind(&transfer.amount_raw)
                .bind(transfer.at)
                .execute(&mut *tx)
                .await?;
            }
            sqlx::query(
                "update wallet_chains set cursor = $3, history_done = history_done or $4
                 where wallet_id = $1 and chain = $2",
            )
            .bind(target.wallet)
            .bind(target.chain)
            .bind(&page.cursor)
            .bind(page.done)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            if page.done {
                return Ok(true);
            }
            cursor = page.cursor;
        }
        Ok(false)
    }

    /// Fills a blank symbol from what the wallet holds now, else from the token cache; with neither it stays blank.
    async fn fill_symbols(&self, target: &Target<'_>, transfers: &mut [ChainTransfer]) -> Result<(), CryptoError> {
        let blank = unique(transfers.iter().filter(|t| t.symbol.is_empty()).map(|t| t.token.clone()));
        if blank.is_empty() {
            return Ok(());
        }
        // The wallet's own come last, so they win over the cache.
        let known: Vec<(String, String)> = sqlx::query_as(
            "select token, symbol from (
               select token, symbol, 1 as rank from token_meta where chain = $2 and token = any($3)
               union all
               select token, symbol, 2 from wallet_tokens where wallet_id = $1 and chain = $2 and token = any($3)
             ) known where symbol <> '' order by rank",
        )
        .bind(target.wallet)
        .bind(target.chain)
        .bind(&blank)
        .fetch_all(&self.db)
        .await?;
        let symbols: HashMap<String, String> = known.into_iter().collect();
        for transfer in transfers.iter_mut().filter(|t| t.symbol.is_empty()) {
            transfer.symbol = symbols.get(&transfer.token).cloned().unwrap_or_default();
        }
        Ok(())
    }

    /// Prices the chain's pending transfers at their time. One that has no price is marked missing and not asked again.
    async fn price_transfers(&self, target: &Target<'_>) -> Result<(), CryptoError> {
        #[derive(FromRow)]
        struct Pending {
            id: Uuid,
            token: String,
            decimals: i32,
            amount_raw: String,
            at: DateTime<Utc>,
        }
        loop {
            let batch: Vec<Pending> = sqlx::query_as(
                "select id, token, decimals, amount_raw::text, at from wallet_transfers
                 where wallet_id = $1 and chain = $2 and price_status = 'pending' order by at limit $3",
            )
            .bind(target.wallet)
            .bind(target.chain)
            .bind(PRICE_BATCH)
            .fetch_all(&self.db)
            .await?;
            if batch.is_empty() {
                return Ok(());
            }
            let wanted: Vec<_> = batch.iter().map(|t| (price_id(target.chain, &t.token), t.at)).collect();
            let quotes = self.prices.historical(&wanted).await?;
            let values: Vec<Option<i64>> = batch
                .iter()
                .zip(&wanted)
                .map(|(t, want)| usd_minor_of(&t.amount_raw, t.decimals, *quotes.get(want)?))
                .collect();
            sqlx::query(
                "update wallet_transfers t set usd_minor = priced.usd_minor,
                   price_status = case when priced.usd_minor is null then 'missing' else 'priced' end
                 from unnest($1::uuid[], $2::int8[]) as priced(id, usd_minor) where t.id = priced.id",
            )
            .bind(batch.iter().map(|t| t.id).collect::<Vec<_>>())
            .bind(values)
            .execute(&self.db)
            .await?;
        }
    }
}

/// Re-prices every stored token, `PRICE_BATCH` ids per call. A token the reply has no quote for keeps its stored price
/// and value, so one missed quote does not zero it; only a full wallet sync may clear a price. A row whose amount
/// changed since it was read is left for that sync's own pricing.
pub async fn refresh_prices(db: &PgPool, prices: &PriceClient) -> Res<()> {
    let rows: Vec<(Uuid, Chain, String, i32, String)> =
        sqlx::query_as("select wallet_id, chain, token, decimals, amount_raw::text from wallet_tokens")
            .fetch_all(db)
            .await?;
    let ids = unique(rows.iter().map(|(_, chain, token, ..)| price_id(*chain, token)));
    for chunk in ids.chunks(PRICE_BATCH as usize) {
        let quotes = prices.current(chunk).await?;
        for (wallet, chain, token, decimals, amount_raw) in &rows {
            let Some(quote) = quotes.get(&price_id(*chain, token)) else { continue };
            let (price, value) = priced(amount_raw, *decimals, Some(*quote));
            sqlx::query(
                "update wallet_tokens set price_usd = $5, value_usd_minor = $6
                 where wallet_id = $1 and chain = $2 and token = $3 and amount_raw = $4::numeric",
            )
            .bind(wallet)
            .bind(chain)
            .bind(token)
            .bind(amount_raw)
            .bind(price)
            .bind(value)
            .execute(db)
            .await?;
        }
    }
    Ok(())
}

/// Every wallet that is not archived.
pub async fn active_wallets(db: &PgPool) -> Res<Vec<Uuid>> {
    let wallets = "select w.account_id from wallets w join accounts a on a.id = w.account_id where not a.archived";
    Ok(sqlx::query_scalar(wallets).fetch_all(db).await?)
}

/// Wallets whose history is not fully loaded or whose last run was cut short, so a restart picks them up again.
pub async fn unfinished_wallets(db: &PgPool) -> Res<HashSet<Uuid>> {
    let wallets = "select c.wallet_id from wallet_chains c join accounts a on a.id = c.wallet_id
                   where not a.archived and (not c.history_done or c.status in ('queued', 'syncing'))";
    Ok(sqlx::query_scalar(wallets).fetch_all(db).await?.into_iter().collect())
}

/// Settles the chains a restart left in `queued` or `syncing`, so no wallet waits forever. An archived wallet's chains
/// rest as `ok`. An active wallet's `syncing` chains go back to `queued` when the jobs run, because the wallet sync's
/// start-up pass queues them again; with the jobs off nothing would, so its `queued` and `syncing` chains become an
/// error that says so, and Refresh works again. `ok` and `error` chains stay as they are.
pub async fn settle_chains_at_boot(db: &PgPool, jobs_enabled: bool) -> Res<()> {
    sqlx::query(
        "update wallet_chains set status = 'ok'
         where status in ('queued', 'syncing') and wallet_id in (select id from accounts where archived)",
    )
    .execute(db)
    .await?;
    // Only active wallets are left waiting now.
    let active = if jobs_enabled {
        "update wallet_chains set status = 'queued' where status = 'syncing'"
    } else {
        "update wallet_chains set status = 'error', error = 'The last sync was interrupted. Refresh to try again.'
         where status in ('queued', 'syncing')"
    };
    sqlx::query(active).execute(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::errors::ApiError;

    #[test]
    fn a_page_must_move_the_cursor_or_be_done() {
        let page =
            |cursor: Option<&str>, done| HistoryPage { transfers: vec![], cursor: cursor.map(String::from), done };
        for (page, cursor) in [
            (page(Some("c1"), false), None),
            (page(Some("c2"), false), Some("c1")),
            (page(Some("c1"), true), Some("c1")),
            (page(None, true), None),
        ] {
            assert!(check_progress(&page, cursor).is_ok(), "{page:?}");
        }
        for (page, cursor) in
            [(page(Some("c1"), false), Some("c1")), (page(None, false), Some("c1")), (page(None, false), None)]
        {
            assert_eq!(check_progress(&page, cursor).unwrap_err().to_string(), STUCK_ERROR);
        }
    }

    #[test]
    fn only_a_providers_own_message_is_shown() {
        let target = Target {
            wallet: Uuid::nil(),
            user: Uuid::nil(),
            family: Family::Solana,
            address: "",
            chain: Chain::Solana,
        };
        let shown = |error| message_of(&error, &target);
        assert_eq!(shown(CryptoError::provider("Alchemy is busy.")), "Alchemy is busy.");
        assert_eq!(shown(CryptoError::MissingKey("Add a key.")), "Add a key.");
        assert_eq!(shown(ApiError::other("password authentication failed").into()), GENERIC_ERROR);
    }

    #[test]
    fn a_value_too_large_to_store_leaves_a_token_unpriced() {
        assert_eq!(priced("2000000000", 9, Some(150.0)), (Some(150.0), Some(30_000)));
        assert_eq!(priced("1000000000000000000", 9, Some(1e12)), (None, None));
        assert_eq!(priced("5000000", 6, None), (None, None));
    }
}
