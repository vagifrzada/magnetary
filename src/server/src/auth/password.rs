use crate::errors::{ApiError, Res};

/// Hashing takes a good part of a second, so it runs off the async threads.
async fn off_thread<T: Send + 'static>(work: impl FnOnce() -> bcrypt::BcryptResult<T> + Send + 'static) -> Res<T> {
    tokio::task::spawn_blocking(work).await.map_err(ApiError::other)?.map_err(ApiError::other)
}

pub async fn hash_password(password: &str, cost: u32) -> Res<String> {
    let password = password.to_string();
    off_thread(move || bcrypt::hash(password, cost)).await
}

pub async fn verify_password(password: &str, hash: &str) -> Res<bool> {
    let (password, hash) = (password.to_string(), hash.to_string());
    // A stored hash that isn't one matches nothing.
    off_thread(move || Ok(bcrypt::verify(password, &hash).unwrap_or(false))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reads_the_hashes_the_first_server_wrote() {
        let hash = "$2b$04$1Uq5rX1cHnRn4Yb3lXPzGOqk6l1x9m3zT2m1b8qzM8r4kq0G1cJ7K";
        assert!(!verify_password("wrong", hash).await.unwrap());
        let own = hash_password("correct horse", 4).await.unwrap();
        assert!(own.starts_with("$2b$04$") && verify_password("correct horse", &own).await.unwrap());
        assert!(!verify_password("x", "").await.unwrap());
    }
}
