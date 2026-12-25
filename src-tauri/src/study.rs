//! Local preview only. Verification, consent and full enrollment belong to Participant.
mod demo;
mod package;

use crate::models::{Activity, PassiveDirective};
use demo::Demo;
use package::Study;
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, Runtime, State};

const RELEASE: &str =
    "https://github.com/BradleyBao/OpenStudyKit/releases/tag/participant%2Fv0.2.0-beta.2";
const UNAVAILABLE: &str = "Study preview unavailable. Reopen EmoWork.";

#[derive(Default)]
pub(crate) struct Session {
    study: Option<Study>,
    demo: Option<Demo>,
    shutdown_failed: bool,
}

impl Session {
    pub(crate) fn stop(&mut self) -> Result<(), &'static str> {
        if self.shutdown_failed {
            return Err(demo::SHUTDOWN_FAILED);
        }
        let result = self.demo.take().map_or(Ok(()), Demo::stop);
        // A consumed handle cannot be retried. Never report a clean stop
        // after the native library failed to stop or destroy the session.
        self.shutdown_failed = result == Err(demo::SHUTDOWN_FAILED);
        result
    }

    fn status(&mut self) -> Result<Activity, &'static str> {
        if let Some(status) = self.demo.as_ref().and_then(Demo::poll) {
            return Ok(status);
        }
        self.stop()?;
        Ok(Activity::Stopped)
    }

    fn threshold(&self, study: &Study, quick: bool) -> Result<u16, &'static str> {
        if self.shutdown_failed {
            return Err(demo::SHUTDOWN_FAILED);
        }
        if self.study.as_ref() != Some(study) {
            return Err("Study changed. Reload the preview before starting.");
        }
        if !study.collect_idle_activity {
            return Err("This package does not include session activity.");
        }
        Ok(if quick {
            5
        } else {
            study.idle_threshold_seconds
        })
    }
}

fn desktop_file<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, &'static str> {
    Ok(app
        .path()
        .desktop_dir()
        .map_err(|_| "Desktop unavailable.")?
        .join("EmoWork.osk"))
}

// Participant is distributed as a portable app. Never execute paths supplied by a package.
fn participant() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let app = PathBuf::from("/Applications/Participant.app");
        if app.is_dir() {
            return Some(app);
        }
        let user_app = std::env::home_dir()?.join("Applications/Participant.app");
        if user_app.is_dir() {
            return Some(user_app);
        }
    }
    #[cfg(windows)]
    {
        let app =
            PathBuf::from(std::env::var_os("ProgramFiles")?).join("OpenStudyKit/Participant.exe");
        if app.is_file() {
            return Some(app);
        }
    }
    None
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview {
    study: Study,
    participant_installed: bool,
}

#[tauri::command]
pub(crate) async fn preview_study<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, Mutex<Session>>,
) -> Result<Preview, &'static str> {
    let mut session = state.lock().map_err(|_| UNAVAILABLE)?;
    session.stop()?;
    session.study = None;
    let study = package::load(&desktop_file(&app)?)?;
    session.study = Some(study.clone());
    Ok(Preview {
        study,
        participant_installed: participant().is_some(),
    })
}

#[tauri::command]
pub(crate) async fn start_activity_demo<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, Mutex<Session>>,
    quick: bool,
) -> Result<(), &'static str> {
    let mut session = state.lock().map_err(|_| UNAVAILABLE)?;
    if session.demo.is_some() {
        return Err("A demo is already running.");
    }
    let study = package::load(&desktop_file(&app)?)?;
    let seconds = session.threshold(&study, quick)?;
    session.demo = Some(Demo::start(seconds)?);
    Ok(())
}

#[tauri::command]
pub(crate) async fn activity_status(
    state: State<'_, Mutex<Session>>,
) -> Result<PassiveDirective, &'static str> {
    let activity = state.lock().map_err(|_| UNAVAILABLE)?.status()?;
    Ok(PassiveDirective::new(activity, None))
}

#[tauri::command]
pub(crate) async fn stop_activity_demo(
    state: State<'_, Mutex<Session>>,
) -> Result<(), &'static str> {
    state.lock().map_err(|_| UNAVAILABLE)?.stop()
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Action {
    Reveal,
    Launch,
    Download,
}

#[tauri::command]
pub(crate) async fn participant_action<R: Runtime>(
    app: AppHandle<R>,
    action: Action,
) -> Result<(), &'static str> {
    match action {
        Action::Reveal => tauri_plugin_opener::reveal_item_in_dir(desktop_file(&app)?),
        Action::Download => tauri_plugin_opener::open_url(RELEASE, None::<&str>),
        Action::Launch => {
            let path = participant().ok_or("Open Participant manually or install it first.")?;
            tauri_plugin_opener::open_path(path, None::<&str>)
        }
    }
    .map_err(|_| "Could not open this item. Try opening it manually.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demo_requires_same_preview_and_explicit_session_activity() {
        let mut session = Session::default();
        let mut study: Study = serde_json::from_value(serde_json::json!({
            "Id": "769bd997-758d-4882-a471-1c94e52acb0f", "Title": "Demo",
            "TimingMode":"Duration", "DurationMinutes":30, "DataDestination":"Csv",
            "IdleThresholdSeconds": 43, "CollectIdleActivity": true
        }))
        .unwrap();
        assert!(session.threshold(&study, true).is_err());
        session.study = Some(study.clone());
        assert_eq!(session.threshold(&study, false), Ok(43));
        assert_eq!(session.threshold(&study, true), Ok(5));
        study.idle_threshold_seconds = 60;
        assert!(session.threshold(&study, true).is_err());
        study.collect_idle_activity = false;
        session.study = Some(study.clone());
        assert!(session.threshold(&study, false).is_err());
        assert!(session.threshold(&study, true).is_err());
        assert_eq!(session.status(), Ok(Activity::Stopped));
        session.stop().unwrap();
    }

    #[test]
    fn a_failed_native_shutdown_stays_visible() {
        let mut session = Session {
            shutdown_failed: true,
            ..Default::default()
        };
        assert_eq!(session.status(), Err(demo::SHUTDOWN_FAILED));
        assert_eq!(session.stop(), Err(demo::SHUTDOWN_FAILED));
    }

    #[test]
    fn handoff_does_not_accept_arbitrary_targets() {
        for target in ["https://example.org", "./Participant.app", "run"] {
            assert!(serde_json::from_str::<Action>(&format!("{target:?}")).is_err());
        }
    }
}
