//! Native C ABI from OpenStudyKit 0.2.0-alpha.2 native-collectors.md.
use super::*;
use libloading::Library;
use std::sync::Mutex;

const SESSION: i32 = 4;
const MAX_EVENT: usize = 65536; // session state JSON is normally under 256 bytes
type Supported = unsafe extern "C" fn() -> i32;
type Create = unsafe extern "C" fn(i32, *const u8, i32, *mut i64) -> i32;
type Lifecycle = unsafe extern "C" fn(i64) -> i32;
type Read = unsafe extern "C" fn(i64, *mut u8, i32) -> i32;

// Native AOT libraries cannot be unloaded. One library per process, with
// fresh handles for individual sessions. Loading errors can be retried.
static LIBRARY: Mutex<Option<&'static Library>> = Mutex::new(None);

struct Api {
    start: Lifecycle,
    stop: Lifecycle,
    destroy: Lifecycle,
    read: Read,
    create: Create,
    supported: Supported,
}
struct Session {
    api: Api,
    handle: i64,
}

fn detail(op: &str, code: i32) -> String {
    let meaning = match code {
        -1 => "invalid argument or handle",
        -2 => "unsupported collector",
        -3 => "native operation failed",
        _ => "unexpected status",
    };
    format!("{op} returned {code} ({meaning})")
}

pub(super) fn connect(path: &Path, seconds: u16) -> Result<Box<dyn Backend>, SensorError> {
    let unavailable = |e: libloading::Error| SensorError::DllUnavailable {
        path: path.into(),
        detail: e
            .source()
            .map_or_else(|| e.to_string(), |cause| format!("{e} ({cause})")),
    };
    // Only called with the trusted library in the app bundle or development checkout.
    let mut slot = LIBRARY.lock().expect("library load mutex");
    let lib = if let Some(lib) = *slot {
        lib
    } else {
        #[cfg(windows)]
        let lib: Library = {
            use libloading::os::windows::{
                LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR, LOAD_LIBRARY_SEARCH_SYSTEM32, Library,
            };
            unsafe {
                Library::load_with_flags(
                    path,
                    LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32,
                )
            }
            .map_err(unavailable)?
            .into()
        };
        #[cfg(not(windows))]
        let lib = unsafe { Library::new(path) }.map_err(unavailable)?;
        let lib = &*Box::leak(Box::new(lib));
        *slot = Some(lib);
        lib
    };
    drop(slot);
    // SAFETY: Signatures and cdecl convention match the supplied ABI. Each
    // returned function pointer remains valid because the library stays loaded.
    let api = unsafe {
        Api {
            start: *lib.get::<Lifecycle>(b"osk_start").map_err(unavailable)?,
            stop: *lib.get::<Lifecycle>(b"osk_stop").map_err(unavailable)?,
            destroy: *lib.get::<Lifecycle>(b"osk_destroy").map_err(unavailable)?,
            read: *lib.get::<Read>(b"osk_read").map_err(unavailable)?,
            create: *lib.get::<Create>(b"osk_create").map_err(unavailable)?,
            supported: *lib
                .get::<Supported>(b"osk_supported_collectors")
                .map_err(unavailable)?,
        }
    };
    api.start_session(seconds)
}

impl Api {
    fn start_session(self, seconds: u16) -> Result<Box<dyn Backend>, SensorError> {
        let mask = unsafe { (self.supported)() };
        if mask < 0 {
            return Err(SensorError::StartFailed(detail(
                "supported_collectors",
                mask,
            )));
        }
        if mask & SESSION == 0 {
            return Err(SensorError::StartFailed(
                "session activity is unavailable".into(),
            ));
        }
        let mut handle = 0;
        let options = serde_json::json!({
            "recordLock": false, "recordSleep": false, "thresholdSeconds": seconds
        })
        .to_string();
        // The native call reads the UTF-8 options before returning.
        let rc =
            unsafe { (self.create)(SESSION, options.as_ptr(), options.len() as i32, &mut handle) };
        if rc != 0 {
            return Err(SensorError::StartFailed(detail("create", rc)));
        }
        let rc = unsafe { (self.start)(handle) };
        if rc != 0 {
            let destroyed = unsafe { (self.destroy)(handle) };
            return Err(SensorError::StartFailed(format!(
                "{}; destroy returned {destroyed}",
                detail("start", rc)
            )));
        }
        Ok(Box::new(Session { api: self, handle }))
    }
}

