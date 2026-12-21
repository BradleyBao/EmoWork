use crate::ai::openai::Dialogue;
use crate::models::{CheckInReply, Mood, Personality};
use crate::study;
use std::sync::Mutex;
use std::time::Instant;
use tauri::{Emitter, Manager, Runtime, State, WebviewWindow, async_runtime};
use tokio::sync::{mpsc, oneshot};

const PET_DIRECTIVE: &str = "pet-directive";

struct CheckIn<R: Runtime> {
    window: WebviewWindow<R>,
    mood: Mood,
    personality: Option<Personality>,
    result: oneshot::Sender<Result<(), String>>,
}

struct CheckIns<R: Runtime> {
    latest_report: Mutex<Option<Mood>>,
    pending: mpsc::Sender<CheckIn<R>>,
    worker: async_runtime::JoinHandle<()>,
}

impl<R: Runtime> CheckIns<R> {
    fn start(dialogue: Dialogue) -> Self {
        // One consumer keeps replies in order and sleeps when no one checks in.
        let (pending, mut queue) = mpsc::channel::<CheckIn<R>>(8);
        let worker = async_runtime::spawn(async move {
            let mut last_check_in: Option<Instant> = None;
            while let Some(request) = queue.recv().await {
                let window = &request.window;
                let state = window.state::<Self>();
                let now = Instant::now();
                let directive = dialogue
                    .reply(
                        request.mood,
                        request.personality,
                        last_check_in.map(|then| now.duration_since(then)),
                    )
                    .await;
                let result = state.respond(window, directive);
                if result.is_ok() {
                    last_check_in = Some(now);
                }
                let _ = request.result.send(result);
            }
        });
        Self {
            latest_report: Mutex::new(None),
            pending,
            worker,
        }
    }

    fn respond(&self, window: &WebviewWindow<R>, directive: CheckInReply) -> Result<(), String> {
        let mood = directive.mood;
        window
            .emit_to(window.label(), PET_DIRECTIVE, directive)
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
        if let Ok(mut session) = app.state::<Mutex<study::Session>>().lock() {
            let _ = session.stop();
        }
    }
}

#[tauri::command]
async fn check_in_mood<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, CheckIns<R>>,
    mood: Mood,
    personality: Option<Personality>,
) -> Result<(), String> {
    let (result, reply) = oneshot::channel();
    state
        .pending
        .try_send(CheckIn {
            window,
            mood,
            personality,
            result,
        })
        .map_err(|err| match err {
            mpsc::error::TrySendError::Full(_) => "Check-in busy",
            mpsc::error::TrySendError::Closed(_) => "Check-in unavailable",
        })?;
    reply.await.map_err(|_| "Check-in unavailable")?
}

pub(super) fn register<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    register_with(builder, Dialogue::configured())
}

fn register_with<R: Runtime>(builder: tauri::Builder<R>, dialogue: Dialogue) -> tauri::Builder<R> {
    builder
        .manage(CheckIns::<R>::start(dialogue))
        .manage(Mutex::new(study::Session::default()))
        .invoke_handler(tauri::generate_handler![
            check_in_mood,
            study::preview_study,
            study::start_activity_demo,
            study::activity_status,
            study::stop_activity_demo,
            study::participant_action
        ])
}

#[cfg(test)]
mod tests;
