//! `magnetary-server` runs the API; `magnetary-server <command>` runs one of the owner's tools (`help` lists them).

use std::net::SocketAddr;
use std::process::ExitCode;
use std::time::Duration;

use magnetary_server::app::create_app;
use magnetary_server::auth::password::hash_password;
use magnetary_server::auth::sessions::revoke_sessions;
use magnetary_server::auth::users::{bootstrap_owner, set_password, user_by_email};
use magnetary_server::clock::Clock;
use magnetary_server::config::{Config, Env};
use magnetary_server::db::{connect, run_migrations};
use magnetary_server::deps::Deps;
use magnetary_server::errors::{ApiError, Res};
use magnetary_server::jobs::run_jobs;
use magnetary_server::modules::{boot_modules, crypto, llm, seed_all_users};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};

const HELP: &str = "Usage: magnetary-server [command]
  (none)                              run the API: migrate, seed, start the jobs, listen on PORT
  migrate                             run the pending migrations
  seed                                add every user's missing defaults
  hash-password <password>            print a hash for MAGNETARY_PASSWORD_HASH
  set-password <email> <password>     set anyone's password and end their sessions
  revoke-sessions [--user <email>]    log everyone, or one person, out
  crypto-probe <solana|ethereum> <address> [--record <dir>]
                                      read one address live with the keys in .env
  llm-probe <question> [--audio <file>]
                                      one chat turn and one JSON draft against the LLM_* model in .env";

#[tokio::main]
async fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match run(&args).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

fn config(env: &Env) -> Res<Config> {
    Config::from_env(env).map_err(ApiError::Other)
}

async fn run(args: &[&str]) -> Res<()> {
    let env = Env::load();
    let deps = || {
        let config = config(&env)?;
        let db = connect(&config.database_url)?;
        Deps::new(db, Clock::system(config.app_zone), env.clone(), config.secure_cookies).map_err(ApiError::Other)
    };
    match args {
        [] | ["serve"] => serve(config(&env)?, deps()?).await,
        ["migrate"] => {
            let db = deps()?.db.clone();
            let mut conn = db.acquire().await?;
            #[cfg(feature = "test-hooks")]
            if let Some(tag) = env.get("MAGNETARY_TEST_MIGRATE_THROUGH") {
                return magnetary_server::db::run_migrations_through(&mut conn, Some(&tag)).await;
            }
            run_migrations(&mut conn).await?;
            println!("Migrations applied.");
            Ok(())
        }
        #[cfg(feature = "test-hooks")]
        ["bootstrap-owner"] => {
            let Config { owner_email, owner_name, password_hash, .. } = config(&env)?;
            bootstrap_owner(&mut *deps()?.db.acquire().await?, &owner_email, &owner_name, &password_hash).await
        }
        ["seed"] => {
            seed_all_users(&deps()?).await?;
            println!("Seeded.");
            Ok(())
        }
        ["hash-password", password] => {
            println!("{}", hash_password(password, 12).await?);
            Ok(())
        }
        ["set-password", email, password] => {
            let db = deps()?.db.clone();
            let mut conn = db.acquire().await?;
            let user = known_user(&mut conn, email).await?;
            set_password(&mut conn, user, &hash_password(password, 12).await?).await?;
            println!("Password set for {email}; their sessions ended.");
            Ok(())
        }
        ["revoke-sessions"] | ["revoke-sessions", "--user", _] => {
            let db = deps()?.db.clone();
            let mut conn = db.acquire().await?;
            let user = match args.get(2) {
                Some(email) => Some(known_user(&mut conn, email).await?),
                None => None,
            };
            let ended = revoke_sessions(&mut conn, user).await?;
            println!("Ended {ended} {}.", if ended == 1 { "session" } else { "sessions" });
            Ok(())
        }
        ["crypto-probe", rest @ ..] => crypto::probe::run(&deps()?, rest).await,
        ["llm-probe", rest @ ..] => llm::probe::run(&deps()?, rest).await,
        _ => {
            println!("{HELP}");
            if args == ["help"] { Ok(()) } else { Err(ApiError::other("")) }
        }
    }
}

async fn known_user(conn: &mut magnetary_server::db::Conn, email: &str) -> Res<uuid::Uuid> {
    let user = user_by_email(conn, email).await?;
    Ok(user.ok_or_else(|| ApiError::other(format!("No user has the email {email}.")))?.id)
}

async fn serve(config: Config, deps: Deps) -> Res<()> {
    let mut conn = deps.db.acquire().await?;
    run_migrations(&mut conn).await?;
    bootstrap_owner(&mut conn, &config.owner_email, &config.owner_name, &config.password_hash).await?;
    drop(conn);
    seed_all_users(&deps).await?;
    boot_modules(&deps, config.jobs_enabled).await?;

    // MAGNETARY_JOBS=off skips every module's scheduled jobs, so nothing calls out to the internet on its own. A wallet
    // added or refreshed by hand is still synced.
    if config.jobs_enabled {
        tokio::spawn(run_jobs(deps.clone(), config.app_zone));
    } else {
        println!("Jobs are off (MAGNETARY_JOBS=off): no scheduled jobs run.");
    }

    // Both address families where the machine has IPv6, else IPv4 alone.
    let listener = match TcpListener::bind(format!("[::]:{}", config.port)).await {
        Ok(listener) => listener,
        Err(_) => TcpListener::bind(format!("0.0.0.0:{}", config.port)).await.map_err(ApiError::other)?,
    };
    println!("Magnetary API listening on http://localhost:{}", config.port);
    let app = create_app(deps.clone()).into_make_service_with_connect_info::<SocketAddr>();
    tokio::select! {
        served = axum::serve(listener, app).with_graceful_shutdown(async move { stopped().await; deps.live.stop() }).into_future() => {
            served.map_err(ApiError::other)
        }
        () = async { stopped().await; tokio::time::sleep(STOP_TIMEOUT).await } => {
            println!("Stopped with a request still under way.");
            Ok(())
        }
    }
}

/// Under the 10 seconds Docker waits before it kills a container.
const STOP_TIMEOUT: Duration = Duration::from_secs(8);

/// `docker compose down` sends SIGTERM; requests under way get to finish.
async fn stopped() {
    let mut terminate = signal(SignalKind::terminate()).expect("signals can be watched");
    tokio::select! {
        _ = terminate.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }
}
