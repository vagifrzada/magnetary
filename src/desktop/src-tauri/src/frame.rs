//! The main window's size and place, kept between launches in `window.json` in the app's data folder.
//!
//! Everything is in points (logical units), never pixels, so a window saved on a 1× screen comes back right on a Retina
//! one. A saved frame is used only when its title bar still lies on a connected screen, and its size is kept between the
//! minimum (below 1024 points the page switches to its phone layout) and that screen's size.

use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Monitor, Runtime, Window};

pub const MIN_SIZE: (f64, f64) = (1024.0, 640.0);
/// The size of a first launch, shrunk to a smaller screen.
const LAUNCH_SIZE: (f64, f64) = (1280.0, 820.0);
/// Moves and resizes come many times a second while dragging; the frame is written once they stop.
const SAVE_AFTER: Duration = Duration::from_millis(400);

static CHANGES: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Deserialize, Clone, Copy)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub maximized: bool,
}

fn frame_file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("window.json"))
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
    let frame: Frame = serde_json::from_str(&fs::read_to_string(frame_file(app)?).ok()?).ok()?;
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

/// Writes the window's frame now. A minimized or full-screen window keeps the last frame it had.
pub fn save<R: Runtime>(window: &Window<R>) {
    if window.is_minimized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let (Ok(scale), Ok(position), Ok(size)) = (window.scale_factor(), window.outer_position(), window.inner_size())
    else {
        return;
    };
    let position = position.to_logical::<f64>(scale);
    let size = size.to_logical::<f64>(scale);
    let frame = Frame {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        maximized: window.is_maximized().unwrap_or(false),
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
