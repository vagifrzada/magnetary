//! Exchange rates: AZN per 1 unit for each bulletin date, shared by every user.

mod cbar;
pub mod ratebook;
mod valyuta;

use std::time::Duration;

use futures::future::try_join_all;

use self::cbar::{cbar_url, parse_cbar_xml};
use self::ratebook::{RateBook, RateRow};
use self::valyuta::fetch_valyuta_rate;
use crate::db::Conn;
use crate::deps::{Deps, Http, failure_text};
use crate::errors::{ApiError, Res};
use crate::shared::money::Currency;

const FETCH_TIMEOUT: Duration = Duration::from_secs(10);

fn foreign() -> impl Iterator<Item = Currency> {
    Currency::ALL.into_iter().filter(|code| *code != Currency::Azn)
}

async fn from_valyuta(http: &Http, date: &str) -> Result<Vec<RateRow>, String> {
    try_join_all(foreign().map(|code| fetch_valyuta_rate(http, code, date, FETCH_TIMEOUT))).await
}

async fn from_cbar(http: &Http, date: &str) -> Result<Vec<RateRow>, String> {
    let response = http.get(&cbar_url(date)).timeout(FETCH_TIMEOUT).send().await.map_err(failure_text)?;
    if !response.status().is_success() {
        return Err(format!("CBAR answered HTTP {}", response.status().as_u16()));
    }
    let bulletin = parse_cbar_xml(&response.text().await.map_err(failure_text)?)?;
    foreign()
        .map(|code| match bulletin.rates.get(&code) {
            Some(rate) => Ok(RateRow { date: bulletin.date.clone(), code: code.to_string(), azn_per_unit: *rate }),
            None => Err(format!("CBAR bulletin of {} has no {code} rate", bulletin.date)),
        })
        .collect()
}

/// Stores the official AZN rates for every supported currency, each under its bulletin date, and gives the latest of
/// those dates and the source. valyuta.com goes first (CBAR resets connections from outside Azerbaijan); if any of its
/// requests fails, the whole set comes from CBAR's own XML. Nothing is written unless one source is complete.
pub async fn sync_rates(deps: &Deps, date: &str) -> Res<(String, &'static str)> {
    let (rows, source) = match from_valyuta(&deps.http, date).await {
        Ok(rows) => (rows, "valyuta"),
        Err(valyuta) => match from_cbar(&deps.http, date).await {
            Ok(rows) => (rows, "cbar"),
            Err(cbar) => {
                return Err(ApiError::other(format!(
                    "Could not fetch exchange rates for {date}: valyuta.com failed ({valyuta}) and CBAR failed ({cbar})"
                )));
            }
        },
    };
    let dates: Vec<&str> = rows.iter().map(|row| row.date.as_str()).collect();
    let codes: Vec<&str> = rows.iter().map(|row| row.code.as_str()).collect();
    // As text, so Postgres rounds the decimal the source gave.
    let rates: Vec<String> = rows.iter().map(|row| row.azn_per_unit.to_string()).collect();
    sqlx::query(
        "insert into fx_rates (date, code, azn_per_unit)
         select date::date, code, rate::numeric from unnest($1::text[], $2::text[], $3::text[]) as t(date, code, rate)
         on conflict (date, code) do update set azn_per_unit = excluded.azn_per_unit",
    )
    .bind(&dates)
    .bind(&codes)
    .bind(&rates)
    .execute(&mut *deps.db.acquire().await?)
    .await?;
    let latest = dates.into_iter().max().unwrap_or(date).to_string();
    Ok((latest, source))
}

pub async fn load_rate_book(conn: &mut Conn) -> Res<RateBook> {
    let rows: Vec<(String, String, f64)> =
        sqlx::query_as("select date::text, code, azn_per_unit::float8 from fx_rates").fetch_all(conn).await?;
    Ok(RateBook::new(rows.into_iter().map(|(date, code, azn_per_unit)| RateRow { date, code, azn_per_unit }).collect()))
}
