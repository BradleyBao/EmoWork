//! Run from the development checkout. Starts session activity only and exits.
use app_lib::ffi::sensor::{Sensor, SensorError};
use std::{
    process::ExitCode,
    thread,
    time::{Duration, Instant},
};

fn probe() -> Result<(), SensorError> {
    let mut sensor = Sensor::open()?;
    let deadline = Instant::now() + Duration::from_secs(5);
    let reading = loop {
        match sensor.read() {
            Ok(Some(r)) => break Ok(r),
            Err(e) => break Err(e),
            Ok(None) if Instant::now() >= deadline => {
                break Err(SensorError::ReadFailed(
                    "no session event within 5 seconds".into(),
                ));
            }
            Ok(None) => thread::sleep(Duration::from_millis(100)),
        }
    };
    sensor.shutdown()?;
    let r = reading?;
    println!(
        "Real session event: {:?}, idle for {:?}. Collector stopped and destroyed.",
        r.state, r.idle_for
    );
    Ok(())
}

fn main() -> ExitCode {
    match probe() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("Collector unavailable: {e}");
            ExitCode::FAILURE
        }
    }
}
