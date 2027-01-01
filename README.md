# EmoWork

EmoWork is a Tauri desktop app. This branch establishes the project layout; the frontend files are currently empty placeholders, so the app does not yet have a visible interface.

## Project layout

- `frontend/index.html`: entry page loaded into the Tauri window.
- `frontend/app.js`: browser-side behavior and interaction.
- `frontend/style.css`: browser-side styles.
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

## Check Rust changes

Run `./scripts/check.sh` from the project root before pushing. It runs the same checks as Rust CI: formatting, Clippy with warnings treated as errors, and tests. Use Bash with the Tauri system build dependencies installed. If you use rustup, install the required components with `rustup component add rustfmt clippy`.

## Check frontend changes

From `frontend/`, run `npm ci` once and then `npm run check` before pushing. This checks formatting with Prettier and validates `index.html` with HTML-Validate, matching Frontend CI. Run `npm run format` to apply Prettier formatting.
