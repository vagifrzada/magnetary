//! Goals for a week, a month or a year, with their progress.

mod routes;
mod schemas;
mod service;
mod tiles;

use super::ServerModule;

pub const MODULE: ServerModule =
    ServerModule { router: Some(routes::router), tiles: &[tiles::WEEK], ..ServerModule::new("goals") };
