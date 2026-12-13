use super::*;
use std::{cell::Cell, rc::Rc};

fn fixture() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml")
}

#[test]
fn local_dll_path_is_absolute_and_uses_the_original_filename() {
    let path = library_path();
    assert!(path.is_absolute());
    assert!(
        path.ends_with(Path::new("libs").join(if cfg!(target_os = "macos") {
            "OpenStudyKitCollectors.dylib"
        } else {
            "OpenStudyKitCollectors.dll"
        }))
    );
}

#[cfg(not(any(
    all(windows, target_arch = "x86_64"),
    all(target_os = "macos", target_arch = "aarch64")
)))]
#[test]
fn native_open_explicitly_reports_unsupported_platform() {
    assert!(matches!(
        Sensor::open(),
        Err(SensorError::UnsupportedPlatform)
    ));
}

#[test]
fn missing_file_and_directory_are_rejected_before_loading() {
    let root = fixture().parent().unwrap().to_owned();
    let missing = root.join("missing-test-directory/OpenStudyKitCollectors.dll");
    for path in [&missing, &root] {
        let err = open_library(path, |_| panic!("loader must not run"))
            .err()
            .unwrap();
        assert!(match err {
            SensorError::MissingDll(p) => &p == path && path == &missing,
            SensorError::DllUnavailable { path: p, .. } => &p == path && path == &root,
            _ => false,
        });
    }
}

#[test]
fn native_loader_error_reaches_the_caller() {
    let path = fixture();
    let result = open_library(&path, |p| {
        Err(SensorError::DllUnavailable {
            path: p.into(),
            detail: "injected loader error".into(),
        })
    });
    assert!(
        matches!(result, Err(SensorError::DllUnavailable {path: p, detail}) if p == path && detail == "injected loader error")
    );
}

struct Fake {
    stops: Rc<Cell<u32>>,
    reads: u32,
    fail_stop: bool,
}

impl Backend for Fake {
    fn read(&mut self) -> Result<Option<ActivityReading>, SensorError> {
        self.reads += 1;
        match self.reads {
            1 => Ok(Some(ActivityReading {
                state: ActivityState::Active,
                idle_for: Duration::from_secs(8),
            })),
            2 => Ok(Some(ActivityReading {
                state: ActivityState::Active,
                idle_for: Duration::ZERO,
            })),
            _ => Err(SensorError::ReadFailed("injected read error".into())),
        }
    }

    fn shutdown(self: Box<Self>) -> Result<(), SensorError> {
        self.stops.set(self.stops.get() + 1);
        if self.fail_stop {
            Err(SensorError::ShutdownFailed("injected stop error".into()))
        } else {
            Ok(())
        }
    }
}

fn fake_session(fail_stop: bool) -> (Sensor, Rc<Cell<u32>>) {
    let stops = Rc::new(Cell::new(0));
    let session = open_library(&fixture(), |_| {
        Ok(Box::new(Fake {
            stops: stops.clone(),
            reads: 0,
            fail_stop,
        }))
    })
    .unwrap();
    (session, stops)
}

#[test]
fn readings_and_read_errors_are_forwarded_without_substitution() {
    let (mut session, stops) = fake_session(false);
    assert_eq!(
        session.read().unwrap().unwrap().idle_for,
        Duration::from_secs(8)
    );
    assert_eq!(session.read().unwrap().unwrap().idle_for, Duration::ZERO);
    assert!(
        matches!(session.read(), Err(SensorError::ReadFailed(s)) if s == "injected read error")
    );
    session.shutdown().unwrap();
    assert_eq!(stops.get(), 1);
}

#[test]
fn drop_shuts_down_once_if_caller_leaves_early() {
    let (session, stops) = fake_session(false);
    drop(session);
    assert_eq!(stops.get(), 1);
}

#[test]
fn explicit_shutdown_failure_is_reported_without_a_second_stop() {
    let (session, stops) = fake_session(true);
    assert!(matches!(
        session.shutdown(),
        Err(SensorError::ShutdownFailed(_))
    ));
    assert_eq!(stops.get(), 1);
}

#[cfg(any(
    all(windows, target_arch = "x86_64"),
    all(target_os = "macos", target_arch = "aarch64")
))]
#[test]
fn native_loader_rejects_text_file() {
    assert!(matches!(
        open_library(&fixture(), native::connect),
        Err(SensorError::DllUnavailable { .. })
    ));
}
