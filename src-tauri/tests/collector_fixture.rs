//! Run explicitly in a disposable checkout with the synthetic fixture installed.
use app_lib::ffi::sensor::{ActivityState, Sensor};
use std::time::Duration;

#[test]
#[ignore = "requires the synthetic session_collector fixture at the local library path"]
fn loads_reads_stops_and_reopens_the_fixture() {
    for _ in 0..2 {
        let mut sensor = Sensor::open().expect("load library and start session");
        let reading = sensor.read().unwrap().expect("queued fixture event");
        assert_eq!(reading.state, ActivityState::Idle);
        assert_eq!(reading.idle_for, Duration::from_millis(72125));
        assert!(sensor.read().unwrap().is_none());
        sensor.shutdown().expect("stop and destroy the handle");
    }
}
