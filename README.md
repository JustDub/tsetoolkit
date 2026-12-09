# Formetco TSE Toolkit

A portable Windows desktop toolkit for Formetco Technical Support Engineers.
Modules are synced directly with GitHub so new tools and updates can be installed with one click without rebuilding the app.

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
