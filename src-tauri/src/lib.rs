pub mod ffi;

#[derive(serde::Serialize)]
struct CursorPosition {
    x: f64,
    y: f64,
}

#[tauri::command]
fn get_cursor_position(window: tauri::WebviewWindow) -> Option<CursorPosition> {
    let cursor = window.cursor_position().ok()?;
    let win_pos = window.inner_position().ok()?;
    let scale = window.scale_factor().ok()?;
    if scale <= 0.0 {
        return None;
    }
    Some(CursorPosition {
        x: (cursor.x - win_pos.x as f64) / scale,
        y: (cursor.y - win_pos.y as f64) / scale,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_cursor_position])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
                use tauri::Manager;
                let window = app.get_webview_window("main").unwrap();

                let ns_window = window.ns_window().unwrap() as *mut NSWindow;
                unsafe {
                    let ns_window = &*ns_window;
                    let mut behavior = ns_window.collectionBehavior();
                    behavior |= NSWindowCollectionBehavior::Stationary
                        | NSWindowCollectionBehavior::CanJoinAllSpaces;

                    ns_window.setCollectionBehavior(behavior);
                }
            }
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
