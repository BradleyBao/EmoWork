use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
	        let window = app.get_webview_window("main").unwrap();
            #[cfg(target_os = "macos")]
            {
                use cocoa::appkit::{NSWindow, NSWindowCollectionBehavior};
                use cocoa::base::id;

                // 获取底层的 NSWindow 指针
                let ns_window = window.ns_window().unwrap() as id;
                unsafe {
                    // 保留原有的集合行为，并追加 Stationary（防止点击桌面时被推走）和 CanJoinAllSpaces（在所有桌面空间显示）
                    let mut behavior = ns_window.collectionBehavior();
                    behavior |= NSWindowCollectionBehavior::NSWindowCollectionBehaviorStationary
                        | NSWindowCollectionBehavior::NSWindowCollectionBehaviorCanJoinAllSpaces;
                    
                    ns_window.setCollectionBehavior_(behavior);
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
