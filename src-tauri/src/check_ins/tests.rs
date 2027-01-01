use super::*;
use serde_json::{Value, json};
use std::{sync::mpsc, time::Duration};
use tauri::{
    Listener, WebviewWindowBuilder,
    ipc::CallbackFn,
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

fn app_with_pet() -> (tauri::App<MockRuntime>, WebviewWindow<MockRuntime>) {
    let app = register(mock_builder())
        .build(mock_context(noop_assets()))
        .unwrap();
    let pet = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    (app, pet)
}

fn invoke(pet: &WebviewWindow<MockRuntime>, body: Value) -> Result<Value, Value> {
    invoke_command(pet, "check_in_mood", body)
}

fn invoke_command(
    pet: &WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
) -> Result<Value, Value> {
    get_ipc_response(
        pet,
        InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: if cfg!(windows) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body: body.into(),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.into(),
        },
    )
    .map(|response| response.deserialize().unwrap())
}

#[test]
fn cursor_tracking_and_check_ins_share_one_handler() {
    let (_app, pet) = app_with_pet();
    assert_eq!(
        invoke_command(&pet, "get_cursor_position", json!({})).unwrap(),
        json!({"x": 0.0, "y": 0.0})
    );
    assert_eq!(invoke(&pet, json!({"mood": "happy"})).unwrap(), Value::Null);
}

#[test]
fn each_mood_emits_one_reply_only_to_the_sender() {
    let (app, pet) = app_with_pet();
    let other = WebviewWindowBuilder::new(&app, "other", Default::default())
        .build()
        .unwrap();
    let (tx, rx) = mpsc::channel();
    for window in [&pet, &other] {
        let tx = tx.clone();
        let label = window.label().to_owned();
        window.listen("pet-directive", move |event| {
            let payload: Value = serde_json::from_str(event.payload()).unwrap();
            tx.send((label.clone(), payload)).unwrap();
        });
    }

    let state = app.state::<CheckIns<MockRuntime>>();
    assert_eq!(*state.latest_report.lock().unwrap(), None);
    for (sender, input, mood, expected_state) in [
        (&pet, "happy", Mood::Happy, "happy"),
        (&other, "calm", Mood::Calm, "idle"),
        (&pet, "tired", Mood::Tired, "appease"),
        (&pet, "stressed", Mood::Stressed, "appease"),
    ] {
        assert_eq!(invoke(sender, json!({"mood": input})).unwrap(), Value::Null);
        let (label, reply) = rx.try_recv().unwrap();
        assert_eq!(label, sender.label());
        assert_eq!(reply["kind"], "check_in");
        assert_eq!(reply["mood"], input);
        assert!(reply.get("activity").is_none());
        assert!(reply.get("estimatedMood").is_none());
        assert_eq!(reply["state"], expected_state);
        assert!(!reply["message"].as_str().unwrap().trim().is_empty());
        assert!(rx.try_recv().is_err());
        assert_eq!(*state.latest_report.lock().unwrap(), Some(mood));
    }
}

#[test]
fn invalid_input_preserves_the_previous_mood_without_emitting() {
    let (app, pet) = app_with_pet();
    invoke(&pet, json!({"mood": "calm"})).unwrap();
    let (tx, rx) = mpsc::channel();
    pet.listen("pet-directive", move |_| tx.send(()).unwrap());
    for invalid in [
        json!({}),
        json!({"mood":"unknown"}),
        json!({"mood":null}),
        json!({"mood":42}),
    ] {
        assert!(invoke(&pet, invalid).is_err());
        assert!(rx.try_recv().is_err());
    }
    let state = app.state::<CheckIns<MockRuntime>>();
    assert_eq!(*state.latest_report.lock().unwrap(), Some(Mood::Calm));
}

#[test]
fn app_exit_stops_the_worker_and_rejects_late_requests() {
    let (app, pet) = app_with_pet();
    let state = app.state::<CheckIns<MockRuntime>>();
    on_event(app.handle(), tauri::RunEvent::Exit);
    async_runtime::block_on(async {
        tokio::time::timeout(Duration::from_secs(2), state.pending.closed())
            .await
            .expect("worker did not stop");
    });
    assert_eq!(
        invoke(&pet, json!({"mood": "happy"})).unwrap_err(),
        "Check-in unavailable"
    );
    assert_eq!(*state.latest_report.lock().unwrap(), None);
}
