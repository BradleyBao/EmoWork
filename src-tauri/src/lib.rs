pub mod ffi;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    check_ins::register(tauri::Builder::default())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(check_ins::on_event);
}

mod ai;
mod check_ins;
pub mod models;
mod study;
