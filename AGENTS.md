# Working on EmoWork

## Branches and pull requests

- Work on a feature or fix branch and open a pull request against `main`. Link the related GitHub issue when there is one.
- `main` is protected. Merge through a pull request only after the required CI checks pass and at least two reviewers have approved.
- In the PR description, summarize what changed and how you verified it. Report any checks you could not run.

## Project layout

- `frontend/` contains the plain HTML, CSS, and JavaScript interface. Keep Tauri commands and events in `frontend/bridge.js`.
- `src-tauri/` contains Rust, the Tauri configuration, and native integrations. Coordinate changes to command and event payloads with both frontend and backend contributors.
- See `docs/STRUCTURE.md` for file responsibilities and `README.md` for local setup.

## Checks and local files

- Run `./scripts/check.sh` before pushing Rust changes. It runs the same formatting, Clippy, and test commands as Rust CI.
- Markdown CI checks formatting and links in root Markdown files and under `docs/`.
- Keep API keys and local settings out of Git. The Windows collector belongs at `src-tauri/libs/OpenStudyKitCollectors.dll`, which Git ignores.
