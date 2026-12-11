# Formetco TSE Toolkit

A portable Windows desktop toolkit for Formetco Technical Support Engineers.
Modules are synced directly with GitHub so new tools and updates can be installed with one click without rebuilding the app.

## Use This Project on Another Computer (Antigravity Cloud Sync)

Everything — source code, all modules, registry packages, and Antigravity's project memory ([AGENTS.md](AGENTS.md)) — is synced in this GitHub repository.

### First-Time Setup on Your Second Computer
1. Clone the repository:
   ```powershell
   git clone https://github.com/JustDub/tsetoolkit.git "Formetco TSE Toolkit"
   cd "Formetco TSE Toolkit"
   ```
2. Run the one-time setup script (creates `.venv`, installs dependencies, verifies tests; add `-BuildExe` to also compile the portable `.exe`):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup_dev.ps1 -BuildExe
   ```
3. Make sure GitHub CLI is signed in (if pushing updates from the second PC):
   ```powershell
   gh auth login
   ```
4. Open the `Formetco TSE Toolkit` folder in **Antigravity** — Antigravity automatically loads `AGENTS.md` with all branding rules, 4K report specs, module history, and publish workflows.

### Switching Between Computers
- **Before starting work** on a computer, run:
  ```powershell
  git pull
  ```
- Every module update created in Antigravity is committed and pushed to `main` automatically, so both PCs stay in sync.

## Run from Source

```powershell
.\.venv\Scripts\python.exe app.py
```

## Build Portable Windows Executable

```powershell
powershell -ExecutionPolicy Bypass -File .\build_portable.ps1
```

Outputs `dist\Formetco-TSE-Toolkit-Portable\Formetco-TSE-Toolkit.exe`.

## Publishing a Module

```powershell
powershell -ExecutionPolicy Bypass -File .\publish_module.ps1 -ModuleId <module-id> -Push
```
