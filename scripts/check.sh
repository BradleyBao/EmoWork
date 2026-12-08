#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../src-tauri"

echo 'Checking Rust formatting'
cargo fmt --all -- --check

echo 'Running Clippy'
cargo clippy --locked --all-targets --all-features -- -D warnings

echo 'Running Rust tests'
cargo test --locked --all-features
