//! The Magnetary API: axum on PostgreSQL, one folder per module in `modules/`.

pub mod app;
pub mod auth;
pub mod clock;
pub mod collate;
pub mod config;
pub mod db;
pub mod deps;
pub mod errors;
pub mod jobs;
pub mod lists;
pub mod live;
pub mod llm;
pub mod modules;
pub mod schema;
pub mod scope;
pub mod shared;
pub mod storage;
#[cfg(feature = "test-hooks")]
pub mod test_hooks;
pub mod web;

pub use errors::{ApiError, Res};
