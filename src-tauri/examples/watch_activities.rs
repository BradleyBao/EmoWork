use app_lib::ffi::sensor::{Sensor, SensorError};
use std::{
    thread,
    time::{Duration, Instant},
};

fn main() -> Result<(), SensorError> {
    let mut sensor = Sensor::open()?;
    let deadline = Instant::now() + Duration::from_secs(120);

    while Instant::now() < deadline {
        if let Some(reading) = sensor.read()? {
            println!(
                "{:?} — {:.1} seconds since last input",
                reading.state,
                reading.idle_for.as_secs_f64()
            );
        }

        thread::sleep(Duration::from_millis(250));
    }

    sensor.shutdown()
}
