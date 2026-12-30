//! The features of the app. Each module is a folder with its routes, services and `pub const MODULE`; another module
//! uses only its `public` file (the tables of money's accounts and categories and expenses' bills are the exceptions
//! recorded in the tests below).

pub mod checklist;
pub mod crypto;
pub mod expenses;
pub mod goals;
pub mod home;
pub mod llm;
pub mod money;
pub mod quotes;
pub mod trading;
pub mod weather;

use std::sync::Arc;

use axum::Router;
use futures::future::BoxFuture;
use serde_json::Value;
use tokio::sync::OnceCell;

use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::money::public::{RateBook, load_rate_book};
use crate::scope::{Scope, active_scopes};
use crate::shared::money::Currency;
use crate::shared::settings::UserSettings;

#[derive(Clone, Copy)]
pub struct JobSpec {
    /// Unique within its module; failures log as `[jobs] <module>/<name> failed:`.
    pub name: &'static str,
    /// Five cron fields, read in APP_TZ (see jobs.rs).
    pub cron: &'static str,
    pub run: fn(Deps) -> BoxFuture<'static, Res<()>>,
    /// Runs once when the jobs start, in registry and array order.
    pub at_start: Option<fn(Deps) -> BoxFuture<'static, Res<()>>>,
}

/// `today` is the scope's; `settings` are the user's own, and `time_zone` is the zone in effect: theirs, else `APP_TZ`.
#[derive(Clone, Debug)]
pub struct TileContext {
    pub today: String,
    pub currency: Currency,
    pub scope: Scope,
    pub settings: UserSettings,
    pub time_zone: String,
    /// The stored exchange rates, read once for all of Home by the first tile that asks (`rates`).
    pub rate_book: Arc<OnceCell<Arc<RateBook>>>,
}

impl TileContext {
    /// The exchange rates, on the tile's own connection when no other tile has read them yet.
    pub async fn rates(&self, conn: &mut Conn) -> Res<Arc<RateBook>> {
        self.rate_book.get_or_try_init(|| async { load_rate_book(conn).await.map(Arc::new) }).await.cloned()
    }
}

/// One tile of Home. `load` takes its own connection from the pool; the tiles load at the same time.
#[derive(Clone, Copy)]
pub struct TileProvider {
    pub id: &'static str,
    pub load: fn(Deps, TileContext) -> BoxFuture<'static, Res<Value>>,
}

pub struct ServerModule {
    /// Kebab-case; also its API path (`/api/<id>`).
    pub id: &'static str,
    /// Mounted at /api/<id>, behind the session check. A path is written from there: `/`, `/{id}`.
    pub router: Option<fn() -> Router<Deps>>,
    /// Defaults for one user, safe to repeat: when the user is created, and for every active user on boot.
    pub seed_user: Option<for<'a> fn(&'a mut Conn, Scope) -> BoxFuture<'a, Res<()>>>,
    /// Crash recovery and other start-up work. Runs on every boot, whatever MAGNETARY_JOBS says; the flag is whether
    /// jobs run.
    pub on_boot: Option<fn(Deps, bool) -> BoxFuture<'static, Res<()>>>,
    pub jobs: &'static [JobSpec],
    pub tiles: &'static [TileProvider],
}

impl ServerModule {
    /// A module with nothing in it, to fill in with `..ServerModule::new("id")`.
    pub const fn new(id: &'static str) -> ServerModule {
        ServerModule { id, router: None, seed_user: None, on_boot: None, jobs: &[], tiles: &[] }
    }
}

/// Every module, in seed, boot and job order (Home's tiles are laid out by the web). Money comes before expenses, which
/// needs its categories; home comes last, as it reads every other module's tiles.
pub static MODULES: [&ServerModule; 10] = [
    &money::MODULE,
    &checklist::MODULE,
    &expenses::MODULE,
    &crypto::MODULE,
    &goals::MODULE,
    &trading::MODULE,
    &quotes::MODULE,
    &weather::MODULE,
    &llm::MODULE,
    &home::MODULE,
];

/// Every module's defaults for one user, in registry order. Joining passes its transaction.
pub async fn seed_new_user(conn: &mut Conn, scope: Scope) -> Res<()> {
    for module in MODULES {
        if let Some(seed) = module.seed_user {
            seed(conn, scope).await?;
        }
    }
    Ok(())
}

