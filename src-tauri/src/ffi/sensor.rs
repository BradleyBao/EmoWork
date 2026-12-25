//! OpenStudyKit session activity adapter for the activity engine. No simulated production readings.

use std::{error::Error, fmt, path::PathBuf, time::Duration};

#[cfg(any(test, all(windows, target_arch = "x86_64"), target_os = "macos"))]
use std::{fs, io, path::Path};

/// Session state transitions from the collector. This is an owned Rust value.
/// Zero means input just occurred. An unavailable collector must return an error.
#[derive(Debug, PartialEq, Eq)]
pub struct ActivityReading {
    pub state: ActivityState,
    pub idle_for: Duration,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ActivityState {
    Active,
    Idle,
}

#[derive(Debug)]
pub enum SensorError {
    UnsupportedPlatform,
    MissingDll(PathBuf),
    DllUnavailable { path: PathBuf, detail: String },
    StartFailed(String),
    ReadFailed(String),
    ShutdownFailed(String),
}

impl fmt::Display for SensorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedPlatform => write!(f, "this adapter needs Windows x64 or macOS"),
            Self::MissingDll(p) => write!(f, "collector library missing at {}", p.display()),
            Self::DllUnavailable { path, detail } => write!(
                f,
                "collector library unavailable at {} ({detail})",
                path.display()
            ),
            Self::StartFailed(detail) => write!(f, "collector start failed ({detail})"),
            Self::ReadFailed(detail) => write!(f, "collector read failed ({detail})"),
            Self::ShutdownFailed(detail) => write!(f, "collector shutdown failed ({detail})"),
        }
    }
}
impl Error for SensorError {}

// Each backend owns its live session.
// Keep the public Sensor on its creating thread until thread affinity is known.
trait Backend {
    fn read(&mut self) -> Result<Option<ActivityReading>, SensorError>;
    fn shutdown(self: Box<Self>) -> Result<(), SensorError>;
}

pub struct Sensor {
    backend: Option<Box<dyn Backend>>,
}

impl Sensor {
    /// Open the locally supplied session collector with its usual 60-second threshold.
    pub fn open() -> Result<Self, SensorError> {
        Self::open_with_threshold(60)
    }

    /// Session activity only. Never request lock, sleep, keyboard, mouse or window events.
    pub fn open_with_threshold(seconds: u16) -> Result<Self, SensorError> {
        if !(1..=3600).contains(&seconds) {
            return Err(SensorError::StartFailed("invalid idle threshold".into()));
        }
        #[cfg(any(all(windows, target_arch = "x86_64"), target_os = "macos"))]
        {
            open_library(&library_path(), |path| native::connect(path, seconds))
        }
        #[cfg(not(any(all(windows, target_arch = "x86_64"), target_os = "macos")))]
        {
            Err(SensorError::UnsupportedPlatform)
        }
    }

    /// Nonblocking. An empty queue means no new transition.
    pub fn read(&mut self) -> Result<Option<ActivityReading>, SensorError> {
        self.backend
            .as_mut()
            .expect("open sensor owns a backend")
            .read()
    }

    /// Consumes the session. Drop also attempts shutdown if the caller omits it.
    pub fn shutdown(mut self) -> Result<(), SensorError> {
        self.finish()
    }

    fn finish(&mut self) -> Result<(), SensorError> {
        self.backend.take().map_or(Ok(()), |b| b.shutdown())
    }
}

impl Drop for Sensor {
    fn drop(&mut self) {
        let _ = self.finish();
    }
}

#[cfg(any(test, all(windows, target_arch = "x86_64"), target_os = "macos"))]
fn library_path() -> PathBuf {
    #[cfg(target_os = "macos")]
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
        && dir.ends_with("Contents/MacOS")
        && let Some(contents) = dir.parent()
    {
        let bundled = contents.join("Frameworks/OpenStudyKitCollectors.dylib");
        if bundled.is_file() || !cfg!(debug_assertions) {
            return bundled;
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("libs")
        .join(if cfg!(target_os = "macos") {
            "OpenStudyKitCollectors.dylib"
        } else {
            "OpenStudyKitCollectors.dll"
        })
}

#[cfg(any(test, all(windows, target_arch = "x86_64"), target_os = "macos"))]
fn open_library(
    path: &Path,
    connect: impl FnOnce(&Path) -> Result<Box<dyn Backend>, SensorError>,
) -> Result<Sensor, SensorError> {
    match fs::metadata(path) {
        Ok(m) if m.is_file() => Ok(Sensor {
            backend: Some(connect(path)?),
        }),
        Ok(_) => Err(SensorError::DllUnavailable {
            path: path.into(),
            detail: "expected a regular file".into(),
        }),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Err(SensorError::MissingDll(path.into())),
        Err(e) => Err(SensorError::DllUnavailable {
            path: path.into(),
            detail: e.to_string(),
        }),
    }
}

#[cfg(any(all(windows, target_arch = "x86_64"), target_os = "macos"))]
mod native;

#[cfg(test)]
mod tests;
