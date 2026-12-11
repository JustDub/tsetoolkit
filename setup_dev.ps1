<#
.SYNOPSIS
    One-time setup script for Formetco TSE Toolkit on a new Windows computer.
    Creates .venv, installs Python dependencies, runs unit tests, and optionally builds the portable .exe.
#>
param(
    [switch]$BuildExe
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "=== Formetco TSE Toolkit — Dev Environment Setup ===" -ForegroundColor Cyan

# 1. Verify Python 3
$pyCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $pyCmd) {
    throw "Python 3.11+ was not found on PATH. Install Python from https://www.python.org/downloads/ (check 'Add python.exe to PATH')."
}
& python --version

# 2. Create .venv if missing
if (-not (Test-Path ".\.venv\Scripts\python.exe")) {
    Write-Host "Creating virtual environment (.venv)..." -ForegroundColor Yellow
    & python -m venv .venv
}

# 3. Install dependencies
Write-Host "Installing Python dependencies from requirements.txt..." -ForegroundColor Yellow
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 4. Run core verification tests
Write-Host "Running toolkit unit tests..." -ForegroundColor Yellow
& .\.venv\Scripts\python.exe -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) {
    throw "Unit tests failed."
}

# 5. Optional portable EXE build
if ($BuildExe) {
    Write-Host "Building portable executable..." -ForegroundColor Yellow
    powershell -ExecutionPolicy Bypass -File .\build_portable.ps1
}

Write-Host ""
Write-Host "Setup complete! Open this folder in Antigravity to continue building modules." -ForegroundColor Green
Write-Host "Tip: Run 'git pull' before starting work when switching between computers." -ForegroundColor Gray
