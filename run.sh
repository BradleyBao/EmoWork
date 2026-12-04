#!/usr/bin/env bash

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/src-tauri"

echo "=== EmoWork Launch Check ($(uname -s)) ==="

# Check dependencies

OS="$(uname -s)"
if [ "$OS" = "Darwin" ]; then
    if ! xcode-select -p &>/dev/null; then
        echo "[0/3] macOS Xcode Command Line Tools installed window will display. Please click install and rerun this script: ./run.sh"
        xcode-select --install
        exit 1
    fi

elif [ "$OS" = "Linux" ]; then
    if ! command -v pkg-config &>/dev/null || ! pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
        if ! command -v apt-get &>/dev/null; then
            echo "WebKitGTK 4.1 development files are required. Install them with your system package manager, then rerun this script." >&2
            exit 1
        fi
        echo "[0/3] Installing Linux WebKitGTK and dependencies (sudo required)..."
        sudo apt-get update
        sudo apt-get install -y pkg-config libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
    fi

fi


# 2. Detect and auto install Rust

if ! command -v cargo &>/dev/null; then

    echo "[1/3] Rust not found, automatically installing..."
    curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
    # shellcheck disable=SC1091
    source "$HOME/.cargo/env"
else
    echo "[1/3] Rust is Ready"

fi

# Detect and auto install tauri-cli

if ! cargo tauri --version &>/dev/null; then
    echo "[2/3] Installing tauri-cli (Only first time, might take 2 - 5 mins)..."
    cargo install tauri-cli --version "^2.0.0" --locked
else
    echo "[2/3] Tauri CLI is Ready"
fi

# Launching
echo "[3/3] Launching EmoWork..."
exec cargo tauri dev
