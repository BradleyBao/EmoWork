# EmoWork

EmoWork is a Tauri desktop companion. Choose Happy, Calm, Tired or Stressed to get a reply and a new pose from the duck. Rust keeps the latest mood in memory until the app exits. Check-ins use local replies by default. Desktop users can opt into OpenAI dialogue.

## Project layout

- `frontend/index.html`: entry page loaded into the Tauri window.
- `frontend/app.js`: browser-side behavior and interaction.
- `frontend/bridge.js` connects the mood controls to Tauri and supplies the browser preview.
- `frontend/check-in.css` styles the dialogue, mood choices and demo controls.
- `frontend/assets/`: images and other frontend assets.
- `src-tauri/src/`: Rust entry point and native application behavior.
- `src-tauri/capabilities/`: permissions granted to the frontend.
- `src-tauri/icons/`: desktop and mobile application icons.
- `src-tauri/Cargo.toml` and `Cargo.lock`: Rust dependencies and their locked versions.
- `src-tauri/tauri.conf.json`: Tauri window, bundle, and frontend path configuration.
- `run.sh` and `run.ps1`: local launch and prerequisite checks for Unix and Windows.
- `.github/workflows/`: GitHub Actions checks.
- `src-tauri/src/ai/openai.rs` handles optional OpenAI dialogue and fallback replies.

## Run locally

From the project root:

```sh
./run.sh
```

On Windows, run `.\run.ps1` in PowerShell. Both scripts check for Rust and the Tauri CLI, install them if missing, and start `cargo tauri dev` from `src-tauri/`. The shell script also checks the system WebKitGTK dependency on Linux and Xcode Command Line Tools on macOS. The first run may need network access and system package installation.

## Try a check-in

Choose Happy for a looping song animation with music notes. Tired and Stressed get an awake duck with a raised wing and a heart. Calm returns the duck to idle. Click the idle duck for a single wing flap. Open Demo controls to try the animations and reminders. Keys `1` through `6` select idle, walking, sleeping, water, a grass break and the mood prompt respectively. The demo keys never submit a mood or schedule reminders. Interact and Walk & Quack are available as buttons.

For a browser preview, run `python3 -m http.server 48763 --bind 127.0.0.1 --directory frontend` from the project root and open `http://127.0.0.1:48763`. The preview labels simulated replies. Use the desktop app to test the Rust connection.

## Preview an OpenStudyKit study

1. Put the signed `EmoWork.osk` on your Desktop. In the desktop app choose **OpenStudyKit → Preview study**. EmoWork checks the package signature and shows the schedule. Opening the preview does not start any sensors.
2. For the local demo, install the matching [native collector](docs/WINDOWS-COLLECTOR.md) in the development checkout on macOS or Windows x64. Choose the study's idle threshold or **5 sec (quick)** and click **Start demo**. Stop typing and moving the mouse to see the duck sleep. Move the mouse to wake it.
3. Choose **Stop demo** or **← Check-in** to stop. The demo ends after five minutes and also stops if the panel stops polling. It reads only the operating system's active/idle state, keeps it in memory and never sends activity to OpenAI. It never infers mood or changes your last check-in. It runs independently of the study schedule.

For full enrollment, expand **Full study in Participant**. **Show .osk file** locates the original package. **Open Participant** launches the separate app when it is found in Applications on macOS or `Program Files/OpenStudyKit` on Windows. Otherwise **Get Participant** opens the team’s release page. If you installed a portable copy elsewhere, open it manually. In Participant select **Choose .osk file**, supply the researcher's verification code when requested and review consent there. The package signature checks integrity with the included key. Confirm the researcher separately.

## Optional OpenAI dialogue

1. Set `OPENAI_API_KEY` in the environment before launching EmoWork or put it in `~/.config/emowork/.env`. Debug builds also read the ignored repository-root `.env`. Rust checks the environment first, then the debug file, then the user file. Restart after changing the key. Keep it out of `frontend/` and Git.
2. In the desktop app, select **Use OpenAI**, choose Playful, Calm or Energetic, then click a mood. Each enabled check-in makes one API request and may incur API charges. The duck labels the result **OpenAI reply** or **Local reply**.
3. Clear **Use OpenAI** for local replies. The setting starts off on each launch. The browser preview and demo keys always stay local.

Enabled check-ins send the chosen mood, the personality instructions and whole minutes since the previous check-in in this session, including local check-ins. The first interval is empty. No activity collector data, previous moods or chat history are sent. The app sets `store` to `false` on the Responses API request. A missing key, connection failure, timeout or unusable response produces a local reply with the usual animation.

The normal Rust suite uses synthetic data and a local HTTP server. To verify a configured key, run `cargo test --locked live_dialogue -- --ignored --nocapture` from `src-tauri/`. This opt-in test sends one synthetic Happy check-in to OpenAI and fails if it receives a fallback.

## Check the frontend

Run `npm --prefix frontend test` with Node.js 20 or newer for the bridge tests. They need no package installation. For browser integration tests, leave the preview server running and use a second terminal at the project root. Install Playwright under `tests/` to keep its files outside the packaged frontend.

```sh
npm install --prefix tests --no-save --package-lock=false playwright
npx --prefix tests playwright install chromium
node --test tests/browser.test.cjs
```

## Check Rust changes

Run `./scripts/check.sh` from the project root before pushing. It runs the same checks as Rust CI: formatting, Clippy with warnings treated as errors, and tests. Use Bash with the Tauri system build dependencies installed. If you use rustup, install the required components with `rustup component add rustfmt clippy`.
