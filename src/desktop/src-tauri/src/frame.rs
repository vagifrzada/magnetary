//! The main window's size and place, kept between launches in `window.json` in the app's data folder.
//!
//! Everything is in points (logical units), never pixels, so a window saved on a 1× screen comes back right on a Retina
//! one. A saved frame is used only when its title bar still lies on a connected screen, and its size is kept between the
//! minimum (below 1024 points the page switches to its phone layout) and that screen's size.
//!
//! The frame is always the window's normal one. Zoomed (the title bar's double-click, or the window filling the
//! screen) and full screen are flags beside it, so the window comes back in that state and still returns to its own
//! size when the user leaves it.

use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Monitor, Runtime, WebviewWindow, Window};

pub const MIN_SIZE: (f64, f64) = (1024.0, 640.0);
/// The size of a first launch, shrunk to a smaller screen.
const LAUNCH_SIZE: (f64, f64) = (1280.0, 820.0);
/// Moves and resizes come many times a second while dragging; the frame is written once they stop.
const SAVE_AFTER: Duration = Duration::from_millis(400);

static CHANGES: AtomicU64 = AtomicU64::new(0);
/// Full screen at the last save: put back once the window is on screen, as macOS can't take a hidden window there.
static FULLSCREEN_LATER: Mutex<bool> = Mutex::new(false);

#[derive(Serialize, Deserialize, Clone, Copy)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub maximized: bool,
    #[serde(default)]
    pub fullscreen: bool,
}

fn frame_file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("window.json"))
}

fn read<R: Runtime>(app: &AppHandle<R>) -> Option<Frame> {
    serde_json::from_str(&fs::read_to_string(frame_file(app)?).ok()?).ok()
}

/// A screen's place and size in points.
fn bounds(monitor: &Monitor) -> (f64, f64, f64, f64) {
    let scale = monitor.scale_factor();
    let position = monitor.position().to_logical::<f64>(scale);
    let size = monitor.size().to_logical::<f64>(scale);
    (position.x, position.y, size.width, size.height)
}

/// The kept frame, fitted to the screen it is on; None on a first launch or when that screen is gone.
pub fn saved<R: Runtime>(app: &AppHandle<R>) -> Option<Frame> {
    let frame = read(app)?;
    // A spot on the title bar, so the window can always be grabbed.
    let (grab_x, grab_y) = (frame.x + 100.0, frame.y + 20.0);
    let monitors = app.available_monitors().ok()?;
    let (left, top, width, height) = monitors.iter().map(bounds).find(|&(left, top, width, height)| {
        grab_x >= left && grab_x < left + width && grab_y >= top && grab_y < top + height
    })?;
    let width_fit = frame.width.min(width).max(MIN_SIZE.0);
    let height_fit = frame.height.min(height).max(MIN_SIZE.1);
    Some(Frame {
        x: frame.x.max(left).min(left + width - 100.0),
        y: frame.y.max(top).min(top + height - 40.0),
        width: width_fit,
        height: height_fit,
        maximized: frame.maximized,
        fullscreen: frame.fullscreen,
    })
}

/// The first-launch size on the main screen: 1280×820, or the screen less a margin when that is smaller.
pub fn launch_size<R: Runtime>(app: &AppHandle<R>) -> (f64, f64) {
    let Ok(Some(monitor)) = app.primary_monitor() else { return LAUNCH_SIZE };
    let (_, _, width, height) = bounds(&monitor);
    (
        LAUNCH_SIZE.0.min(width - 80.0).max(MIN_SIZE.0),
        LAUNCH_SIZE.1.min(height - 120.0).max(MIN_SIZE.1),
    )
}

/// Asks for full screen once the window is first shown (see `show`).
pub fn fullscreen_later(on: bool) {
    if let Ok(mut later) = FULLSCREEN_LATER.lock() {
        *later = on;
    }
}

/// Shows the window, and the first time takes it back to full screen when it was there at the last save.
pub fn show<R: Runtime>(window: &WebviewWindow<R>) {
    let _ = window.show();
    let later = FULLSCREEN_LATER.lock().map(|mut later| std::mem::take(&mut *later)).unwrap_or(false);
    if later {
        let _ = window.set_fullscreen(true);
    }
}

/// Writes the window's frame now. A minimized window keeps the last frame it had; a zoomed or full-screen one keeps
/// its normal frame and records the state beside it.
pub fn save<R: Runtime>(window: &Window<R>) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    let previous = read(window.app_handle());
    let frame = if fullscreen {
        // Leaving full screen goes back to the zoom it had before, so that flag stays as it was.
        let Some(previous) = previous else { return };
        Frame { fullscreen: true, ..previous }
    } else {
        let (Ok(scale), Ok(position), Ok(size)) = (window.scale_factor(), window.outer_position(), window.inner_size())
        else {
            return;
        };
        let position = position.to_logical::<f64>(scale);
        let size = size.to_logical::<f64>(scale);
        let current = Frame {
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
            maximized: window.is_maximized().unwrap_or(false),
            fullscreen: false,
        };
        match previous {
            Some(previous) if current.maximized => Frame { maximized: true, fullscreen: false, ..previous },
            _ => current,
        }
    };
    let Some(path) = frame_file(window.app_handle()) else { return };
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    if let Ok(text) = serde_json::to_string(&frame) {
        let _ = fs::write(path, text);
    }
}

/// Saves once the window has stopped moving or resizing for a moment.
pub fn save_soon<R: Runtime>(window: &Window<R>) {
    let change = CHANGES.fetch_add(1, Ordering::SeqCst) + 1;
    let window = window.clone();
    thread::spawn(move || {
        thread::sleep(SAVE_AFTER);
        if CHANGES.load(Ordering::SeqCst) == change {
            save(&window);
        }
    });
}
