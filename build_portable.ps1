# Build a self-contained portable Windows release of Formetco TSE Toolkit.
# Output: dist\Formetco-TSE-Toolkit-Portable\Formetco-TSE-Toolkit.exe (+ empty modules\ folder)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectRoot

$Python = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) {
    throw "Virtual environment not found at $Python. Run: python -m venv .venv; .venv\Scripts\python.exe -m pip install -r requirements.txt"
}

Write-Host "[1/4] Generating application icon..." -ForegroundColor Cyan
& $Python (Join-Path $ProjectRoot "assets\generate_icon.py")
if ($LASTEXITCODE -ne 0) { throw "Icon generation failed." }

Write-Host "[2/4] Cleaning previous build output..." -ForegroundColor Cyan
$BuildDir = Join-Path $ProjectRoot "build"
$DistDir = Join-Path $ProjectRoot "dist"
$PortableDir = Join-Path $DistDir "Formetco-TSE-Toolkit-Portable"
if (Test-Path $BuildDir) { Remove-Item $BuildDir -Recurse -Force }
if (Test-Path $PortableDir) { Remove-Item $PortableDir -Recurse -Force }

Write-Host "[3/4] Compiling portable single-file Windows EXE with PyInstaller..." -ForegroundColor Cyan
& $Python -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --windowed `
    --name "Formetco-TSE-Toolkit" `
    --icon "assets\app.ico" `
    --add-data "shell;shell" `
    --add-data "sdk;sdk" `
    --add-data "assets\app.ico;assets" `
    --add-data "assets\app.png;assets" `
    --collect-submodules "webview" `
    --collect-data "webview" `
    --collect-submodules "serial" `
    --collect-all "pythonnet" `
    --collect-all "clr_loader" `
    "app.py"
if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed." }

Write-Host "[4/4] Assembling portable distribution folder..." -ForegroundColor Cyan
New-Item -ItemType Directory -Path (Join-Path $PortableDir "modules") -Force | Out-Null
Copy-Item (Join-Path $DistDir "Formetco-TSE-Toolkit.exe") (Join-Path $PortableDir "Formetco-TSE-Toolkit.exe") -Force
Copy-Item (Join-Path $ProjectRoot "modules\README.txt") (Join-Path $PortableDir "modules\README.txt") -Force

$ExeInfo = Get-Item (Join-Path $PortableDir "Formetco-TSE-Toolkit.exe")
$SizeMB = [math]::Round($ExeInfo.Length / 1MB, 2)

# Notify Windows Explorer to refresh cached executable icons immediately
try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ShellIconRefresh {
    [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue
    [ShellIconRefresh]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
} catch {}

Write-Host ""
Write-Host "Build complete!" -ForegroundColor Green
Write-Host "Portable folder : $PortableDir"
Write-Host "Executable size : $SizeMB MB"
Write-Host "Just zip or copy the folder to any Windows 10/11 PC and run Formetco-TSE-Toolkit.exe."
