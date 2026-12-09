# Formetco TSE Toolkit (Portable Windows Core)

A self-contained, portable Windows desktop hub for Formetco Technical Support Engineers.
Tools live as independent drop-in **modules** (`HTML/CSS/JS` + optional scripts/EXEs) backed by a built-in native Windows bridge SDK — so new tools can be shared and added without rebuilding or redistributing the core app.

## Quick Start (Development)

```powershell
# Run the desktop app directly from source
.\.venv\Scripts\python.exe app.py

# Run with DevTools enabled (for inspecting/debugging modules)
$env:TOOLKIT_DEBUG = "1"; .\.venv\Scripts\python.exe app.py

# Run automated core tests
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

## Build Portable Windows Executable

```powershell
powershell -ExecutionPolicy Bypass -File .\build_portable.ps1
```

This creates a ready-to-share portable folder at:
`dist\Formetco-TSE-Toolkit-Portable\` containing:
- `Formetco-TSE-Toolkit.exe` (single-file portable Windows app, zero installs needed on Windows 10/11)
- `modules\` (empty drop-in modules folder)
- `MODULE_DEVELOPMENT_GUIDE.md`

## GitHub Module Registry (`JustDub/tsetoolkit`)

The portable app comes **pre-configured** to sync modules directly from:
`https://github.com/JustDub/tsetoolkit` (`branch: main`, `subpath: registry`).

- On startup, the toolkit silently checks `registry/catalog.json` on GitHub and displays a badge on the **Sync** button whenever new or updated tools are published.
- Teammates click **Sync → Install / Update** — no GitHub account, no Python, and no app rebuild required.

### Publishing a New or Updated Module

1. Place module source files in `module_sources/<module-id>/` (containing `manifest.json`, `index.html`, etc.).
2. Package into `registry/` and push straight to GitHub:

```powershell
powershell -ExecutionPolicy Bypass -File .\publish_module.ps1 -ModuleId <module-id> -Push
```

This validates `manifest.json`, builds `registry/packages/<module-id>-v<version>.zip`, records its SHA-256 hash in `registry/catalog.json`, commits, and pushes to `https://github.com/JustDub/tsetoolkit`.

## Adding Modules Later

See [docs/MODULE_DEVELOPMENT_GUIDE.md](docs/MODULE_DEVELOPMENT_GUIDE.md) (also available inside the app via the **Book / SDK Guide** button in the top bar).
