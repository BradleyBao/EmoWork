//! Run explicitly in a disposable checkout with the synthetic fixture installed.
use app_lib::ffi::sensor::{ActivityState, Sensor};
use std::time::Duration;

#[test]
#[ignore = "requires the synthetic session_collector fixture at the local library path"]
fn loads_reads_stops_and_reopens_the_fixture() {
    // The fixture refuses a second session until the previous handle is destroyed.
    drop(Sensor::open().expect("open session for implicit shutdown"));
    for _ in 0..2 {
        let mut sensor = Sensor::open().expect("load library and start session");
        let active = sensor.read().unwrap().expect("initial active event");
        assert_eq!(active.state, ActivityState::Active);
        assert_eq!(active.idle_for, Duration::ZERO);
        let idle = sensor.read().unwrap().expect("idle event after resizing");
        assert_eq!(idle.state, ActivityState::Idle);
        assert_eq!(idle.idle_for, Duration::from_millis(72125));
        assert!(sensor.read().unwrap().is_none());
        sensor.shutdown().expect("stop and destroy the handle");
    }
}
