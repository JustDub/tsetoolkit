# Formetco TSE Toolkit — Module Development & Distribution Guide

Formetco TSE Toolkit is a **portable Windows application** designed so new tools can be authored independently and loaded into any teammate's toolkit without rebuilding or redistributing the core app.

---

## 1. Portable Folder Layout

```text
Formetco-TSE-Toolkit-Portable/
├── Formetco-TSE-Toolkit.exe   # Core portable desktop app (zero installs on Windows 10/11)
├── modules/                   # Drop-in tool modules (each subfolder = 1 module)
│   └── <module-id>/
│       ├── manifest.json
│       ├── index.html
│       └── ... (CSS, JS, images, .ps1 scripts, standalone .exe utilities)
├── data/                      # Auto-created portable storage
│   ├── config.json            # Theme, favorites, disabled modules, configured sync sources
│   ├── module_storage/        # Per-module saved JSON settings (<module-id>.json)
│   └── webview2/              # Portable Edge WebView2 cache
└── logs/
    └── toolkit.log
```

---

## 2. How Modules Are Installed & Updated

To keep tool distribution controlled and verified across Formetco, modules can **only** be installed and updated through the linked official GitHub repository:

`https://github.com/JustDub/tsetoolkit`

- Click **Sync Modules** in the top bar of the portable app.
- Every available or updated module is downloaded directly from `JustDub/tsetoolkit` and verified against its **SHA-256** checksum before installation.
- Manual `.zip`/folder imports and custom sync sources are disabled in both the UI and backend API.
- Updating a module automatically replaces its files **while preserving its saved settings** in `data/module_storage/<id>.json`.

---

## 3. Creating a Module

Every module is a self-contained folder with at minimum `manifest.json` and `index.html`.

### `manifest.json` Reference

```json
{
  "id": "sign-ping-monitor",
  "name": "Sign Ping Monitor",
  "version": "1.0.0",
  "description": "Check LED controller reachability, ports, and HTTP status.",
  "category": "Network Diagnostics",
  "author": "Formetco TSE",
  "icon": "network",
  "entry": "index.html",
  "minToolkitVersion": "1.0.0",
  "tags": ["ping", "tcp", "controller"],
  "permissions": ["storage", "clipboard", "network", "files", "shell", "launch"]
}
```

| Field | Required | Description |
|---|---|---|
| `id` | Yes | Unique lowercase slug (`a-z`, `0-9`, `-`, `_`). |
| `name` | Yes | Display name on the Base Page and tab bar. |
| `version` | Yes | Semantic version (`1.0.0`, `1.2.3`) used by Sync for update detection. |
| `entry` | No | Entry HTML file (default: `"index.html"`). |
| `description` | No | Short summary shown on the tool card. |
| `category` | No | Groups tools in Base Page filter pills (default: `"General"`). |
| `author` | No | Author/team label. |
| `icon` | No | Built-in icon name (`wrench`, `network`, `zap`, `calculator`, `file`, `terminal`, `monitor`, `cpu`, `shield`, `globe`, `package`), an emoji (`⚡`), or a relative image path (`icon.png`, `icon.svg`). |
| `tags` | No | Search keywords for instant Base Page filtering. |
| `permissions` | No | Capabilities requested by the module: `storage` & `clipboard` are granted by default; declare `network`, `files`, `shell`, and/or `launch` as needed. |

### Minimal `index.html` Starter

`window.FormetcoToolkit` (and alias `window.toolkit`) is **automatically injected** by the host into every module's entry page. Include `/sdk/toolkit-theme.css` if you want automatic Formetco Dark/Light mode styling:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>My Formetco Tool</title>
  <link rel="stylesheet" href="/sdk/toolkit-theme.css" />
</head>
<body>
  <div class="ft-card">
    <h2>My Tool</h2>
    <button class="ft-btn ft-btn-primary" id="runBtn">Run Check</button>
    <pre class="ft-pre" id="output"></pre>
  </div>
  <script>
    document.getElementById("runBtn").addEventListener("click", async () => {
      const res = await toolkit.net.tcpCheck("192.168.1.100", 80, 2000);
      document.getElementById("output").textContent = JSON.stringify(res, null, 2);
      toolkit.app.toast(res.open ? "Port 80 reachable" : "Port 80 closed", res.open ? "success" : "warning");
    });
  </script>
