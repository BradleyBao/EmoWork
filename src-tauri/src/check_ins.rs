use crate::models::{CheckInReply, Mood};
use std::sync::Mutex;
use tauri::{Emitter, Manager, Runtime, State, WebviewWindow, async_runtime};
use tokio::sync::{mpsc, oneshot};

const PET_DIRECTIVE: &str = "pet-directive";

struct CheckIn<R: Runtime> {
    window: WebviewWindow<R>,
    mood: Mood,
    result: oneshot::Sender<Result<(), String>>,
}

struct CheckIns<R: Runtime> {
    latest_report: Mutex<Option<Mood>>,
    pending: mpsc::Sender<CheckIn<R>>,
    worker: async_runtime::JoinHandle<()>,
}

impl<R: Runtime> CheckIns<R> {
    fn start() -> Self {
        // One consumer keeps replies in order and sleeps when no one checks in.
        let (pending, mut queue) = mpsc::channel::<CheckIn<R>>(8);
        let worker = async_runtime::spawn(async move {
            while let Some(request) = queue.recv().await {
                let window = &request.window;
                let state = window.state::<Self>();
                let result = state.respond(window, request.mood);
                let _ = request.result.send(result);
            }
        });
        Self {
            latest_report: Mutex::new(None),
            pending,
            worker,
        }
    }

    fn respond(&self, window: &WebviewWindow<R>, mood: Mood) -> Result<(), String> {
        window
            .emit_to(window.label(), PET_DIRECTIVE, CheckInReply::from(mood))
            .map_err(|error| error.to_string())?;
        *self
            .latest_report
            .lock()
            .map_err(|_| "Check-in unavailable")? = Some(mood);
        Ok(())
    }
}

pub(super) fn on_event<R: Runtime>(app: &tauri::AppHandle<R>, event: tauri::RunEvent) {
    // ExitRequested can be cancelled. Stop only when the app is actually exiting.
    if matches!(event, tauri::RunEvent::Exit) {
        app.state::<CheckIns<R>>().worker.abort();
    }
}

#[tauri::command]
async fn check_in_mood<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, CheckIns<R>>,
    mood: Mood,
) -> Result<(), String> {
    let (result, reply) = oneshot::channel();
    state
        .pending
        .try_send(CheckIn {
            window,
            mood,
            result,
        })
        .map_err(|err| match err {
            mpsc::error::TrySendError::Full(_) => "Check-in busy",
            mpsc::error::TrySendError::Closed(_) => "Check-in unavailable",
        })?;
    reply.await.map_err(|_| "Check-in unavailable")?
}

pub(super) fn register<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .manage(CheckIns::<R>::start())
        .invoke_handler(tauri::generate_handler![
            check_in_mood,
            crate::get_cursor_position
        ])
}

#[cfg(test)]
mod tests;
