//! People: login, sessions, one-time links, the user's own account and the admin's family page.

pub mod account_routes;
pub mod admin_routes;
pub mod device;
pub mod limiter;
pub mod links;
pub mod locate;
pub mod me;
pub mod password;
pub mod routes;
pub mod sessions;
pub mod settings;
pub mod users;

use limiter::Limiter;
use locate::LocateCache;

/// What login and the city lookup remember while the server runs.
pub struct AuthState {
    pub logins_by_ip: Limiter,
    pub logins_by_email: Limiter,
    pub wrong_passwords: Limiter,
    pub places: LocateCache,
}

impl Default for AuthState {
    fn default() -> AuthState {
        AuthState {
            logins_by_ip: Limiter::new(5),
            logins_by_email: Limiter::new(10),
            wrong_passwords: Limiter::new(5),
            places: LocateCache::default(),
        }
    }
}
