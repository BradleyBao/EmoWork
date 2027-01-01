# OpenStudyKit session activity (#10)

The development adapter targets Windows x64 and macOS (Intel and Apple Silicon) using the C interface documented in the OpenStudyKit 0.2.0-alpha.2 distribution. Put the trusted build for the current platform under `src-tauri/libs/`, keeping the original name (`OpenStudyKitCollectors.dll` or `OpenStudyKitCollectors.dylib`). On macOS, match the library to the running process. Use the x64 build for Intel or Rosetta and the arm64 build for native Apple Silicon. Git ignores both files. The development path is resolved relative to the build-time checkout. Distribution in an installed app is separate work.

## Engine interface

Call `ffi::sensor::Sensor::open()` and keep the session on its creating thread. Poll `read()` for a new observation. A reading contains an active or idle state and the OS-reported time since input at the time of observation. `Ok(None)` means there is no new event. The collector sends an initial state and then transitions, so an empty queue does not mean zero inactivity. The default idle threshold is 60 seconds. Only session activity (kind 4) is started. This adapter never starts keyboard, mouse, window, lock or sleep tracking. No collection begins when the pet window opens.

The C exports use caller-owned UTF-8 JSON buffers, signed 32-bit lengths/status codes, and a signed 64-bit session handle. No native struct or heap pointer crosses the boundary. The adapter checks the supported bit, creates and starts a handle, reads queued events with a bounded resize, and stops and destroys the handle on explicit shutdown or drop. Call `shutdown()` explicitly when errors must be reported. The native library stays mapped for the process lifetime because [Native AOT library unloading is unsupported](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/libraries).

## Local diagnostic

From `src-tauri/`, use the following commands. Unit tests use fixtures. The probe starts only session activity, polls for an initial observation for up to five seconds after startup, then shuts the handle down. An unavailable source or a timeout gives a nonzero exit. The probe does not modify macOS security settings.

```sh
cargo test --locked --lib ffi::sensor::
cargo run --locked --example collector_probe
```

## Test the Windows loader with a synthetic DLL

The [Windows collector workflow](../.github/workflows/windows-collector.yml) runs the sensor unit tests and loads a synthetic DLL on Windows x64 for changes to the adapter, fixture, workflow or Cargo dependencies. The fixture returns an active event followed by an idle event large enough to require a buffer resize. The test checks that the queue then empties and that a new session can start after both implicit and explicit shutdown. The fixture reads no system input. The real DLL still needs the Windows acceptance check below.

To repeat the loader test, use a disposable clean Windows x64 checkout and run the following in PowerShell from `src-tauri/`. Keep the fixture out of the checkout you use to run EmoWork.

```powershell
if (Test-Path libs/OpenStudyKitCollectors.dll) { throw "Use a clean checkout for the fixture test." }
New-Item -ItemType Directory -Force libs | Out-Null
rustc --edition=2021 --crate-type cdylib tests/fixtures/session_collector.rs -o libs/OpenStudyKitCollectors.dll
if ($LASTEXITCODE -ne 0) { throw "Fixture compilation failed." }
cargo test --locked --test collector_fixture -- --include-ignored
```

## Windows acceptance check

1. Obtain Bradley's matching win-x64 build and required companion DLLs, if any. Place the collector at the path above. Compare its exports with the six documented names (`osk_supported_collectors`, `osk_create`, `osk_start`, `osk_read`, `osk_stop`, `osk_destroy`).
2. Run the probe on Windows x64. After moving the mouse, confirm the initial reading is active. To check idle, start the probe after a delay longer than 60 seconds without user input. In PowerShell, use `Start-Sleep -Seconds 65; cargo run --locked --example collector_probe`. Allow the session to remain unlocked. No key contents are needed.
3. Confirm both runs report successful stop and destroy, exit promptly, and can be repeated. Verify missing and incompatible DLLs result in a clear unavailable error. Record the Windows build, DLL version and outcome before closing #10.