fn decode(bytes: &[u8]) -> Result<ActivityReading, SensorError> {
    let fail = || SensorError::ReadFailed("invalid session activity event".into());
    let e: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| fail())?;
    if e["collectorId"] != "idle-activity" {
        return Err(fail());
    }
    let state = match e["eventType"].as_str() {
        Some("active") => ActivityState::Active,
        Some("idle") => ActivityState::Idle,
        _ => return Err(fail()),
    };
    let secs: f64 = e["data"]["secondsSinceLastInput"]
        .as_str()
        .ok_or_else(fail)?
        .parse()
        .map_err(|_| fail())?;
    let idle_for = Duration::try_from_secs_f64(secs).map_err(|_| fail())?;
    Ok(ActivityReading { state, idle_for })
}

// Called only when the return value fits the supplied buffer.
fn decode_read(count: i32, bytes: &[u8]) -> Result<Option<ActivityReading>, SensorError> {
    match count {
        0 => Ok(None),
        n if n < 0 => Err(SensorError::ReadFailed(detail("read", n))),
        n => decode(&bytes[..n as usize]).map(Some),
    }
}

impl Backend for Session {
    fn read(&mut self) -> Result<Option<ActivityReading>, SensorError> {
        // Query without consuming. With a single reader, a larger head can
        // still replace the previous one if the bounded native queue overflows.
        let mut bytes = [0u8; 512];
        let mut len =
            unsafe { (self.api.read)(self.handle, bytes.as_mut_ptr(), bytes.len() as i32) };
        if len <= bytes.len() as i32 {
            return decode_read(len, &bytes);
        }
        // The next event was larger than the stack buffer and is still queued.
        for _ in 0..4 {
            if len as usize > MAX_EVENT {
                return Err(SensorError::ReadFailed("oversized session event".into()));
            }
            let mut larger = vec![0; len as usize];
            let actual = unsafe { (self.api.read)(self.handle, larger.as_mut_ptr(), len) };
            if actual <= len {
                return decode_read(actual, &larger);
            }
            len = actual;
        }
        Err(SensorError::ReadFailed(
            "session event could not be read after resizing".into(),
        ))
    }

    fn shutdown(self: Box<Self>) -> Result<(), SensorError> {
        let stopped = unsafe { (self.api.stop)(self.handle) };
        let destroyed = unsafe { (self.api.destroy)(self.handle) };
        if (stopped, destroyed) == (0, 0) {
            Ok(())
        } else {
            Err(SensorError::ShutdownFailed(format!(
                "stop returned {stopped}, destroy returned {destroyed}"
            )))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn documented_idle_and_active_events_decode() {
        for (kind, expected) in [
            ("idle", ActivityState::Idle),
            ("active", ActivityState::Active),
        ] {
            let v = serde_json::json!({"collectorId":"idle-activity","eventType":kind,"data":{"secondsSinceLastInput":"2.125"}});
            let r = decode(&serde_json::to_vec(&v).unwrap()).unwrap();
            assert_eq!(
                (r.state, r.idle_for),
                (expected, Duration::from_millis(2125))
            );
        }
    }
    #[test]
    fn bad_events_never_turn_into_fake_readings() {
        for secs in ["-0.1", "NaN", "inf", "1e300", ""] {
            let v = serde_json::json!({"collectorId":"idle-activity","eventType":"idle","data":{"secondsSinceLastInput":secs}});
            assert!(decode(&serde_json::to_vec(&v).unwrap()).is_err());
        }
        assert!(decode(b"{}").is_err());
        assert!(decode(b"not JSON").is_err());
    }
}
