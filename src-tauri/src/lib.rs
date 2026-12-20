#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
