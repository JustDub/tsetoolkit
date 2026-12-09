# Package a module from module_sources/<ModuleId> into registry/ and optionally push to GitHub.
# Example:
#   .\publish_module.ps1 -ModuleId sign-ping-monitor -Push
#   .\publish_module.ps1 -All -Push

param(
    [string]$ModuleId = "",
    [switch]$All,
    [switch]$Push,
    [string]$CommitMessage = ""
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectRoot

$Python = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) { $Python = "python" }

if ($All) {
    & $Python (Join-Path $ProjectRoot "scripts\publish_module.py") --all
} elseif ($ModuleId) {
    & $Python (Join-Path $ProjectRoot "scripts\publish_module.py") $ModuleId
} else {
    throw "Specify -ModuleId <id> or -All."
}
if ($LASTEXITCODE -ne 0) { throw "Module packaging failed." }

if ($Push) {
    git add module_sources registry
    if ($LASTEXITCODE -ne 0) { throw "git add failed." }

    $msg = $CommitMessage
    if (-not $msg) {
        if ($All) { $msg = "Publish updated Formetco TSE modules to registry" }
        else { $msg = "Publish module $ModuleId to registry" }
    }

    git commit -m $msg
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Nothing new to commit." -ForegroundColor Yellow
    } else {
        git push origin main
        if ($LASTEXITCODE -ne 0) { throw "git push failed." }
        Write-Host "Pushed to https://github.com/JustDub/tsetoolkit (main)!" -ForegroundColor Green
    }
}
