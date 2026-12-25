# Project structure

EmoWork is a Tauri v2 desktop companion. The frontend is plain HTML, CSS, and JavaScript; Rust handles system data, storage, and external services. Most files on this branch are placeholders. The tasks below describe the intended first implementation, not features that already work.

Frontend owners: `@24MY24`, `@saitoaya-07`. Rust owners: `@BradleyBao`, `@TommChenn`.

## Frontend: `frontend/`

`index.html` is the page Tauri loads. `app.js` is the entry point for the browser code. Keep rendering, input, and backend calls in their own modules so a character state change has one clear path through the app.

### `index.html` and `style.css`

- Add the pet canvas, dialogue bubble, and active mood check-in controls for happy, calm, tired, and stressed. Give controls labels that can be read by assistive technology.
- Load `sprite.js`, `animator.js`, `interaction.js`, `bridge.js`, and `app.js` in an order that matches their dependencies. Use one module system consistently.
- Style the pet and controls for a small desktop window. Keep pixel edges crisp, and check that dialogue and mood choices fit at the configured window size.
- Coordinate transparent window styling with `tauri.conf.json`; CSS alone cannot remove the native window frame.

### `sprite.js`

- Define the pixel data and personality palettes for the character, facial expressions, and held props for water, grass, and calendar reminders.
- Export data that the renderer can consume without knowing how a prop was triggered. Keep animation timing and DOM access elsewhere.
- Start with one character and a small set of expressions; add customization after the first character renders correctly.

### `animator.js`

- Own the canvas render loop and the character's current visual state: idle, walking, sleeping, interacting, happy and appease.
- Implement breathing, blinking, walking, jumping, sleeping, and teleport effects. Make interactions interrupt idle or movement immediately.
- Draw eye tracking, expressions, and sleep particles from the current state. Keep the frame rate and animation timing independent of the routine polling interval.
- Draw expressions and props from `sprite.js`. Resize the canvas for device pixel ratio without blurring the pixels.
- Provide a small API for state changes so `interaction.js` and `bridge.js` do not draw directly.

### `interaction.js`

- Handle clicks, pointer movement, and dragging inside the app window. Pass resulting actions to the animator and, when needed, the bridge.
- Add touch or rub detection only after the basic click and drag behavior works. Ask the animator to start autonomous patrols, hops, or teleports; keep their timing with character state logic so two modules do not compete to move it.
- Test window dragging and cursor tracking on each supported OS. A webview cannot observe the entire desktop without native support.

### `bridge.js` and `app.js`

- Keep Tauri command names, event names, and payload conversion in `bridge.js`. Report user actions and mood check-ins to Rust; receive pet state, reminder, and dialogue updates from Rust.
- Make the frontend usable in a normal browser with a small local stub or clear disabled state when Tauri is absent.
- In `app.js`, initialize the renderer, input handlers, and bridge once. Add the planned `1`-`6` demo shortcuts for idle, walking, sleeping, water, grass, and mood check-in; keep them separate from normal input.
- Agree on one payload shape with the Rust owners before wiring the first event. Do not invent parallel frontend-only and Rust-only state names.

## Rust and Tauri: `src-tauri/`

The current Tauri config opens a standard 800 x 600 window. A transparent, frameless, always-on-top pet window is planned work and should be tested after the basic frontend renders.

The sensor adapter requests session activity through the local native library. Verification with the real Windows DLL is pending. Mood check-ins support optional OpenAI dialogue in Rust and do not start the activity collector.

### Mood check-in contract for #7, #8 and #13

Register a listener for `pet-directive` in `frontend/bridge.js` before enabling the mood controls. Invoke `check_in_mood` with `mood` and an optional `personality`. Omit `personality` for a local reply. Passing `default` (Playful), `calm` or `energetic` requests OpenAI dialogue. Rust emits one `CheckInReply` to the calling window, then resolves the command without a payload. Render the message as plain text and pass the state to the animator.

