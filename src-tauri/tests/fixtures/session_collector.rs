//! Standalone C ABI test library. It never accesses operating-system input.
use std::sync::Mutex;

const HANDLE: i64 = 1_i64 << 37;
const SAMPLE: &[u8] = br#"{"collectorId":"idle-activity","eventType":"idle","data":{"secondsSinceLastInput":"72.125"}}"#;

#[derive(PartialEq)]
enum Phase {
    Absent,
    Created,
    Running,
    Stopped,
}
static PHASE: Mutex<Phase> = Mutex::new(Phase::Absent);
static READ_COUNT: Mutex<usize> = Mutex::new(0);

#[no_mangle]
pub extern "C" fn osk_supported_collectors() -> i32 {
    4
}

#[no_mangle]
pub unsafe extern "C" fn osk_create(
    kind: i32,
    options: *const u8,
    length: i32,
    handle: *mut i64,
) -> i32 {
    let mut phase = PHASE.lock().unwrap();
    if *phase != Phase::Absent || kind != 4 || options.is_null() || handle.is_null() || length <= 0
    {
        return -1;
    }
    let options = std::slice::from_raw_parts(options, length as usize);
    if options != br#"{"recordLock":false,"recordSleep":false,"thresholdSeconds":60}"# {
        return -1;
    }
    handle.write(HANDLE);
    *phase = Phase::Created;
    *READ_COUNT.lock().unwrap() = 0;
    0
}

fn transition(handle: i64, from: Phase, to: Phase) -> i32 {
    let mut phase = PHASE.lock().unwrap();
    if handle != HANDLE || *phase != from {
        return -1;
    }
    *phase = to;
    0
}

#[no_mangle]
pub extern "C" fn osk_start(handle: i64) -> i32 {
    transition(handle, Phase::Created, Phase::Running)
}

#[no_mangle]
pub unsafe extern "C" fn osk_read(handle: i64, output: *mut u8, capacity: i32) -> i32 {
    if handle != HANDLE || *PHASE.lock().unwrap() != Phase::Running || capacity < 0 {
        return -1;
    }
    let mut consumed = READ_COUNT.lock().unwrap();
    if *consumed == 1 {
        return 0;
    }
    // Pad valid JSON to force a retry with a larger caller-owned buffer.
    let size = SAMPLE.len() + 700;
    if (capacity as usize) >= size {
        if output.is_null() {
            return -1;
        }
        std::ptr::copy_nonoverlapping(SAMPLE.as_ptr(), output, SAMPLE.len());
        std::ptr::write_bytes(output.add(SAMPLE.len()), b' ', size - SAMPLE.len());
        *consumed += 1;
    }
    size as i32
}

#[no_mangle]
pub extern "C" fn osk_stop(handle: i64) -> i32 {
    transition(handle, Phase::Running, Phase::Stopped)
}
#[no_mangle]
pub extern "C" fn osk_destroy(handle: i64) -> i32 {
    transition(handle, Phase::Stopped, Phase::Absent)
}
