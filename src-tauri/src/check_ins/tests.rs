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
    let app = register_with(mock_builder(), Dialogue::offline())
        .build(mock_context(noop_assets()))
        .unwrap();
    let pet = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    (app, pet)
}

fn invoke(pet: &WebviewWindow<MockRuntime>, body: Value) -> Result<Value, Value> {
    command(pet, "check_in_mood", body)
}

fn command(pet: &WebviewWindow<MockRuntime>, name: &str, body: Value) -> Result<Value, Value> {
    get_ipc_response(
        pet,
        InvokeRequest {
            cmd: name.into(),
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
        assert_eq!(reply["source"], "local");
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
        json!({"mood":"tired","personality":"invalid"}),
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

#[test]
fn offline_check_in_emits_one_labeled_fallback_and_can_switch_to_local() {
    let (_app, pet) = app_with_pet();
    let (tx, rx) = mpsc::channel();
    pet.listen("pet-directive", move |event| {
        tx.send(serde_json::from_str::<Value>(event.payload()).unwrap())
            .unwrap();
    });
    invoke(&pet, json!({"mood":"tired","personality":"energetic"})).unwrap();
    let reply = rx.try_recv().unwrap();
    assert_eq!(reply["source"], "missingkey");
    assert_eq!(reply["kind"], "check_in");
    assert_eq!(reply["mood"], "tired");
    assert_eq!(reply["state"], "appease");
    assert_eq!(reply["message"], CheckInReply::from(Mood::Tired).message);
    invoke(&pet, json!({"mood":"calm"})).unwrap();
    assert_eq!(rx.try_recv().unwrap()["source"], "local");
    assert!(rx.try_recv().is_err());
}

#[test]
fn study_commands_are_inactive_until_started_and_reject_unknown_actions() {
    let (app, pet) = app_with_pet();
    invoke(&pet, json!({"mood": "happy"})).unwrap();
    let (tx, rx) = mpsc::channel();
    pet.listen("pet-directive", move |_| tx.send(()).unwrap());
    let status = command(&pet, "activity_status", json!({})).unwrap();
    assert_eq!(
        status,
        json!({
            "kind":"passive", "activity":"stopped", "estimatedMood":null, "state":"idle"
        })
    );
    assert!(invoke(&pet, status).is_err());
    assert!(rx.try_recv().is_err());
    let reports = app.state::<CheckIns<MockRuntime>>();
    assert_eq!(*reports.latest_report.lock().unwrap(), Some(Mood::Happy));
    assert!(command(&pet, "participant_action", json!({"action":"unknown"})).is_err());
    assert_eq!(
        command(&pet, "stop_activity_demo", json!({})).unwrap(),
        Value::Null
    );
}

#[test]
#[ignore = "loads the Desktop study and starts the local session sensor"]
fn desktop_study_ipc() {
    let (app, pet) = app_with_pet();
    let run = |name, args| command(&pet, name, args);
    let start = |quick| run("start_activity_demo", json!({"quick":quick}));
    invoke(&pet, json!({"mood":"tired"})).unwrap();
    let (tx, rx) = mpsc::channel();
    pet.listen("pet-directive", move |_| tx.send(()).unwrap());
    let status = || {
        let snapshot = run("activity_status", json!({})).unwrap();
        let activity = snapshot["activity"].clone();
        let pose = if activity == "idle" {
            "sleeping"
        } else {
            "idle"
        };
        assert_eq!(
            snapshot,
            json!({
                "kind":"passive", "activity":activity, "estimatedMood":null, "state":pose
            })
        );
        assert!(rx.try_recv().is_err());
        let reports = app.state::<CheckIns<MockRuntime>>();
        assert_eq!(*reports.latest_report.lock().unwrap(), Some(Mood::Tired));
        activity
    };
    assert!(start(false).is_err());
    let preview = run("preview_study", json!({})).unwrap();
    assert_eq!(preview["study"]["collectIdleActivity"], true);
    assert_eq!(status(), "stopped");
    for quick in [false, true] {
        start(quick).unwrap();
        assert!(start(quick).is_err());
        let mut reading = status();
        for _ in 0..50 {
            if reading != "waiting" {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
            reading = status();
        }
        assert!(reading == "active" || reading == "idle");
        if quick {
            on_event(app.handle(), tauri::RunEvent::Exit);
        } else {
            run("stop_activity_demo", json!({})).unwrap();
        }
        assert_eq!(status(), "stopped");
    }
}
