/**
 * Formetco TSE Toolkit — Module JavaScript SDK (v1.0.0)
 * Automatically loaded into every module as `window.FormetcoToolkit` (alias: `window.toolkit`).
 */
(function () {
  "use strict";

  if (window.FormetcoToolkit && window.FormetcoToolkit.__initialized) {
    return;
  }

  const bootstrap = window.__TOOLKIT_BOOTSTRAP__ || {};
  const API_BASE = bootstrap.apiBase || window.location.origin;
  const TOKEN = bootstrap.token || "";
  const MODULE_ID = bootstrap.moduleId || "";

  // Sync theme attribute immediately for modules using toolkit-theme.css
  if (bootstrap.theme) {
    document.documentElement.setAttribute("data-theme", bootstrap.theme);
  }

  const themeListeners = new Set();

  window.addEventListener("message", (event) => {
    if (!event.data || typeof event.data !== "object") return;
    if (event.data.type === "toolkit:theme" && event.data.theme) {
      document.documentElement.setAttribute("data-theme", event.data.theme);
      themeListeners.forEach((cb) => {
        try {
          cb(event.data.theme);
        } catch (e) {
          console.error("[FormetcoToolkit] theme listener error:", e);
        }
      });
    }
  });

  async function invoke(method, params = {}) {
    const res = await fetch(`${API_BASE}/api/bridge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Toolkit-Token": TOKEN,
      },
      body: JSON.stringify({ method, params }),
    });

    let payload;
    try {
      payload = await res.json();
    } catch {
      throw new Error(`Toolkit bridge error (HTTP ${res.status})`);
    }

    if (!res.ok || !payload.ok) {
      const err = new Error(payload.error || `Bridge call '${method}' failed.`);
      err.code = payload.code || "BRIDGE_ERROR";
      err.status = res.status;
      throw err;
    }

    return payload.result;
  }

  function postToShell(type, payload = {}) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type, moduleId: MODULE_ID, ...payload }, "*");
      }
    } catch {
      // Ignore if running standalone
    }
  }

  const FormetcoToolkit = {
    __initialized: true,
    sdkVersion: bootstrap.sdkVersion || "1.0.0",
    appVersion: bootstrap.appVersion || "1.0.0",
    moduleId: MODULE_ID,
    manifest: bootstrap.manifest || null,

    /** Low-level bridge RPC */
    invoke,

    /** App metadata, theming, and shell UI helpers */
    app: {
      getInfo: () => invoke("app.getInfo"),
      getTheme: () => document.documentElement.getAttribute("data-theme") || "dark",
      onThemeChange: (cb) => {
        if (typeof cb === "function") themeListeners.add(cb);
        return () => themeListeners.delete(cb);
      },
      toast: (message, level = "info") => {
        postToShell("toolkit:toast", { message: String(message), level });
      },
      setTabBadge: (badgeText) => {
        postToShell("toolkit:badge", { badge: badgeText ? String(badgeText) : "" });
      },
    },

    /** Persistent portable storage scoped to this module (data/module_storage/<id>.json) */
    storage: {
      get: (key, defaultValue = null) => invoke("storage.get", { key, default: defaultValue }),
      set: (key, value) => invoke("storage.set", { key, value }),
      delete: (key) => invoke("storage.delete", { key }),
      getAll: () => invoke("storage.getAll"),
      clear: () => invoke("storage.clear"),
    },

    /** Windows Clipboard */
    clipboard: {
      copy: (text) => invoke("clipboard.copy", { text: String(text) }),
      read: async () => (await invoke("clipboard.read")).text,
    },

    /** Network & Device Diagnostics (requires "network" permission) */
    net: {
      ping: (host, options = {}) => invoke("net.ping", { host, ...options }),
      tcpCheck: (host, port, timeoutMs = 3000) =>
        invoke("net.tcpCheck", { host, port, timeoutMs }),
      portScan: (host, ports, timeoutMs = 1500) =>
        invoke("net.portScan", { host, ports, timeoutMs }),
      dnsLookup: (host) => invoke("net.dnsLookup", { host }),
      httpRequest: (options) => invoke("net.httpRequest", options),
      tcpSend: (options) => invoke("net.tcpSend", options),
      getInterfaces: () => invoke("net.getInterfaces"),
    },

    /** Native Windows File & Folder API (requires "files" permission) */
    files: {
      openFileDialog: (options = {}) => invoke("files.openFileDialog", options),
      saveFileDialog: (options = {}) => invoke("files.saveFileDialog", options),
      openFolderDialog: (options = {}) => invoke("files.openFolderDialog", options),
      readText: (path, encoding = "utf-8") => invoke("files.readText", { path, encoding }),
      readBase64: (path) => invoke("files.readBase64", { path }),
      writeText: (path, content, encoding = "utf-8") =>
        invoke("files.writeText", { path, content, encoding }),
      writeBase64: (path, base64) => invoke("files.writeBase64", { path, base64 }),
      listDir: (path) => invoke("files.listDir", { path }),
      exists: (path) => invoke("files.exists", { path }),
      stat: (path) => invoke("files.stat", { path }),
      getModuleFilePath: (relativePath = "") =>
        invoke("files.getModuleFilePath", { relativePath }),
    },

    /** PowerShell, CLI Scripts, and External Windows App Launchers (requires "shell" / "launch") */
    shell: {
      runPowerShell: (script, options = {}) =>
        invoke("shell.runPowerShell", { script, ...options }),
      runPowerShellFile: (file, options = {}) =>
        invoke("shell.runPowerShell", { file, ...options }),
      runCommand: (executable, args = [], options = {}) =>
        invoke("shell.runCommand", { executable, args, ...options }),
      launch: (target, args = [], options = {}) =>
        invoke("shell.launch", { target, args, ...options }),
      openInExplorer: (path) => invoke("shell.openInExplorer", { path }),
    },

    /** USB-to-Serial COM Port Bridge (requires "serial" permission) */
    serial: {
      listPorts: async () => (await invoke("serial.listPorts")).ports,
      open: (options) => invoke("serial.open", options),
      read: (sessionId, options = {}) => invoke("serial.read", { sessionId, ...options }),
      write: (sessionId, data, encoding = "utf-8") =>
        invoke("serial.write", { sessionId, data, encoding }),
      close: (sessionId) => invoke("serial.close", { sessionId }),
      status: (sessionId) => invoke("serial.status", { sessionId }),
    },
  };

  window.FormetcoToolkit = FormetcoToolkit;
  window.toolkit = FormetcoToolkit;
})();
