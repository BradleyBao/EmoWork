//! Only the OS active/idle state crosses this thread boundary. The native
//! handle stays on the same thread from creation through shutdown.
use crate::ffi::sensor::{ActivityState, Sensor, SensorError};
use crate::models::Activity;
use std::{
    sync::mpsc::{self, Receiver, Sender},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const MAX_RUNTIME: Duration = Duration::from_secs(300);
const WATCHDOG: Duration = Duration::from_secs(8);
const FIRST_READING: Duration = Duration::from_secs(5);
pub(super) const SHUTDOWN_FAILED: &str =
    "OpenStudyKit reported a shutdown error. Please quit EmoWork.";
const FAILED: &str = "The activity demo stopped unexpectedly.";
type Reply = Sender<Activity>;
type Outcome = Result<(), &'static str>;

pub(super) struct Demo {
    requests: Sender<Reply>,
    worker: JoinHandle<Outcome>,
}

impl Demo {
    pub(super) fn start(seconds: u16) -> Result<Self, &'static str> {
        let (requests, polls) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("activity-preview".into())
            .spawn(move || run(seconds, polls))
            .map_err(|_| FAILED)?;
        Ok(Self { requests, worker })
    }

    pub(super) fn poll(&self) -> Option<Activity> {
        let (reply, answer) = mpsc::channel();
        self.requests.send(reply).ok()?;
        answer.recv().ok()
    }

    pub(super) fn stop(self) -> Outcome {
        drop(self.requests);
        self.worker.join().map_err(|_| FAILED)?
    }
}

fn run(seconds: u16, polls: Receiver<Reply>) -> Outcome {
    let mut sensor = Sensor::open_with_threshold(seconds).map_err(|error| match error {
        SensorError::UnsupportedPlatform => "The demo requires macOS or Windows x64.",
        SensorError::MissingDll(_) | SensorError::DllUnavailable { .. } => {
            "OpenStudyKit collector unavailable. Check the native library installation."
        }
        _ => "OpenStudyKit could not start the session collector.",
    })?;
    let result = serve(polls, MAX_RUNTIME, WATCHDOG, || {
        sensor.read().map(|reading| reading.map(|r| r.state))
    });
    sensor.shutdown().map_err(|_| SHUTDOWN_FAILED)?;
    result
}

// The panel polls while open. Losing the webview must also stop the sensor.
fn serve(
    polls: Receiver<Reply>,
    limit: Duration,
    watchdog: Duration,
    mut read: impl FnMut() -> Result<Option<ActivityState>, SensorError>,
) -> Outcome {
    let start = Instant::now();
    let mut status = Activity::Waiting;
    while let Some(remaining) = limit.checked_sub(start.elapsed()) {
        let Ok(reply) = polls.recv_timeout(watchdog.min(remaining)) else {
            break;
        };
        if start.elapsed() >= limit {
            break;
        }
        // Session events are transitions. An empty queue preserves the last
        // observation rather than manufacturing an active or idle reading.
        while let Some(state) =
            read().map_err(|_| "OpenStudyKit could not read session activity.")?
        {
            status = match state {
                ActivityState::Active => Activity::Active,
                ActivityState::Idle => Activity::Idle,
            };
        }
        if status == Activity::Waiting && start.elapsed() >= FIRST_READING {
            return Err("No activity reading received. Try restarting the demo.");
        }
        if reply.send(status).is_err() {
            break;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transitions_survive_empty_polls_and_read_errors_stop_the_worker() {
        let (requests, polls) = mpsc::channel();
        let worker = thread::spawn(move || {
            let mut events = [
                None,
                Some(ActivityState::Active),
                None,
                None,
                Some(ActivityState::Idle),
                None,
                Some(ActivityState::Active),
                None,
            ]
            .into_iter();
            serve(polls, MAX_RUNTIME, WATCHDOG, || {
                events
                    .next()
                    .ok_or(SensorError::ReadFailed("fixture".into()))
            })
        });
        let demo = Demo { requests, worker };
        for state in [
            Activity::Waiting,
            Activity::Active,
            Activity::Active,
            Activity::Idle,
            Activity::Active,
        ] {
            assert_eq!(demo.poll(), Some(state));
        }
        assert_eq!(demo.poll(), None);
        assert!(demo.stop().is_err());
    }

    #[test]
    fn timeout_or_lost_view_ends_worker_even_when_sender_is_alive() {
        for (limit, watchdog) in [
            (Duration::ZERO, WATCHDOG),
            (MAX_RUNTIME, Duration::from_millis(10)),
        ] {
            let (requests, polls) = mpsc::channel();
            let worker =
                thread::spawn(move || serve(polls, limit, watchdog, || panic!("unexpected read")));
            let (tx, rx) = mpsc::channel();
            thread::spawn(move || tx.send(worker.join().unwrap()).unwrap());
            assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Ok(()));
            assert!(requests.send(mpsc::channel().0).is_err());
        }
    }
}
