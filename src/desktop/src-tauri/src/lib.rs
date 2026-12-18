//! Magnetary for Mac: a window around the web app's desktop build, which talks to the Magnetary server itself.
//! The shell only keeps the session token, opens and restores windows, and hands outside links to the browser.

use std::{fs, io, path::PathBuf, thread, time::Duration};

use tauri::{AppHandle, Manager, RunEvent, TitleBarStyle, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_window_state::StateFlags;

const MAIN: &str = "main";
/// The page shows its window once it has drawn; this is the fallback when it never does.
const SHOW_FALLBACK: Duration = Duration::from_secs(3);

/// `~/Library/Application Support/com.magnetary.desktop/session`: the session token, readable only by this user.
/// Not the Keychain: an ad-hoc signed app has a new signature after every build, and macOS would ask for the login
/// password to read the item again each time.
fn session_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir.join("session"))
}

#[tauri::command]
fn token_get(app: AppHandle) -> Result<Option<String>, String> {
    match fs::read_to_string(session_file(&app)?) {
        Ok(text) => {
            let token = text.trim();
            Ok((!token.is_empty()).then(|| token.to_string()))
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn token_set(app: AppHandle, token: String) -> Result<(), String> {
    write_private(&session_file(&app)?, &token).map_err(|error| error.to_string())
}

#[tauri::command]
fn token_clear(app: AppHandle) -> Result<(), String> {
    match fs::remove_file(session_file(&app)?) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

#[cfg(unix)]
fn write_private(path: &PathBuf, text: &str) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::write(path, text)?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
}

#[cfg(not(unix))]
fn write_private(path: &PathBuf, text: &str) -> io::Result<()> {
    fs::write(path, text)
}

/// WebKit's own user agent plus `Magnetary/<version>`, so the server's device list names the app.
fn user_agent(app: &AppHandle) -> String {
    format!(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Magnetary/{}",
        app.package_info().version
    )
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn run() {
    tauri::Builder::default()
        // First, so a second launch only brings the open app forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        // Size and place are remembered; whether it is shown is the page's call.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![token_get, token_set, token_clear])
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::default())
                .title("Magnetary")
                .inner_size(1280.0, 820.0)
                .min_inner_size(1024.0, 640.0)
                .title_bar_style(TitleBarStyle::Overlay)
                .hidden_title(true)
                .visible(false)
                .user_agent(&user_agent(app.handle()))
                .build()?;
            thread::spawn(move || {
                thread::sleep(SHOW_FALLBACK);
                let _ = window.show();
            });
            Ok(())
        })
        // Closing the main window hides it, as Mac apps do: the app stays in the Dock with the page as it was.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Magnetary")
        .run(|_app, _event| {
            // A click on the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { has_visible_windows: false, .. } = _event {
                show_main(_app);
            }
        });
}
