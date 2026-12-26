//! Wallets as the API shows them, and what they are worth.

use std::collections::HashMap;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use super::chain::{Chain, Family, TokenMode};
use super::roi::{RoiView, roi_of};
use super::types::Direction;
use super::units::raw_to_decimal;
use crate::clock::iso;
use crate::collate::compare;
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::modules::money::public::{RateBook, load_rate_book};
use crate::scope::Scope;
use crate::shared::money::Currency;

/// Money fields are integer minor units in the requested display currency.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WalletView {
    pub id: Uuid,
    pub label: String,
    family: Family,
    address: String,
    archived: bool,
    chains: Vec<ChainView>,
    value_minor: i64,
    pub roi: RoiView,
    hidden_count: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChainView {
    chain: Chain,
    /// `queued`, `syncing`, `ok` or `error`.
    status: String,
    error: Option<String>,
    last_synced_at: Option<String>,
    history_done: bool,
    transfers: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TokenView {
    chain: Chain,
    token: String,
    symbol: String,
    name: String,
    amount: String,
    price_usd: Option<f64>,
    value_minor: Option<i64>,
    mode: TokenMode,
    visible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    logo: Option<String>,
}

#[derive(Serialize)]
pub struct WalletDetailView {
    pub wallet: WalletView,
    tokens: Vec<TokenView>,
}

/// Every wallet, and the active ones' total: their summed USD converted once, as on Home, so the two agree to the cent
/// where adding each wallet's converted value could be off by one.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WalletsView {
    wallets: Vec<WalletView>,
    total_minor: i64,
}

#[derive(FromRow)]
struct WalletRow {
    id: Uuid,
    label: String,
    family: Family,
    address: String,
    archived: bool,
}

#[derive(FromRow)]
struct ChainRow {
    wallet_id: Uuid,
    chain: Chain,
    status: String,
    error: Option<String>,
    last_synced_at: Option<DateTime<Utc>>,
    history_done: bool,
}

#[derive(FromRow)]
struct TokenRow {
    wallet_id: Uuid,
    chain: Chain,
    token: String,
    symbol: String,
    name: String,
    decimals: i32,
    logo: Option<String>,
    amount_raw: String,
    price_usd: Option<f64>,
    value_usd_minor: Option<i64>,
    mode: TokenMode,
}

impl TokenRow {
    fn visible(&self) -> bool {
        self.mode.shows(self.value_usd_minor.is_some())
    }
}

/// A wallet's transfers of one token in one direction; `usd_minor` adds up the priced ones.
#[derive(FromRow)]
struct TransferSum {
    wallet_id: Uuid,
    chain: Chain,
    direction: Direction,
    count: i64,
    usd_minor: Option<i64>,
    hidden: bool,
}

/// A wallet with every row its views are built from.
struct Loaded {
    wallet: WalletRow,
    chains: Vec<ChainRow>,
    tokens: Vec<TokenRow>,
    transfers: Vec<TransferSum>,
}

