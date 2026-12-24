//! Magnetary for Mac: a window around the web app's desktop build, which talks to the Magnetary server itself.
//! The shell only keeps the session token, opens and restores windows, and hands outside links to the browser.

mod frame;

use std::{fs, io, path::PathBuf, thread, time::Duration};

use tauri::{
    AppHandle, Manager, RunEvent, TitleBarStyle, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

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

/// The page has drawn: show its window (and put back the full screen it had at the last quit).
#[tauri::command]
fn window_ready(window: WebviewWindow) {
    if window.label() == MAIN {
        frame::show(&window);
    } else {
        let _ = window.show();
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
        frame::show(&window);
        let _ = window.set_focus();
    }
}

pub fn run() {
    tauri::Builder::default()
        // First, so a second launch only brings the open app forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        // Size and place are kept by `frame.rs`, not the window-state plugin, which restored a size saved on a 1× screen
        // onto a Retina one, under the minimum width, so the page fell into its phone layout.
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![token_get, token_set, token_clear, window_ready])
        .setup(|app| {
            let builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::default())
                .title("Magnetary")
                // Dropped files go to the page, which takes a trade's screenshots.
                .disable_drag_drop_handler()
                .min_inner_size(frame::MIN_SIZE.0, frame::MIN_SIZE.1);
            // Built at its normal frame, then zoomed while still hidden, so un-zooming returns to that frame; full
            // screen waits until it is shown (`frame::show`).
            let builder = match frame::saved(app.handle()) {
                Some(saved) => {
                    frame::fullscreen_later(saved.fullscreen);
                    builder
                        .inner_size(saved.width, saved.height)
                        .position(saved.x, saved.y)
                        .maximized(saved.maximized)
                }
                None => {
                    let (width, height) = frame::launch_size(app.handle());
                    builder.inner_size(width, height).center()
                }
            };
            let window = builder
                .title_bar_style(TitleBarStyle::Overlay)
                .hidden_title(true)
                .visible(false)
                .user_agent(&user_agent(app.handle()))
                .build()?;
            thread::spawn(move || {
                thread::sleep(SHOW_FALLBACK);
                frame::show(&window);
            });
            Ok(())
        })
        // Closing the main window hides it, as Mac apps do: the app stays in the Dock with the page as it was. Its frame is
        // saved whenever it stops moving or resizing, so a quit, a crash or a reinstall keeps it.
        .on_window_event(|window, event| {
            if window.label() != MAIN {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    frame::save(window);
                    api.prevent_close();
                    let _ = window.hide();
                }
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => frame::save_soon(window),
                _ => {}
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