| Reported mood | Reply state | What the duck does                               |
| ------------- | ----------- | ------------------------------------------------ |
| happy         | happy       | Loops a little song with floating notes          |
| calm          | idle        | Keeps quiet company                              |
| tired         | appease     | Stays awake and raises a wing with a heart (#25) |
| stressed      | appease     | Offers the same comfort with a breathing prompt  |

Sending `{"mood":"tired"}` produces `{"kind":"check_in","mood":"tired","state":"appease","message":"Want to rest your eyes for a minute?","source":"local"}`. The `interacting` animation plays once for an immediate action such as a click. Check-ins never request `interacting` or `sleeping`.

`src/check_ins.rs` handles check-ins in order on one background task. It rejects submissions when the queue is full and stops on exit. Invalid input produces no event and leaves the previous report unchanged. The worker keeps the latest self-report and check-in time in memory. Check-ins never start a collector. Only `message` and `source` (`local`, `openai`, `missingkey` or `fallback`) vary with the provider. Rust always chooses the reaction. In a browser the bridge simulates replies locally. A failed desktop connection disables check-ins and leaves the animation demos available.

#### Passive activity and mood estimates

`PassiveDirective` is a separate snapshot for the activity view. It never goes through `check_in_mood` or `pet-directive`, changes the last self-report or triggers dialogue. For example, `{"kind":"passive","activity":"idle","estimatedMood":null,"state":"sleeping"}` lets the duck nap while the person is away. Active use normally shows `idle`. The `waiting` and `stopped` states clear any estimate and return the duck to idle.

Only a separate estimator can supply `estimatedMood`. Label it as an estimate when present. A passive estimate of `tired` can show a nap. Activity alone leaves the estimate null. The local OpenStudyKit demo returns snapshots from `activity_status` without estimating emotion.

### App setup and configuration

- `src/main.rs`: keep the desktop executable entry point and call `app_lib::run()`.
- `src/lib.rs`: register commands and shared state, start and stop background work with the app lifecycle, and emit updates to the frontend. Keep classification and persistence logic in the engine modules.
- `tauri.conf.json`: keep `frontendDist` pointed at `../frontend`. When the pet UI is ready, set transparent/frameless window options and verify dragging, focus, and close behavior on each OS. Expose the global Tauri API only if the chosen frontend module approach needs it.
- `capabilities/default.json`: grant only the Tauri permissions used by the UI. Add window dragging or positioning permissions together with the code that calls them.
- `Cargo.toml` and `Cargo.lock`: add dependencies when their code is introduced; keep the lockfile committed. `icons/` holds packaged app icons.

### `src/models.rs` and `src/ffi/sensor.rs`

- In `models.rs`, define the Rust types exchanged between commands, events, and the engine. Add C-compatible sensor structs only after the external library's ABI is documented.
- In `ffi/sensor.rs`, load and call the external sensor library behind a small safe Rust interface. Keep all unsafe code, symbol lookup, and platform-specific paths in this module.
- Copy the Windows collector build to `src-tauri/libs/OpenStudyKitCollectors.dll` and keep its original filename. Git ignores this local copy. See the [collector handoff](WINDOWS-COLLECTOR.md) for the current adapter, diagnostic, and Windows checks. Release packaging is still pending.
- Before connecting the DLL, record its exported function names, struct layouts, ownership of returned memory, shutdown behavior, and supported Windows architectures.
- Provide a deliberate development data source for Linux/macOS and for a missing DLL on Windows. Label simulated readings clearly; do not silently treat them as real sensing.

### `src/engine/affective.rs`

- Convert sensor readings into active, idle, and continuous-use states with explicit thresholds that can be tested.
- If passive mood estimates are added, keep the rules and their inputs visible in this module. Do not present keyboard or window activity as a direct measurement of emotion.
- Return a typed result to the rest of Rust; leave UI wording and character animation to the frontend.

### OpenStudyKit study preview

- `frontend/study.js` and `frontend/study.css` display the signed study and drive the duck from session activity. `frontend/bridge.js` owns the commands. The web preview has no study controls.
- `src/study/package.rs` reads the fixed Desktop file in memory using the signed package format from OpenStudyKit Participant 0.2.0-beta.2. The preview supports bounded, comment-free ZIP32 studies with P-256 signatures and local CSV or SQLite storage. It never extracts consent documents. The webview receives selected display fields only.
- `preview_study` stops any existing demo and reads a study summary. `start_activity_demo` checks the same file again and requires session activity. Its only option is `quick`, which selects a five-second threshold for this run. `activity_status` returns a passive snapshot with activity set to `waiting`, `active`, `idle` or `stopped`. The frontend validates snapshots and ignores late results after leaving the study view. Returning restores the displayed check-in without making a second request. `stop_activity_demo` closes the native session. The worker in `src/study/demo.rs` stops after eight seconds without a poll or five minutes total.
- `participant_action` supports only reveal, launch and download. The package cannot supply an executable, URL or file path. Participant handles verification, consent, questionnaires, scheduling and data storage.

### `src/engine/routine.rs`

- Accumulate active and rest time and record user-reported mood check-ins. Persist daily data under Tauri's app data directory, with a defined format and date rollover.
- Schedule water, grass break, calendar, and check-in reminders from routine state. Define cooldowns so a timer does not repeat the same reminder every poll.
- Produce a small directive for the UI, such as character state, prop, and message trigger. Keep the renderer's frame timing out of Rust.

### `src/ai/openai.rs`

- The Rust client sends a mood check-in trigger, the reported mood, minutes since the previous check-in and a personality prompt to the Responses API using `gpt-4.1-mini`. The interval is session context. It does not measure time worked.
- Read the key at launch as described in [the setup instructions](../README.md#optional-openai-dialogue). Keep requests, credentials and provider error bodies inside Rust.
- Allow three seconds to connect and eight seconds total. Fall back to the existing local mood response on failure, refusal, empty text or a reply over 140 characters.

## First integration path

1. Render one character in `frontend/` and make click and idle states work without Rust events.
2. Define one command payload and one Rust-to-frontend directive in `models.rs` and `bridge.js`. Use them for a mood check-in or reminder end to end.
3. Add simulated sensor readings, activity classification, and routine persistence. Verify the UI can display the resulting directive.
4. Connect the Windows DLL after its ABI is confirmed. Keep the simulated path available for development on other platforms.

The root launchers `run.sh` and `run.ps1` check local prerequisites and launch `cargo tauri dev` from `src-tauri/`. See `README.md` for setup.

This document assigns implementation work. Feature requirements belong in `docs/PRODUCT.md` when that file is added to this branch. Update this document when the actual IPC contract or native library contract is agreed.