/// The wallets: just `id`, or all of them.
async fn load(conn: &mut Conn, scope: Scope, id: Option<Uuid>) -> Res<Vec<Loaded>> {
    let wallets: Vec<WalletRow> = sqlx::query_as(
        "select w.account_id as id, a.name as label, w.family, w.address, a.archived
         from wallets w join accounts a on a.id = w.account_id
         where w.user_id = $1 and ($2::uuid is null or w.account_id = $2)",
    )
    .bind(scope.user_id)
    .bind(id)
    .fetch_all(&mut *conn)
    .await?;
    let chains: Vec<ChainRow> = sqlx::query_as(
        "select wallet_id, chain, status, error, last_synced_at, history_done from wallet_chains
         where user_id = $1 and ($2::uuid is null or wallet_id = $2)",
    )
    .bind(scope.user_id)
    .bind(id)
    .fetch_all(&mut *conn)
    .await?;
    let tokens: Vec<TokenRow> = sqlx::query_as(
        "select t.wallet_id, t.chain, t.token, t.symbol, t.name, t.decimals, t.logo, t.amount_raw::text, t.price_usd,
           t.value_usd_minor, coalesce(m.mode, 'auto') as mode
         from wallet_tokens t
         left join token_modes m on m.user_id = t.user_id and m.chain = t.chain and m.token = t.token
         where t.user_id = $1 and ($2::uuid is null or t.wallet_id = $2)",
    )
    .bind(scope.user_id)
    .bind(id)
    .fetch_all(&mut *conn)
    .await?;
    let transfers: Vec<TransferSum> = sqlx::query_as(
        "select t.wallet_id, t.chain, t.direction, count(*) as count, sum(t.usd_minor)::bigint as usd_minor,
           m.mode is not distinct from 'hidden' as hidden
         from wallet_transfers t
         left join token_modes m on m.user_id = t.user_id and m.chain = t.chain and m.token = t.token
         where t.user_id = $1 and ($2::uuid is null or t.wallet_id = $2)
         group by t.wallet_id, t.chain, t.token, t.direction, m.mode",
    )
    .bind(scope.user_id)
    .bind(id)
    .fetch_all(conn)
    .await?;

    let place: HashMap<Uuid, usize> = wallets.iter().enumerate().map(|(place, wallet)| (wallet.id, place)).collect();
    let mut loaded: Vec<Loaded> = wallets
        .into_iter()
        .map(|wallet| Loaded { wallet, chains: vec![], tokens: vec![], transfers: vec![] })
        .collect();
    // A wallet added between the queries has rows but no place yet.
    for row in chains {
        if let Some(place) = place.get(&row.wallet_id) {
            loaded[*place].chains.push(row);
        }
    }
    for row in tokens {
        if let Some(place) = place.get(&row.wallet_id) {
            loaded[*place].tokens.push(row);
        }
    }
    for row in transfers {
        if let Some(place) = place.get(&row.wallet_id) {
            loaded[*place].transfers.push(row);
        }
    }
    Ok(loaded)
}

/// Converts USD cents to the display currency at today's rate.
pub struct Display {
    rates: Arc<RateBook>,
    currency: Currency,
    pub today: String,
}

impl Display {
    pub async fn load(conn: &mut Conn, scope: Scope, currency: Currency) -> Res<Display> {
        Ok(Display::new(Arc::new(load_rate_book(conn).await?), scope, currency))
    }

    pub fn new(rates: Arc<RateBook>, scope: Scope, currency: Currency) -> Display {
        Display { rates, currency, today: scope.today() }
    }

    /// Nothing to convert needs no rate, so a new wallet shows in AZN before the first rates arrive.
    pub fn money(&self, usd_minor: i64) -> Res<i64> {
        if usd_minor == 0 { Ok(0) } else { self.rates.convert(usd_minor, Currency::Usd, self.currency, &self.today) }
    }
}

impl Loaded {
    /// What the wallet holds is the visible tokens, with a hand-shown token that has no price adding 0.
    fn view(&self, display: &Display) -> Res<WalletView> {
        let chains = Chain::ALL.iter().filter_map(|chain| self.chains.iter().find(|row| row.chain == *chain));
        let value = self.tokens.iter().filter(|token| token.visible()).filter_map(|token| token.value_usd_minor).sum();
        let counted = self.transfers.iter().filter(|sum| !sum.hidden);
        let roi = roi_of(counted.filter_map(|sum| Some((sum.direction, sum.usd_minor?))), value);
        Ok(WalletView {
            id: self.wallet.id,
            label: self.wallet.label.clone(),
            family: self.wallet.family,
            address: self.wallet.address.clone(),
            archived: self.wallet.archived,
            chains: chains
                .map(|row| ChainView {
                    chain: row.chain,
                    status: row.status.clone(),
                    error: row.error.clone(),
                    last_synced_at: row.last_synced_at.map(iso),
                    history_done: row.history_done,
                    transfers: self.transfers.iter().filter(|sum| sum.chain == row.chain).map(|sum| sum.count).sum(),
                })
                .collect(),
            value_minor: display.money(value)?,
            roi: RoiView {
                in_minor: display.money(roi.in_minor)?,
                net_in_minor: display.money(roi.net_in_minor)?,
                roi_minor: display.money(roi.roi_minor)?,
                roi_pct: roi.roi_pct,
            },
            hidden_count: self.tokens.iter().filter(|token| !token.visible()).count(),
        })
    }

