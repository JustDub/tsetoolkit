---
summary: Project architecture, branding, module authoring standards, US Letter PDF export rules, and GitHub publish workflow for Formetco TSE Toolkit.
---

# Formetco TSE Toolkit — Antigravity Project Rules & Memory

This repository (`https://github.com/JustDub/tsetoolkit`, `main` branch) is both:
1. The complete source code for the **Formetco TSE Toolkit** portable Windows desktop app (`pywebview` + `PyInstaller`), and
2. The live GitHub module registry (`registry/catalog.json` + `registry/packages/*.zip`) that every portable `.exe` syncs from.

---

## Non-Negotiable Branding & UI Rules
1. **Dark Mode Only**: Obsidian dark theme (`#0C0D10` background, `#13151A` panels, `#B1000F` Formetco crimson accent, `#FFFFFF` primary text). Never add light mode toggles or light themes.
2. **Official Formetco Logo**: Located at `assets/logo.png` and `shell/assets/logo.png`. Embedded into `Formetco-TSE-Toolkit.exe` as a 7-size native Windows BMP/DIB icon (`assets/app.ico`, generated via `assets/generate_icon.py` with `bitmap_format="bmp"`).
3. **No Developer Guide or SDK UI**: Never expose Developer Guide modals, SDK version badges, or SDK docs in the app UI.
4. **No Exposed GitHub Repo Path in UI**: Use generic wording like `"Synced with GitHub"` — never display `JustDub/tsetoolkit` or raw GitHub URLs in any UI screen or report.
5. **GitHub-Only Module Imports**: Manual `.zip`/folder import, drag-and-drop module import, and custom sync URLs are intentionally disabled in both UI and backend (`403 PERMISSION_DENIED`). Modules are strictly pulled from the linked GitHub repository with SHA-256 verification.

---

## Standard US Letter (`11" × 8.5"`) PDF Report Export Spec
Every module that exports a report must follow this exact Formetco US Letter PDF standard:
- Format & Page Size: **Standard US Letter Copy Paper PDF** (`11" × 8.5"` = `792 × 612 pt` Landscape, rendered at `3300 × 2550 px` / 300 DPI), dark obsidian background (`#0c0d10`) with `#13151a` panels and `#b1000f` crimson accent bars.
- **Standardized Export Button Placement & Design**: Place the `Export PDF Report` button (`.btn.btn-export-pdf` with inline PDF download SVG icon, crimson-tinted dark gradient, crimson `#d41424` border, white bold label) at the **bottom-left** of every module's main top `.control-deck` box inside a divider-separated `.deck-actions-row` (opposite the module's Start/Scan controls on the bottom-right).
- **Direct Desktop Auto-Save (No Save Dialog)**: Every export automatically saves straight to the user's Windows Desktop (`[Environment]::GetFolderPath('Desktop')`) with a unique timestamped filename (`formetco-<module>-<site>-YYYY-MM-DD_HH-MM-SS.pdf`, plus collision suffix if needed) — never prompts for a save path and never overwrites another file.
- **Top-Left**: Official Formetco shield logo (`logo.png` bundled inside the module).
- **Header Headline**: Bold white **Site / Venue Name** (NO red `"FORMETCO TECHNICAL SUPPORT ENGINEERING"` subtitle line).
- **Top-Right**: Optional **School / Venue Logo** image uploaded via a picker placed beside the Site / Venue Name input.
- **Dedicated Structured Report Layout**: Clean data/summary report (do NOT mirror raw live RTA/RF graphs verbatim).
  - For **RTA Analyzer**: NO `"VENUE ACOUSTIC GUIDANCE"` section, NO 31-band GEQ suggestions (`or cut ... on 31-band`) — parametric notch/cut EQ suggestions only.
  - For **RF Analyzer**: NEVER suggest US FCC-banned bands (`608-614`, `616-652`, `663-698`, `698-806`, `806-902 MHz`) and NEVER include banned or licensed-only channels on the exported PDF.