/// `seed_new_user` for every active user; runs on every boot.
pub async fn seed_all_users(deps: &Deps) -> Res<()> {
    let mut conn = deps.db.acquire().await?;
    for scope in active_scopes(&mut conn, deps.clock).await? {
        seed_new_user(&mut conn, scope).await?;
    }
    Ok(())
}

/// One module at a time in registry order; a failure stops the boot, so a half-booted server never starts.
pub async fn boot_modules(deps: &Deps, jobs_enabled: bool) -> Res<()> {
    for module in MODULES {
        if let Some(boot) = module.on_boot {
            boot(deps.clone(), jobs_enabled).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use regex::Regex;

    use super::*;
    use crate::shared::tiles::TILE_IDS;

    #[test]
    fn the_registry_keeps_the_contract() {
        let mut ids: Vec<&str> = MODULES.iter().map(|module| module.id).collect();
        for id in &ids {
            assert!(!["auth", "health", "admin", "account", "live"].contains(id), "{id} is reserved");
            assert!(id.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'), "{id} must be kebab-case");
        }
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), MODULES.len(), "an id is used twice");
        let mut tiles: Vec<&str> = MODULES.iter().flat_map(|module| module.tiles).map(|tile| tile.id).collect();
        let mut known = TILE_IDS.to_vec();
        tiles.sort_unstable();
        known.sort_unstable();
        assert_eq!(tiles, known);
        for job in MODULES.iter().flat_map(|module| module.jobs) {
            assert!(crate::jobs::Cron::parse(job.cron).is_some(), "{}", job.cron);
        }
    }
    /// Every source file under a folder of `src`, with its text.
    fn sources(folder: &Path) -> Vec<(String, String)> {
        let mut found = vec![];
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                found.extend(sources(&path));
            } else {
                found.push((path.display().to_string(), fs::read_to_string(&path).unwrap()));
            }
        }
        found
    }

    /// The tables each module owns. No other module's SQL names them, except as `SHARED` allows.
    const TABLES: &[(&str, &[&str])] = &[
        ("money", &["accounts", "categories", "tags", "transactions", "fx_rates", "networth_snapshots"]),
        ("expenses", &["bills", "month_bills", "month_notes"]),
        ("checklist", &["checklist_templates", "checklist_template_items", "day_items", "day_notes"]),
        ("goals", &["goals"]),
        ("trading", &["trades", "trade_images", "trading_notes", "trading_plans", "trading_reviews", "trading_setups"]),
        (
            "crypto",
            &[
                "wallets",
                "wallet_chains",
                "wallet_tokens",
                "wallet_transfers",
                "token_meta",
                "token_modes",
                "crypto_day_prices",
            ],
        ),
        ("quotes", &["daily_quotes"]),
        ("weather", &["weather_reports"]),
        ("llm", &["llm_usage"]),
    ];
    const SHARED: &[(&str, &str)] = &[
        // A wallet is an accounts row of type `wallet`.
        ("crypto", "accounts"),
        // Deleting a category counts and moves the bills that point at it, in the same transaction.
        ("money", "bills"),
        ("money", "month_bills"),
    ];

    /// The compiler keeps a module's Rust private but for its `public`; this keeps its tables private too.
    #[test]
    fn a_module_reads_and_writes_only_its_own_tables() {
        let used = Regex::new(r"(?i)\b(?:from|join|into|update)\s+(?:only\s+)?([a-z_]+)").unwrap();
        let modules = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/modules");
        for module in MODULES.iter().map(|module| module.id) {
            for (file, text) in sources(&modules.join(module)) {
                let code: Vec<&str> = text.lines().filter(|line| !line.trim_start().starts_with("//")).collect();
                for table in used.captures_iter(&code.join("\n")).map(|found| found[1].to_string()) {
                    let owner = TABLES.iter().find(|(_, tables)| tables.contains(&table.as_str()));
                    let allowed =
                        owner.is_none_or(|(owner, _)| *owner == module) || SHARED.contains(&(module, table.as_str()));
                    assert!(allowed, "{file} uses the table {table}");
                }
            }
        }
    }

    #[test]
    fn only_the_llm_wrapper_names_a_provider() {
        let provider = Regex::new(r"googleapis\.com|openrouter\.ai|api\.deepseek\.com|api\.openai\.com").unwrap();
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        for (file, text) in sources(&src) {
            let shipped = text.split("#[cfg(test)]").next().unwrap_or_default();
            assert!(file.contains("/src/llm/") || !provider.is_match(shipped), "{file} names a provider");
        }
    }
}
