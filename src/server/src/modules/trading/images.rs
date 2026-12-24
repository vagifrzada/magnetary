//! The images on a result, like a chart's screenshot. The files are in the storage bucket, one row each in
//! `trade_images`. A row without a trade is not in use: its upload is still running or failed, or its result was
//! deleted. `clear_unused` deletes its file, then the row, so no file is ever forgotten.

use axum::body::Bytes;
use sha2::{Digest, Sha256};
use sqlx::Connection;
use uuid::Uuid;

use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;
use crate::storage::Storage;

pub const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
const MAX_TRADE_IMAGES: i64 = 10;

/// What a file is by its first bytes, whatever the request calls it; None for anything but an image the app shows.
fn image_kind(file: &[u8]) -> Option<&'static str> {
    match file {
        [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n', ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

fn key(user: Uuid, image: Uuid) -> String {
    format!("trades/{user}/{image}")
}

fn storage(deps: &Deps) -> Res<&Storage> {
    deps.storage.as_ref().ok_or_else(|| ApiError::new(503, "storage_unavailable"))
}

/// Holds the result until the transaction ends, so two uploads can't both take its last place. 404 for one that is not
/// theirs, 400 `too_many_images` when it is full.
async fn check_room(conn: &mut Conn, scope: Scope, trade: Uuid) -> Res<()> {
    sqlx::query("select 1 from trades where user_id = $1 and id = $2 for update")
        .bind(scope.user_id)
        .bind(trade)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or_else(ApiError::not_found)?;
    let used: i64 = sqlx::query_scalar("select count(*) from trade_images where user_id = $1 and trade_id = $2")
        .bind(scope.user_id)
        .bind(trade)
        .fetch_one(conn)
        .await?;
    if used >= MAX_TRADE_IMAGES { Err(ApiError::new(400, "too_many_images")) } else { Ok(()) }
}

/// Puts an image on a result. The flag is false when it was there already: the same id with another file, on another
/// result or of someone else is 409 `id_conflict`.
pub async fn add_image(deps: &Deps, scope: Scope, trade: Uuid, id: Uuid, file: Bytes) -> Res<bool> {
    let storage = storage(deps)?;
    let kind = image_kind(&file).ok_or_else(|| ApiError::new(415, "image_type"))?;
    let sha256: String = Sha256::digest(&file).iter().map(|byte| format!("{byte:02x}")).collect();
    {
        let conn = &mut *deps.db.acquire().await?;
        let used: Option<(Uuid, String)> = sqlx::query_as(
            "select trade_id, sha256 from trade_images where user_id = $1 and id = $2 and trade_id is not null",
        )
        .bind(scope.user_id)
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
        if let Some(used) = used {
            return if used == (trade, sha256) { Ok(false) } else { Err(ApiError::new(409, "id_conflict")) };
        }
        check_room(conn, scope, trade).await?;
        // A retry of a failed upload takes its row over, and starts its hour again (see `clear_unused`).
        let mine = sqlx::query(
            "insert into trade_images (id, user_id, content_type, sha256) values ($1, $2, $3, $4)
             on conflict (id) do update set created_at = now()
             where trade_images.user_id = excluded.user_id and trade_images.sha256 = excluded.sha256
               and trade_images.trade_id is null",
        )
        .bind(id)
        .bind(scope.user_id)
        .bind(kind)
        .bind(&sha256)
        .execute(conn)
        .await?;
        if mine.rows_affected() == 0 {
            return Err(ApiError::new(409, "id_conflict"));
        }
    }
    storage.put(&key(scope.user_id, id), kind, file).await?;
    let mut tx = deps.db.begin().await?;
    check_room(&mut tx, scope, trade).await?;
    let put = sqlx::query("update trade_images set trade_id = $3 where user_id = $1 and id = $2 and trade_id is null")
        .bind(scope.user_id)
        .bind(id)
        .bind(trade)
        .execute(&mut *tx)
        .await?;
    if put.rows_affected() == 0 {
        return Err(ApiError::new(409, "id_conflict"));
    }
    tx.commit().await?;
    Ok(true)
}

/// An image's kind and file; 404 when it is not theirs.
pub async fn read_image(deps: &Deps, scope: Scope, id: Uuid) -> Res<(String, Bytes)> {
    let kind: Option<String> = sqlx::query_scalar(
        "select content_type from trade_images where user_id = $1 and id = $2 and trade_id is not null",
    )
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(&deps.db)
    .await?;
    let kind = kind.ok_or_else(ApiError::not_found)?;
    let file = storage(deps)?.get(&key(scope.user_id, id)).await?.ok_or_else(ApiError::not_found)?;
    Ok((kind, file))
}

pub async fn delete_image(deps: &Deps, scope: Scope, id: Uuid) -> Res<()> {
    let taken =
        sqlx::query("update trade_images set trade_id = null where user_id = $1 and id = $2 and trade_id is not null")
            .bind(scope.user_id)
            .bind(id)
            .execute(&deps.db)
            .await?;
    if taken.rows_affected() == 0 {
        return Err(ApiError::not_found());
    }
    clear_now(deps, scope, &[id]).await;
    Ok(())
}

pub async fn images_of(conn: &mut Conn, scope: Scope, trade: Uuid) -> Res<Vec<Uuid>> {
    Ok(sqlx::query_scalar("select id from trade_images where user_id = $1 and trade_id = $2")
        .bind(scope.user_id)
        .bind(trade)
        .fetch_all(conn)
        .await?)
}

/// `clear_unused` after a delete that has already happened: when the storage can't be reached, the job does it later.
pub async fn clear_now(deps: &Deps, scope: Scope, dropped: &[Uuid]) {
    if dropped.is_empty() {
        return;
    }
    let cleared = async { clear_unused(deps, &mut *deps.db.acquire().await?, scope, dropped).await };
    if let Err(error) = cleared.await {
        eprintln!("[trading] unused images stay for now: {error}");
    }
}

/// Deletes the images no result uses: the ones in `dropped`, and any whose upload began over an hour ago. The row stays
/// locked until its file is gone, so an upload tried again meanwhile waits and starts over.
pub async fn clear_unused(deps: &Deps, conn: &mut Conn, scope: Scope, dropped: &[Uuid]) -> Res<()> {
    let Some(storage) = &deps.storage else { return Ok(()) };
    loop {
        let mut tx = conn.begin().await?;
        let id: Option<Uuid> = sqlx::query_scalar(
            "select id from trade_images
             where user_id = $1 and trade_id is null and (id = any($2) or created_at < now() - interval '1 hour')
             limit 1 for update skip locked",
        )
        .bind(scope.user_id)
        .bind(dropped)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(id) = id else { return Ok(()) };
        storage.delete(&key(scope.user_id, id)).await?;
        sqlx::query("delete from trade_images where user_id = $1 and id = $2")
            .bind(scope.user_id)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_what_its_bytes_say() {
        assert_eq!(image_kind(b"\x89PNG\r\n\x1a\n...."), Some("image/png"));
        assert_eq!(image_kind(b"\xff\xd8\xff\xe0...."), Some("image/jpeg"));
        assert_eq!(image_kind(b"RIFF\x10\x00\x00\x00WEBPVP8 "), Some("image/webp"));
        for other in [&b""[..], b"\x89PNG", b"RIFF\x10\x00\x00\x00WAVE", b"<svg xmlns=", b"GIF89a"] {
            assert_eq!(image_kind(other), None);
        }
    }
}