- **Bottom-Left Footer**: Automatically stamps the live installed module version (`window.toolkit?.manifest?.version`, e.g., `v1.3.0`).

---

## Module Authoring & Publishing Workflow
Every new or updated module must follow this exact loop:
1. Author/edit module files in `module_sources/<module-id>/` (bump `version` in `manifest.json`).
2. Package & update `registry/catalog.json`:
   ```powershell
   .\.venv\Scripts\python.exe scripts\publish_module.py <module-id>
   ```
3. Run the core test suite (all 8 tests must pass):
   ```powershell
   .\.venv\Scripts\python.exe -m unittest discover -s tests -v
   ```
4. Commit and push `module_sources/<module-id>`, `registry/catalog.json`, and `registry/packages/<module-id>-v<ver>.zip` to `origin main`.
5. Verify the live raw GitHub catalog at the pushed commit SHA.
6. **Only rebuild the `.exe`** (`powershell -ExecutionPolicy Bypass -File .\build_portable.ps1`) when core Python (`app.py`, `core/`), Shell (`shell/`), SDK (`sdk/`), or icon (`assets/`) files change. Module-only updates install automatically via **Sync Modules** without rebuilding the `.exe`.

---

## Technical Gotchas (Windows / PowerShell 5.1 / WebView2)
- **Windows PowerShell 5.1 (.NET Framework 4.8)**:
  - `Task.IsCompletedSuccessfully` does NOT exist — always check `$t.Status -eq 'RanToCompletion'`.
  - Pass explicit `System.Collections.Generic.List[System.Threading.Tasks.Task]` `.ToArray()` to `[System.Threading.Tasks.Task]::WaitAll(...)`.
  - Prefer `[System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()` over WMI/CIM (`Get-NetAdapter`) for fast, reliable adapter discovery.
- **Local Server (`core/local_server.py`)**: Always drain request bodies on `POST` endpoints (`self._read_body()` upfront) so HTTP/1.1 Keep-Alive streams never desync.
- **Portable App Storage**: Per-module portable data lives under `<dataDir>\module_storage\<module-id>\` (accessible via `toolkit.app.getInfo().dataDir`).

---

## Current Published Modules
| Module ID | Name | Version | Highlights |
| :--- | :--- | :--- | :--- |
| `serial-data-parser` | Serial Data Parser | `v1.2.0` | USB-to-Serial COM sports scoreboard parser (Daktronics, Fair-Play, OES ISC9000 Standard/Pro & ISC Edge Standard/Pro, All American Scoreboards MSC 9000 / MP-8000 / 9000 Handheld / MP-7000–MP-2000 / Shot Clock, Nevco, Electro-Mech, Varsity) |
| `rta-analyzer` | Venue RTA Analyzer | `v1.3.1` | Raw mic FFT/RTA graph, feedback ring catcher, parametric notch EQ suggestions, US Letter PDF auto-saved to Desktop |
| `rf-analyzer` | RF Spectrum Analyzer | `v1.1.1` | USB RF Explorer, TinySA, Shure TCP 2202 scan, US FCC legal unlicensed open ranges, US Letter PDF auto-saved to Desktop |
| `ip-scanner` | IP Network Scanner | `v1.2.1` | LAN/WAN adapter selector, full 59k+ offline IEEE MAC OUI vendor DB + active HTTP/Shure device fingerprinting, US Letter PDF auto-saved to Desktop |
| `audio-test-suite` | Audio Test Suite | `v1.2.0` | Looping Sweep/Chirp, Pink/White noise, Reference Sine, local Music Player copying tracks into portable tool storage, output device routing, Master Volume & Stop All panic |
| `novastar-diagnostics` | NovaStar Diagnostics | `v1.4.1` | H-Series (H2/H5/H9/H15/H20 UDP 6000), COEX (MX40 Pro REST 8001), Mars/VX/MCTRL (TCP 5200/15200): Mapping, Test Patterns, Click & Drag Board Layout & Port Wiring, Active/Inactive I/O, Brightness, Read/Send Hardware, Power/Thermal telemetry, US Letter PDF auto-saved to Desktop |
