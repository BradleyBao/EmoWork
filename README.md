# EmoWork

EmoWork is a Tauri desktop companion. Choose Happy, Calm, Tired or Stressed to get a reply and a new pose from the duck. Rust keeps the latest mood in memory until the app exits. Check-ins use local replies and require no account or API key.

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
- `.env`: local environment settings, ignored by Git; no app setting currently reads it.

## Run locally

From the project root:

```sh
./run.sh
```

On Windows, run `.\run.ps1` in PowerShell. Both scripts check for Rust and the Tauri CLI, install them if missing, and start `cargo tauri dev` from `src-tauri/`. The shell script also checks the system WebKitGTK dependency on Linux and Xcode Command Line Tools on macOS. The first run may need network access and system package installation.

## Try a check-in

Choose Happy for a looping animation with music notes. Tired and Stressed get an awake duck with a raised wing and a heart. Calm returns the duck to idle. Click the idle duck for a single wing flap or double-click to walk and quack once. Drag the duck to move the desktop window.

Open Demo controls to try the animations and reminders. Keys `1` through `6` select idle, walking, sleeping, water, a grass break and the mood prompt respectively. Press `7` for Appease or `8` for eye tracking. Interact and Walk & Quack are also available as buttons. Demos never submit a mood or schedule reminders.

For a browser preview, run `python3 -m http.server 48763 --bind 127.0.0.1 --directory frontend` from the project root and open `http://127.0.0.1:48763`. The preview labels simulated replies. Use the desktop app to test the Rust connection.

## Check frontend changes

To match Frontend CI, use Node.js 22 (22.12 or later). From `frontend/`, run `npm ci` once and then `npm run check` before pushing. This checks formatting with Prettier and validates `index.html` with HTML-Validate. Run `npm run format` to apply Prettier formatting.

From the project root, run `npm --prefix frontend test` for the bridge tests. They need no package installation. For browser integration tests, leave the preview server running and use a second terminal at the project root. Install Playwright under `tests/` to keep its files outside the packaged frontend.

```sh
npm install --prefix tests --no-save --package-lock=false playwright
npx --prefix tests playwright install chromium
node --test tests/browser.test.cjs
```

## Check Rust changes

Run `./scripts/check.sh` from the project root before pushing. It runs the same checks as Rust CI: formatting, Clippy with warnings treated as errors, and tests. Use Bash with the Tauri system build dependencies installed. If you use rustup, install the required components with `rustup component add rustfmt clippy`.