</body>
</html>
```

---

## 4. Built-in Windows Bridge SDK (`window.FormetcoToolkit` / `window.toolkit`)

### App & Shell (`toolkit.app`)
- `await toolkit.app.getInfo()` — toolkit version, theme, portable paths, hostname, username, OS, current module manifest.
- `toolkit.app.getTheme()` — `"dark"` or `"light"`.
- `toolkit.app.onThemeChange(cb)` — subscribe to Dark/Light toggles.
- `toolkit.app.toast(message, level)` — display shell toast (`"info" | "success" | "warning" | "error"`).
- `toolkit.app.setTabBadge(text)` — show a status badge on the module's tab.

### Portable Storage (`toolkit.storage`)
- `await toolkit.storage.get(key, defaultValue)`
- `await toolkit.storage.set(key, value)`
- `await toolkit.storage.delete(key)`
- `await toolkit.storage.getAll()`
- `await toolkit.storage.clear()`

### Clipboard (`toolkit.clipboard`)
- `await toolkit.clipboard.copy(text)`
- `await toolkit.clipboard.read()`

### Network & Device Diagnostics (`toolkit.net`) — requires `"network"`
- `await toolkit.net.ping(host, { count: 4, timeoutMs: 2000 })`
- `await toolkit.net.tcpCheck(host, port, timeoutMs)`
- `await toolkit.net.portScan(host, [22, 23, 80, 443, 502], timeoutMs)`
- `await toolkit.net.dnsLookup(host)`
- `await toolkit.net.httpRequest({ url, method, headers, body, timeoutMs, verifyTls })` *(runs from backend — no browser CORS limits, supports `verifyTls: false` for local device self-signed certs!)*
- `await toolkit.net.tcpSend({ host, port, payload, encoding: "utf-8" | "hex", timeoutMs, readBytes })`
- `await toolkit.net.getInterfaces()`

### Files & Native Windows Dialogs (`toolkit.files`) — requires `"files"`
- `await toolkit.files.openFileDialog({ title, filters: ["Logs (*.log;*.txt)", "All (*.*)"], multiple: false })`
- `await toolkit.files.saveFileDialog({ defaultName: "report.csv", filters: ["CSV (*.csv)"] })`
- `await toolkit.files.openFolderDialog({})`
- `await toolkit.files.readText(path)` / `writeText(path, content)`
- `await toolkit.files.readBase64(path)` / `writeBase64(path, base64)`
- `await toolkit.files.listDir(path)` / `exists(path)` / `stat(path)`
- `await toolkit.files.getModuleFilePath("scripts/helper.ps1")`

### PowerShell, CLI Scripts & External Launchers (`toolkit.shell`)
- `await toolkit.shell.runPowerShell(script, { timeoutSec, cwd })` — requires `"shell"`
- `await toolkit.shell.runPowerShellFile("scripts/diag.ps1", { args: ["-Host", "10.0.0.5"], timeoutSec })` — requires `"shell"`
- `await toolkit.shell.runCommand("bin/mytool.exe", ["--status"], { timeoutSec })` — requires `"shell"`
- `await toolkit.shell.launch("putty.exe", ["-ssh", "admin@10.0.0.5"], { terminal: false })` — requires `"launch"`
- `await toolkit.shell.openInExplorer(path)` — requires `"launch"`

---

## 5. Official GitHub Publishing Pipeline (`JustDub/tsetoolkit`)

Every portable copy of **Formetco TSE Toolkit** is locked exclusively to:
- **Repository**: `https://github.com/JustDub/tsetoolkit`
- **Branch**: `main`
- **Registry Path**: `registry/catalog.json` + `registry/packages/*.zip`

When you create a new module (or bump an existing module's `version`):
1. Author the module in `module_sources/<module-id>/`
2. Publish and push it to GitHub:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\publish_module.ps1 -ModuleId <module-id> -Push
   ```
3. Teammates open their portable app and click **Sync Modules** — the new or updated module appears automatically with 1-click **Install / Update** and automatic SHA-256 verification.
