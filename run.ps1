$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Join-Path $PSScriptRoot "src-tauri")
Write-Host "=== EmoWork Launch Check (Windows) ===" -ForegroundColor Cyan

# Detect and auto install rust

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host "[1/3] Rust not detected, automatically installing rust..." -ForegroundColor Yellow
    $rustupExe = "$env:TEMP\rustup-init.exe"
    Invoke-WebRequest -Uri "https://win.rustup.rs/x86_64" -OutFile $rustupExe
    $rustup = Start-Process -FilePath $rustupExe -ArgumentList "-y" -Wait -PassThru
    if ($rustup.ExitCode -ne 0) { throw "Rust installation failed with exit code $($rustup.ExitCode)." }
    $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
} else {
    Write-Host "[1/3] Rust is Ready" -ForegroundColor Green
}


# Auto install tauri-cli

$null = cargo tauri --version 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[2/3] Installing Tauri CLI (first time might take 2 - 5 mins).." -ForegroundColor Yellow
    cargo install tauri-cli --version "^2.0.0" --locked
} else {
    Write-Host "[2/3] Tauri CLI is Ready" -ForegroundColor Green
}

Write-Host "[3/3] Launching EmoWork..." -ForegroundColor Cyan

$rootDir = $PSScriptRoot

try {
    Set-Location "$rootDir\src-tauri"
    cargo tauri dev
}
finally {
    Set-Location $rootDir
}

exit $LASTEXITCODE
