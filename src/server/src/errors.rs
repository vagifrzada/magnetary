//! What a handler can fail with, and the JSON each failure answers.

use std::borrow::Cow;
use std::fmt;

use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::schema::Issue;

pub type Res<T> = Result<T, ApiError>;

/// An answer the web app knows by its snake_case `code`.
#[derive(Clone, Debug)]
pub struct HttpError {
    pub status: u16,
    pub code: Cow<'static, str>,
    pub details: Option<Value>,
}

#[derive(Debug)]
pub enum ApiError {
    /// `{ error: code, details? }` with its status.
    Http(HttpError),
    /// 400 `{ error: 'validation', issues }`.
    Validation(Vec<Issue>),
    Database(sqlx::Error),
    /// Anything unexpected: logged, answers 500 `internal`.
    Other(String),
}

impl ApiError {
    pub fn new(status: u16, code: impl Into<Cow<'static, str>>) -> ApiError {
        ApiError::Http(HttpError { status, code: code.into(), details: None })
    }

    pub fn with(status: u16, code: impl Into<Cow<'static, str>>, details: impl Into<Value>) -> ApiError {
        ApiError::Http(HttpError { status, code: code.into(), details: Some(details.into()) })
    }

    pub fn not_found() -> ApiError {
        ApiError::new(404, "not_found")
    }

    pub fn other(message: impl fmt::Display) -> ApiError {
        ApiError::Other(message.to_string())
    }

    /// The code of an `Http` error, else None.
    pub fn code(&self) -> Option<&str> {
        match self {
            ApiError::Http(error) => Some(&error.code),
            _ => None,
        }
    }

    /// Postgres refused a repeated value in a unique index (SQLSTATE 23505).
    pub fn is_unique_violation(&self) -> bool {
        matches!(self, ApiError::Database(error) if is_unique_violation(error))
    }
}

pub fn is_unique_violation(error: &sqlx::Error) -> bool {
    error.as_database_error().and_then(|e| e.code()).as_deref() == Some("23505")
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> ApiError {
        ApiError::Database(error)
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ApiError::Http(error) => write!(f, "{}", error.code),
            ApiError::Validation(issues) => {
                write!(f, "validation: {}", serde_json::to_string(issues).unwrap_or_default())
            }
            ApiError::Database(error) => write!(f, "database: {error}"),
            ApiError::Other(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for ApiError {}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let answer = |status: u16, body: Value| {
            let status = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
            (status, [(header::CONTENT_TYPE, "application/json; charset=utf-8")], body.to_string()).into_response()
        };
        match self {
            ApiError::Validation(issues) => answer(400, json!({ "error": "validation", "issues": issues })),
            ApiError::Http(HttpError { status, code, details: None }) => answer(status, json!({ "error": code })),
            ApiError::Http(HttpError { status, code, details: Some(details) }) => {
                answer(status, json!({ "error": code, "details": details }))
            }
            unexpected => {
                eprintln!("{unexpected}");
                answer(500, json!({ "error": "internal" }))
            }
        }
    }
}
