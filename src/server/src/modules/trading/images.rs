//! The images on a result, like a chart's screenshot. The files are in the storage bucket, one row each in
//! `trade_images`. An image is sent as soon as it is picked, before its result is saved, and saving names the ones to
//! put on it. A row without a trade is not in use: no result took it yet, its upload failed, or its result was deleted.
//! `clear_unused` deletes its file, then the row, so no file is ever forgotten.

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
pub const MAX_TRADE_IMAGES: i64 = 10;

/// What a file is by its first bytes, whatever the request calls it; None for anything but an image the app shows.
pub fn image_kind(file: &[u8]) -> Option<&'static str> {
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

/// Stores an image that no result has yet. The flag is false when it was stored already: the same id with another file,
/// or one of someone else, is 409 `id_conflict`.
pub async fn add_image(deps: &Deps, scope: Scope, id: Uuid, file: Bytes) -> Res<bool> {
    let storage = storage(deps)?;
    let kind = image_kind(&file).ok_or_else(|| ApiError::new(415, "image_type"))?;
    let sha256: String = Sha256::digest(&file).iter().map(|byte| format!("{byte:02x}")).collect();
    // The row comes before the file, so a file is never without one. Sending it again starts its day again (see
    // `clear_unused`), unless a result has it: there its time is its place among the others.
    let stored: Option<bool> = sqlx::query_scalar(
        "insert into trade_images (id, user_id, content_type, sha256) values ($1, $2, $3, $4)
         on conflict (id) do update
           set created_at = case when trade_images.trade_id is null then now() else trade_images.created_at end
         where trade_images.user_id = excluded.user_id and trade_images.sha256 = excluded.sha256
         returning stored",
    )
    .bind(id)
    .bind(scope.user_id)
    .bind(kind)
    .bind(&sha256)
    .fetch_optional(&deps.db)
    .await?;
    if stored.ok_or_else(|| ApiError::new(409, "id_conflict"))? {
        return Ok(false);
    }
    storage.put(&key(scope.user_id, id), kind, file).await?;
    let put = sqlx::query("update trade_images set stored = true where user_id = $1 and id = $2")
        .bind(scope.user_id)
        .bind(id)
        .execute(&deps.db)
        .await?;
    if put.rows_affected() == 0 { Err(ApiError::new(409, "id_conflict")) } else { Ok(true) }
}

/// Makes `wanted` all the images of a result, in the transaction that saves it. Answers the ones it had and lost, for
/// `clear_now` once that is committed. 400 `unknown_image` for one that is not stored (any more), or on another result.
pub async fn set_images(conn: &mut Conn, scope: Scope, trade: Uuid, wanted: &[Uuid]) -> Res<Vec<Uuid>> {
    let dropped = sqlx::query_scalar(
        "update trade_images set trade_id = null
         where user_id = $1 and trade_id = $2 and id <> all($3) returning id",
    )
    .bind(scope.user_id)
    .bind(trade)
    .bind(wanted)
    .fetch_all(&mut *conn)
    .await?;
    sqlx::query(
        "update trade_images set trade_id = $2
         where user_id = $1 and trade_id is null and stored and id = any($3)",
    )
    .bind(scope.user_id)
    .bind(trade)
    .bind(wanted)
    .execute(&mut *conn)
    .await?;
    let has = images_of(conn, scope, trade).await?;
    if wanted.iter().all(|id| has.contains(id)) { Ok(dropped) } else { Err(ApiError::new(400, "unknown_image")) }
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

/// A result's images, in the order they were added.
pub async fn images_of(conn: &mut Conn, scope: Scope, trade: Uuid) -> Res<Vec<Uuid>> {
    Ok(sqlx::query_scalar("select id from trade_images where user_id = $1 and trade_id = $2 order by created_at, id")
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

/// Deletes the images no result uses: the ones in `dropped`, and any sent over a day ago, as a form may be open for
/// long before it is saved. The row stays locked until its file is gone, so a save or an upload meanwhile waits and
/// finds it gone.
pub async fn clear_unused(deps: &Deps, conn: &mut Conn, scope: Scope, dropped: &[Uuid]) -> Res<()> {
    let Some(storage) = &deps.storage else { return Ok(()) };
    loop {
        let mut tx = conn.begin().await?;
        let id: Option<Uuid> = sqlx::query_scalar(
            "select id from trade_images
             where user_id = $1 and trade_id is null and (id = any($2) or created_at < now() - interval '1 day')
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
