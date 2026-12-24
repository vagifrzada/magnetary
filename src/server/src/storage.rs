//! Files in a bucket of an S3 service: RustFS beside the app in Docker, Cloudflare R2 or any other by changing `S3_*`.
//! The bucket stays private: files go in and out through the API, which checks whose they are.

use std::time::Duration;

use axum::body::Bytes;
use reqwest::{Method, Response, StatusCode, header};
use rusty_s3::{Bucket, Credentials, S3Action, UrlStyle};

use crate::config::Env;
use crate::deps::{Http, failure_text};
use crate::errors::{ApiError, Res};

const TIMEOUT: Duration = Duration::from_secs(30);
/// How long a signed address works; it is used at once.
const SIGNED_FOR: Duration = Duration::from_secs(60);
/// R2 takes this name for its own region too.
const DEFAULT_REGION: &str = "us-east-1";

pub struct Storage {
    http: Http,
    bucket: Bucket,
    credentials: Credentials,
}

impl Storage {
    /// None without `S3_ENDPOINT`. With it the bucket and both keys must be set.
    pub fn from_env(env: &Env, http: &Http) -> Result<Option<Storage>, String> {
        let Some(endpoint) = env.get("S3_ENDPOINT") else { return Ok(None) };
        let need = |key: &str| env.get(key).ok_or_else(|| format!("S3_ENDPOINT is set, but {key} is not."));
        let address = endpoint.parse().map_err(|_| "S3_ENDPOINT is not an address.")?;
        let region = env.get("S3_REGION").unwrap_or_else(|| DEFAULT_REGION.to_string());
        let bucket = Bucket::new(address, UrlStyle::Path, need("S3_BUCKET")?, region)
            .map_err(|_| "S3_ENDPOINT must be an http or https address.")?;
        let credentials = Credentials::new(need("S3_ACCESS_KEY_ID")?, need("S3_SECRET_ACCESS_KEY")?);
        Ok(Some(Storage { http: http.clone(), bucket, credentials }))
    }

    /// Stores a file, over the one the key had. The first file ever makes the bucket.
    pub async fn put(&self, key: &str, kind: &str, file: Bytes) -> Res<()> {
        if self.try_put(key, kind, file.clone()).await? {
            return Ok(());
        }
        let made = self.send(Method::PUT, self.bucket.create_bucket(&self.credentials), None).await?;
        // 409: another request made it meanwhile.
        if !made.status().is_success() && made.status() != StatusCode::CONFLICT {
            return Err(refused("make the bucket", made).await);
        }
        if self.try_put(key, kind, file).await? { Ok(()) } else { Err(unavailable("the bucket is missing")) }
    }

    /// False when there is no bucket yet.
    async fn try_put(&self, key: &str, kind: &str, file: Bytes) -> Res<bool> {
        let action = self.bucket.put_object(Some(&self.credentials), key);
        let answer = self.send(Method::PUT, action, Some((kind, file))).await?;
        match answer.status() {
            StatusCode::NOT_FOUND => Ok(false),
            status if status.is_success() => Ok(true),
            _ => Err(refused("store a file", answer).await),
        }
    }

    /// None when there is no such file.
    pub async fn get(&self, key: &str) -> Res<Option<Bytes>> {
        let answer = self.send(Method::GET, self.bucket.get_object(Some(&self.credentials), key), None).await?;
        match answer.status() {
            StatusCode::NOT_FOUND => Ok(None),
            status if status.is_success() => {
                Ok(Some(answer.bytes().await.map_err(|error| unavailable(&failure_text(error)))?))
            }
            _ => Err(refused("read a file", answer).await),
        }
    }

    /// Deletes a file; one that is not there is fine.
    pub async fn delete(&self, key: &str) -> Res<()> {
        let answer = self.send(Method::DELETE, self.bucket.delete_object(Some(&self.credentials), key), None).await?;
        if answer.status().is_success() || answer.status() == StatusCode::NOT_FOUND {
            return Ok(());
        }
        Err(refused("delete a file", answer).await)
    }

    async fn send<'a>(&self, method: Method, action: impl S3Action<'a>, file: Option<(&str, Bytes)>) -> Res<Response> {
        let request = self.http.request(method, action.sign(SIGNED_FOR).as_str()).timeout(TIMEOUT);
        let request = match file {
            Some((kind, file)) => request.header(header::CONTENT_TYPE, kind).body(file),
            None => request,
        };
        request.send().await.map_err(|error| unavailable(&failure_text(error)))
    }
}

/// 503 `storage_unavailable`, with the reason in the log. The address is never logged: it carries a signature.
fn unavailable(reason: &str) -> ApiError {
    eprintln!("[storage] {reason}");
    ApiError::new(503, "storage_unavailable")
}

async fn refused(doing: &str, answer: Response) -> ApiError {
    let status = answer.status();
    let body = answer.text().await.unwrap_or_default();
    // S3 answers an XML document with a code like `AccessDenied`.
    let code = body.split_once("<Code>").and_then(|(_, rest)| rest.split_once("</Code>")).map_or("", |(code, _)| code);
    unavailable(&format!("could not {doing}: {status} {code}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_off_without_an_address_and_refuses_half_a_setup() {
        let http = Http::new();
        let read = |env: Env| Storage::from_env(&env, &http).map(|storage| storage.is_some());
        assert_eq!(read(Env::default()), Ok(false));
        let half = Env::from_pairs([("S3_ENDPOINT", "http://rustfs:9000"), ("S3_BUCKET", "files")]);
        assert!(read(half).unwrap_err().contains("S3_ACCESS_KEY_ID"));
        let keys = [("S3_BUCKET", "files"), ("S3_ACCESS_KEY_ID", "a"), ("S3_SECRET_ACCESS_KEY", "b")];
        let at = |address| Env::from_pairs([("S3_ENDPOINT", address), keys[0], keys[1], keys[2]]);
        assert_eq!(read(at("https://account.r2.cloudflarestorage.com")), Ok(true));
        assert!(read(at("rustfs")).is_err());
    }
}