    /// Visible tokens first, then the larger value, then the symbol.
    fn token_views(mut self, display: &Display) -> Res<Vec<TokenView>> {
        self.tokens.sort_by(|a, b| {
            let value = |token: &TokenRow| token.value_usd_minor.unwrap_or(-1);
            b.visible()
                .cmp(&a.visible())
                .then_with(|| value(b).cmp(&value(a)))
                .then_with(|| compare(&a.symbol, &b.symbol))
        });
        let view = |token: TokenRow| {
            Ok(TokenView {
                visible: token.visible(),
                amount: raw_to_decimal(&token.amount_raw, token.decimals),
                value_minor: token.value_usd_minor.map(|value| display.money(value)).transpose()?,
                chain: token.chain,
                token: token.token,
                symbol: token.symbol,
                name: token.name,
                price_usd: token.price_usd,
                mode: token.mode,
                logo: token.logo.filter(|logo| !logo.is_empty()),
            })
        };
        self.tokens.into_iter().map(view).collect()
    }
}

/// Wallets by label; archived ones only when asked for, after the rest.
pub async fn wallet_views(
    conn: &mut Conn,
    scope: Scope,
    display: &Display,
    include_archived: bool,
) -> Res<Vec<WalletView>> {
    let loaded = load(conn, scope, None).await?;
    let shown = loaded.iter().filter(|loaded| include_archived || !loaded.wallet.archived);
    let mut views: Vec<WalletView> = shown.map(|loaded| loaded.view(display)).collect::<Res<_>>()?;
    views.sort_by(|a, b| a.archived.cmp(&b.archived).then_with(|| compare(&a.label, &b.label)));
    Ok(views)
}

pub async fn wallets_view(conn: &mut Conn, scope: Scope, display: &Display) -> Res<WalletsView> {
    let wallets = wallet_views(conn, scope, display, true).await?;
    Ok(WalletsView { wallets, total_minor: crypto_total_minor(conn, scope, display).await? })
}

/// One wallet with all of its tokens, the hidden ones too. A missing wallet is a 404.
pub async fn wallet_detail(conn: &mut Conn, scope: Scope, id: Uuid, display: &Display) -> Res<WalletDetailView> {
    let loaded = load(conn, scope, Some(id)).await?.pop().ok_or_else(ApiError::not_found)?;
    Ok(WalletDetailView { wallet: loaded.view(display)?, tokens: loaded.token_views(display)? })
}

/// What the wallets that are not archived hold in USD cents, visible tokens only.
pub async fn crypto_usd_minor(conn: &mut Conn, scope: Scope) -> Res<i64> {
    Ok(sqlx::query_scalar(
        "select coalesce(sum(t.value_usd_minor), 0)::bigint
         from wallet_tokens t join accounts a on a.id = t.wallet_id
         left join token_modes m on m.user_id = t.user_id and m.chain = t.chain and m.token = t.token
         where t.user_id = $1 and not a.archived and m.mode is distinct from 'hidden'",
    )
    .bind(scope.user_id)
    .fetch_one(conn)
    .await?)
}

/// The same in the display currency: the summed USD converted once, as net worth does.
pub async fn crypto_total_minor(conn: &mut Conn, scope: Scope, display: &Display) -> Res<i64> {
    display.money(crypto_usd_minor(conn, scope).await?)
}
