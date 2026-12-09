/**
 * Formetco TSE Toolkit — Base Page & Shell Controller
 */
(function () {
  "use strict";

  const BOOTSTRAP = window.__TOOLKIT_BOOTSTRAP__ || {};
  const API_BASE = BOOTSTRAP.apiBase || window.location.origin;
  const TOKEN = BOOTSTRAP.token || "";
  const Icons = window.ToolkitIcons;

  const state = {
    info: null,
    config: {
      theme: "dark",
      viewMode: "grid",
      favorites: [],
      disabledModules: [],
      recentModules: [],
      syncSources: [],
    },
    modules: [],
    moduleErrors: [],
    selectedCategory: "All",
    searchQuery: "",
    activeTabId: "__home__",
    openTabs: [], // [{ id, name, icon, iconType, iconPath, badge, iframeEl }]
    syncTab: "available",
    syncCheckResult: null,
    syncChecking: false,
    editingSourceId: null,
  };

  // --- API Helpers ---

  async function shellApi(action, payload = {}) {
    const res = await fetch(`${API_BASE}/api/shell/${action}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Toolkit-Token": TOKEN,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Action '${action}' failed.`);
    }
    return data.result;
  }

  async function uploadModuleBytes(arrayBuffer) {
    const res = await fetch(`${API_BASE}/api/shell/modules/import-bytes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Toolkit-Token": TOKEN,
      },
      body: arrayBuffer,
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Module upload failed.");
    }
    return data.result;
  }

  // --- Utilities ---

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function toast(message, level = "info", durationMs = 3800) {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${level}`;
    const iconName =
      level === "success" ? "check" : level === "error" || level === "warning" ? "alert" : "package";
    el.innerHTML = `${Icons.svg(iconName, 16)}<span>${esc(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, durationMs);
  }

  function hydrateStaticIcons() {
    document.querySelectorAll("[data-icon]").forEach((el) => {
      const name = el.getAttribute("data-icon");
      const size = Number(el.getAttribute("data-icon-size") || 16);
      el.innerHTML = Icons.svg(name, size);
    });
  }

  // --- Theme Management ---

  function applyTheme(theme) {
    const clean = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", clean);
    const slot = document.getElementById("themeIconSlot");
    if (slot) {
      slot.innerHTML = Icons.svg(clean === "dark" ? "sun" : "moon", 16);
    }
    state.openTabs.forEach((tab) => {
      try {
        tab.iframeEl.contentWindow?.postMessage({ type: "toolkit:theme", theme: clean }, "*");
      } catch {
        // Ignore cross-frame timing errors
      }
    });
  }

  async function toggleTheme() {
    const next = state.config.theme === "dark" ? "light" : "dark";
    state.config.theme = next;
    applyTheme(next);
    try {
      await shellApi("config/update", { theme: next });
    } catch (e) {
      toast(e.message, "error");
    }
  }

  // --- State Sync & Rendering ---

  async function loadInitialState() {
    try {
      const data = await shellApi("state");
      state.info = data.info;
      state.config = data.config;
      state.modules = data.modules || [];
      state.moduleErrors = data.moduleErrors || [];
      applyTheme(state.config.theme);
      renderAll();
      // Silently check GitHub / sync sources in the background for new or updated modules
      checkSyncBadgeSilently();
    } catch (e) {
      toast(`Failed to load toolkit state: ${e.message}`, "error", 6000);
    }
  }

  function updateSyncBadge() {
    const badge = document.getElementById("syncBadge");
    if (!badge) return;
    const count = (state.syncCheckResult?.items || []).filter(
      (it) => it.status === "new" || it.status === "update"
    ).length;
    if (count > 0) {
      badge.textContent = String(count);
      badge.style.display = "inline-flex";
    } else {
      badge.style.display = "none";
    }
  }

  async function checkSyncBadgeSilently() {
    const enabled = (state.config.syncSources || []).filter((s) => s.enabled);
    if (!enabled.length) return;
    try {
      state.syncCheckResult = await shellApi("sync/check", {});
      updateSyncBadge();
    } catch {
      // Offline or unreachable — fail silently in the background
    }
  }

  async function refreshModules(showToast = false) {
    try {
      const res = await shellApi("modules/refresh");
      state.modules = res.modules || [];
      state.moduleErrors = res.moduleErrors || [];

      // Close tabs whose modules were removed or disabled
      const activeIds = new Set(state.modules.filter((m) => m.enabled).map((m) => m.id));
      state.openTabs = state.openTabs.filter((tab) => {
        if (!activeIds.has(tab.id)) {
          tab.iframeEl.remove();
          if (state.activeTabId === tab.id) state.activeTabId = "__home__";
          return false;
        }
        return true;
      });

      renderAll();
      if (document.getElementById("modalManage").classList.contains("open")) {
        renderManageModal();
      }
      if (showToast) {
        toast(`Scanned modules/ — ${state.modules.length} module(s) found.`, "info");
      }
    } catch (e) {
      toast(e.message, "error");
    }
  }

  function renderAll() {
    renderHeroMeta();
    renderStatusBar();
    renderErrorBanner();
    renderTabs();
    renderLauncher();
    syncWorkspaceVisibility();
  }

  function renderHeroMeta() {
    const el = document.getElementById("heroMeta");
    if (!state.info) return;
    const enabledCount = state.modules.filter((m) => m.enabled).length;
    const syncCount = (state.config.syncSources || []).filter((s) => s.enabled).length;
    el.innerHTML = `
      <span class="meta-pill">v${esc(state.info.appVersion)}</span>
      <span class="meta-pill">SDK v${esc(state.info.sdkVersion)}</span>
      <span class="meta-pill">${enabledCount} Active Tool${enabledCount === 1 ? "" : "s"}</span>
      <span class="meta-pill">${syncCount} Sync Source${syncCount === 1 ? "" : "s"}</span>
      ${
        state.info.isPortableWritable
          ? '<span class="meta-pill">Portable Mode</span>'
          : '<span class="meta-pill" style="color:var(--warning)">Read-Only Fallback</span>'
      }
    `;
  }

  function renderStatusBar() {
    const total = state.modules.length;
    const enabled = state.modules.filter((m) => m.enabled).length;
    document.getElementById("statusModuleCount").textContent =
      total === enabled
        ? `${total} module${total === 1 ? "" : "s"}`
        : `${enabled}/${total} modules enabled`;
    if (state.info) {
      document.getElementById("statusVersion").textContent = `v${state.info.appVersion}`;
      document.getElementById("statusPath").textContent = state.info.modulesDir;
      document.getElementById("statusPath").title = state.info.modulesDir;
    }
  }

  function renderErrorBanner() {
    const el = document.getElementById("moduleErrorBanner");
    if (!state.moduleErrors.length) {
      el.style.display = "none";
      return;
    }
    el.style.display = "flex";
    const items = state.moduleErrors
      .map((err) => `<li><strong>${esc(err.folder)}</strong>: ${esc(err.error)}</li>`)
      .join("");
    el.innerHTML = `
      <div>
        <strong>${state.moduleErrors.length} folder(s) in <code>modules/</code> could not be loaded:</strong>
        <ul>${items}</ul>
      </div>
      <button class="btn btn-sm" id="btnOpenModulesErr">Open Folder</button>
    `;
    document.getElementById("btnOpenModulesErr").addEventListener("click", () => openModuleFolder(""));
  }

  // --- Tabs & Module Workspace ---

  function renderTabs() {
    const strip = document.getElementById("tabStrip");
    const homeActive = state.activeTabId === "__home__";
    let html = `
      <button class="tab-btn ${homeActive ? "active" : ""}" data-tab-select="__home__">
        ${Icons.svg("home", 15)}
        <span>Base Page</span>
      </button>
    `;

    state.openTabs.forEach((tab) => {
      const isActive = state.activeTabId === tab.id;
      const badgeHtml = tab.badge ? `<span class="tab-badge">${esc(tab.badge)}</span>` : "";
      html += `
        <button class="tab-btn ${isActive ? "active" : ""}" data-tab-select="${esc(tab.id)}">
          ${Icons.renderModuleIcon(tab, 15)}
          <span>${esc(tab.name)}</span>
          ${badgeHtml}
          <span class="tab-action" data-tab-reload="${esc(tab.id)}" title="Reload module">${Icons.svg("refresh", 12)}</span>
          <span class="tab-action" data-tab-close="${esc(tab.id)}" title="Close tab">${Icons.svg("x", 13)}</span>
        </button>
      `;
    });

    strip.innerHTML = html;

    strip.querySelectorAll("[data-tab-select]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        if (e.target.closest("[data-tab-reload]") || e.target.closest("[data-tab-close]")) return;
        selectTab(btn.getAttribute("data-tab-select"));
      });
    });

    strip.querySelectorAll("[data-tab-reload]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        reloadTab(btn.getAttribute("data-tab-reload"));
      });
    });

    strip.querySelectorAll("[data-tab-close]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeTab(btn.getAttribute("data-tab-close"));
      });
    });
  }

  function syncWorkspaceVisibility() {
    const homeView = document.getElementById("homeView");
    const framesContainer = document.getElementById("moduleFrames");
    const isHome = state.activeTabId === "__home__";

    homeView.classList.toggle("hidden", !isHome);
    framesContainer.classList.toggle("visible", !isHome);

    state.openTabs.forEach((tab) => {
      tab.iframeEl.classList.toggle("active", tab.id === state.activeTabId);
    });
  }

  function selectTab(tabId) {
    state.activeTabId = tabId;
    renderTabs();
    syncWorkspaceVisibility();
  }

  async function openModule(moduleId) {
    const mod = state.modules.find((m) => m.id === moduleId);
    if (!mod) {
      toast(`Module '${moduleId}' not found.`, "error");
      return;
    }
    if (!mod.enabled) {
      toast(`Module '${mod.name}' is disabled. Enable it in Module Manager.`, "warning");
      return;
    }

    const existing = state.openTabs.find((t) => t.id === moduleId);
    if (existing) {
      selectTab(moduleId);
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.className = "module-frame";
    iframe.src = `/modules/${encodeURIComponent(mod.id)}/${mod.entry}?v=${Date.now()}`;
    iframe.setAttribute("title", mod.name);
    document.getElementById("moduleFrames").appendChild(iframe);

    state.openTabs.push({
      id: mod.id,
      name: mod.name,
      icon: mod.icon,
      iconType: mod.iconType,
      iconPath: mod.iconPath,
      badge: "",
      iframeEl: iframe,
    });

    selectTab(mod.id);
    shellApi("modules/record-open", { id: mod.id }).catch(() => {});
  }

  function reloadTab(moduleId) {
    const tab = state.openTabs.find((t) => t.id === moduleId);
    const mod = state.modules.find((m) => m.id === moduleId);
    if (!tab || !mod) return;
    tab.iframeEl.src = `/modules/${encodeURIComponent(mod.id)}/${mod.entry}?v=${Date.now()}`;
    toast(`Reloaded ${mod.name}`, "info", 1800);
  }

  function closeTab(moduleId) {
    const idx = state.openTabs.findIndex((t) => t.id === moduleId);
    if (idx === -1) return;
    const [removed] = state.openTabs.splice(idx, 1);
    removed.iframeEl.remove();
    if (state.activeTabId === moduleId) {
      state.activeTabId = state.openTabs.length ? state.openTabs[Math.max(0, idx - 1)].id : "__home__";
    }
    renderTabs();
    syncWorkspaceVisibility();
  }

  // --- Base Page Launcher ---

  function renderLauncher() {
    const toolbar = document.getElementById("launcherToolbar");
    const content = document.getElementById("launcherContent");
    const activeModules = state.modules.filter((m) => m.enabled);

    if (activeModules.length === 0) {
      toolbar.style.display = "none";
      const disabledCount = state.modules.length - activeModules.length;
      content.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${Icons.svg("package", 30)}</div>
          <h2>${disabledCount > 0 ? "All Installed Modules Are Disabled" : "Core Toolkit Ready — No Modules Installed Yet"}</h2>
          <p>
            ${
              disabledCount > 0
                ? `You have ${disabledCount} disabled module(s). Open Module Manager to re-enable them.`
                : "This portable shell is ready to load Formetco TSE tools as drop-in modules. Add any module via zip import, folder drop-in, or team sync — no rebuild required."
            }
          </p>
          <div class="empty-cards">
            <div class="empty-card">
              <h3>${Icons.svg("upload", 17)} Import Package</h3>
              <p>Select a <code>.zip</code> or <code>.ftmod</code> module archive — or drag and drop it anywhere onto this window.</p>
              <button class="btn btn-primary btn-sm" id="emptyImportBtn">Import .zip Module</button>
            </div>
            <div class="empty-card">
              <h3>${Icons.svg("folder-open", 17)} Drop-In Folder</h3>
              <p>Copy any module folder containing <code>manifest.json</code> into <code>modules/</code> and hit Refresh.</p>
              <button class="btn btn-sm" id="emptyFolderBtn">Open modules/ Folder</button>
            </div>
            <div class="empty-card">
              <h3>${Icons.svg("cloud", 17)} GitHub Module Sync</h3>
              <p>Connected to <code>JustDub/tsetoolkit</code> — click Sync anytime to pull new or updated Formetco modules in one click.</p>
              <button class="btn btn-sm" id="emptySyncBtn">Check GitHub Modules</button>
            </div>
          </div>
          <button class="btn btn-ghost" id="emptyGuideBtn">
            ${Icons.svg("book", 15)} View Module Developer Guide &amp; SDK Reference
          </button>
        </div>
      `;

      document.getElementById("emptyImportBtn").addEventListener("click", importZipDialog);
      document.getElementById("emptyFolderBtn").addEventListener("click", () => openModuleFolder(""));
      document.getElementById("emptySyncBtn").addEventListener("click", () => openSyncModal("available"));
      document.getElementById("emptyGuideBtn").addEventListener("click", openGuideModal);
      return;
    }

    toolbar.style.display = "flex";

    // Build categories
    const catSet = new Set(["All"]);
    if (activeModules.some((m) => m.favorite)) catSet.add("Favorites");
    activeModules.forEach((m) => catSet.add(m.category || "General"));
    if (!catSet.has(state.selectedCategory)) state.selectedCategory = "All";

    const pillsEl = document.getElementById("categoryPills");
    pillsEl.innerHTML = Array.from(catSet)
      .map(
        (cat) =>
          `<button class="pill ${state.selectedCategory === cat ? "active" : ""}" data-cat="${esc(cat)}">${esc(cat)}</button>`
      )
      .join("");
    pillsEl.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedCategory = btn.getAttribute("data-cat");
        renderLauncher();
      });
    });

    // View toggle state
    document.getElementById("btnViewGrid").classList.toggle("active", state.config.viewMode !== "list");
    document.getElementById("btnViewList").classList.toggle("active", state.config.viewMode === "list");

    // Filter modules
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = activeModules.filter((m) => {
      if (state.selectedCategory === "Favorites" && !m.favorite) return false;
      if (state.selectedCategory !== "All" && state.selectedCategory !== "Favorites" && m.category !== state.selectedCategory) {
        return false;
      }
      if (!q) return true;
      const haystack = [m.name, m.id, m.description, m.category, m.author, ...(m.tags || [])]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    if (filtered.length === 0) {
      content.innerHTML = `
        <div class="empty-state" style="padding:28px;">
          <h2>No matching tools</h2>
          <p>No modules matched "<strong>${esc(state.searchQuery)}</strong>" in ${esc(state.selectedCategory)}.</p>
        </div>
      `;
      return;
    }

    const listClass = state.config.viewMode === "list" ? "list-view" : "";
    const cardsHtml = filtered
      .map(
        (mod) => `
      <article class="module-card" data-launch="${esc(mod.id)}">
        <div class="module-card-top">
          <div class="module-icon-wrap">${Icons.renderModuleIcon(mod, 22)}</div>
          <div class="module-card-info">
            <div class="module-title-row">
              <span class="module-name" title="${esc(mod.name)}">${esc(mod.name)}</span>
              <span class="ver-badge">v${esc(mod.version)}</span>
            </div>
            <div class="module-desc">${esc(mod.description || "No description provided.")}</div>
          </div>
          <button class="star-btn ${mod.favorite ? "active" : ""}" data-fav="${esc(mod.id)}" title="Toggle favorite">
            ${Icons.svg("star", 16)}
          </button>
        </div>
        <div class="module-card-footer">
          <span class="cat-badge">${esc(mod.category || "General")}</span>
          <span class="muted small">${esc(mod.author || "Formetco TSE")}</span>
        </div>
      </article>
    `
      )
      .join("");

    content.innerHTML = `<div class="module-grid ${listClass}">${cardsHtml}</div>`;

    content.querySelectorAll("[data-launch]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-fav]")) return;
        openModule(card.getAttribute("data-launch"));
      });
    });

    content.querySelectorAll("[data-fav]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          const res = await shellApi("modules/favorite", { id: btn.getAttribute("data-fav") });
          state.modules = res.modules;
          renderLauncher();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // --- Module Import / Folder Actions ---

  async function importZipDialog() {
    try {
      const res = await shellApi("modules/import-dialog-zip");
      if (res.canceled) return;
      const items = res.imported || [];
      await refreshModules(false);
      if (items.length === 1) {
        const it = items[0];
        toast(`${it.action === "updated" ? "Updated" : "Installed"} ${it.module.name} v${it.module.version}`, "success");
      } else if (items.length > 1) {
        toast(`Imported ${items.length} modules successfully.`, "success");
      }
    } catch (e) {
      toast(e.message, "error", 5000);
    }
  }

  async function importFolderDialog() {
    try {
      const res = await shellApi("modules/import-dialog-folder");
      if (res.canceled) return;
      const it = res.imported[0];
      await refreshModules(false);
      toast(`${it.action === "updated" ? "Updated" : "Installed"} ${it.module.name} v${it.module.version}`, "success");
    } catch (e) {
      toast(e.message, "error", 5000);
    }
  }

  async function openModuleFolder(moduleId) {
    try {
      await shellApi("modules/open-folder", { id: moduleId || "" });
    } catch (e) {
      toast(e.message, "error");
    }
  }

  // --- Modals Helper ---

  function openModal(id) {
    document.getElementById(id).classList.add("open");
  }

  function closeModal(id) {
    document.getElementById(id).classList.remove("open");
  }

  // --- Module Manager Modal ---

  function openManageModal() {
    renderManageModal();
    openModal("modalManage");
  }

  function renderManageModal() {
    const body = document.getElementById("manageModalBody");
    const headerActions = `
      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <div class="muted small">
          Modules live in <code>${esc(state.info?.modulesDir || "modules/")}</code>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary btn-sm" id="mgrImportZip">${Icons.svg("upload", 14)} Import .zip</button>
          <button class="btn btn-sm" id="mgrImportFolder">${Icons.svg("folder", 14)} Import Folder</button>
          <button class="btn btn-sm" id="mgrOpenRoot">${Icons.svg("folder-open", 14)} Open Folder</button>
        </div>
      </div>
    `;

    if (state.modules.length === 0) {
      body.innerHTML =
        headerActions +
        `<div class="empty-state" style="padding:26px;">
          <h2>No modules installed</h2>
          <p>Import a <code>.zip</code> / <code>.ftmod</code> package or drop a module folder into <code>modules/</code>.</p>
        </div>`;
    } else {
      const elevatedSet = new Set(["network", "files", "shell", "launch"]);
      const rows = state.modules
        .map((m) => {
          const permTags = (m.permissions || [])
            .map(
              (p) =>
                `<span class="perm-tag ${elevatedSet.has(p) ? "elevated" : ""}">${esc(p)}</span>`
            )
            .join("");
          return `
            <div class="item-row">
              <div class="item-row-main">
                <div class="item-row-title">
                  ${Icons.renderModuleIcon(m, 18)}
                  <span>${esc(m.name)}</span>
                  <span class="ver-badge">v${esc(m.version)}</span>
                  <span class="cat-badge">${esc(m.category)}</span>
                  ${m.enabled ? "" : '<span class="status-badge status-update">Disabled</span>'}
                </div>
                <div class="item-row-sub">
                  ID: <code>${esc(m.id)}</code> &bull; By ${esc(m.author)} &bull; ${formatBytes(m.sizeBytes)}
                </div>
                <div class="perm-tags">${permTags}</div>
              </div>
              <div class="item-row-actions">
                <button class="btn btn-sm" data-mgr-toggle="${esc(m.id)}" data-enabled="${m.enabled ? "1" : "0"}">
                  ${m.enabled ? "Disable" : "Enable"}
                </button>
                <button class="btn btn-sm" data-mgr-export="${esc(m.id)}" title="Export shareable .zip">
                  ${Icons.svg("download", 14)} Export
                </button>
                <button class="btn btn-sm" data-mgr-folder="${esc(m.id)}" title="Open module folder">
                  ${Icons.svg("folder-open", 14)}
                </button>
                <button class="btn btn-danger btn-sm" data-mgr-remove="${esc(m.id)}" title="Uninstall module">
                  ${Icons.svg("trash", 14)}
                </button>
              </div>
            </div>
          `;
        })
        .join("");
      body.innerHTML = headerActions + `<div class="item-list">${rows}</div>`;
    }

    document.getElementById("mgrImportZip")?.addEventListener("click", importZipDialog);
    document.getElementById("mgrImportFolder")?.addEventListener("click", importFolderDialog);
    document.getElementById("mgrOpenRoot")?.addEventListener("click", () => openModuleFolder(""));

    body.querySelectorAll("[data-mgr-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-mgr-toggle");
        const currentlyEnabled = btn.getAttribute("data-enabled") === "1";
        try {
          await shellApi("modules/set-enabled", { id, enabled: !currentlyEnabled });
          await refreshModules(false);
          renderManageModal();
        } catch (e) {
          toast(e.message, "error");
        }
      });
    });

    body.querySelectorAll("[data-mgr-export]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-mgr-export");
        try {
          const res = await shellApi("modules/export-dialog", { id });
          if (!res.canceled) {
            toast(`Exported module package to ${res.path}`, "success");
          }
        } catch (e) {
          toast(e.message, "error");
        }
      });
    });

    body.querySelectorAll("[data-mgr-folder]").forEach((btn) => {
      btn.addEventListener("click", () => openModuleFolder(btn.getAttribute("data-mgr-folder")));
    });

    body.querySelectorAll("[data-mgr-remove]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-mgr-remove");
        const mod = state.modules.find((m) => m.id === id);
        if (!confirm(`Uninstall "${mod?.name || id}" from this portable toolkit?`)) return;
        const clearData = confirm("Also delete this module's saved portable settings/data?\nClick Cancel to keep its saved data.");
        try {
          await shellApi("modules/uninstall", { id, clearData });
          await refreshModules(false);
          renderManageModal();
          toast(`Uninstalled ${mod?.name || id}.`, "info");
        } catch (e) {
          toast(e.message, "error");
        }
      });
    });
  }

  // --- Sync & Sources Modal ---

  function openSyncModal(defaultTab = "available") {
    state.syncTab = defaultTab;
    syncModalTabUI();
    renderSyncModal();
    openModal("modalSync");
    if (defaultTab === "available" && (state.config.syncSources || []).some((s) => s.enabled)) {
      runSyncCheck();
    }
  }

  function syncModalTabUI() {
    document.querySelectorAll("[data-sync-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-sync-tab") === state.syncTab);
    });
  }

  async function runSyncCheck() {
    state.syncChecking = true;
    renderSyncModal();
    try {
      state.syncCheckResult = await shellApi("sync/check", {});
      updateSyncBadge();
    } catch (e) {
      toast(`Sync check failed: ${e.message}`, "error");
    } finally {
      state.syncChecking = false;
      renderSyncModal();
    }
  }

  function renderSyncModal() {
    const body = document.getElementById("syncModalBody");
    if (state.syncTab === "sources") {
      renderSyncSourcesTab(body);
      return;
    }

    const sources = (state.config.syncSources || []).filter((s) => s.enabled);
    if (sources.length === 0) {
      body.innerHTML = `
        <div class="empty-state" style="padding:28px;">
          <div class="empty-icon">${Icons.svg("cloud", 26)}</div>
          <h2>No Sync Sources Configured</h2>
          <p>Add a Formetco shared network drive (<code>\\\\server\\share\\modules</code>), a GitHub repository, or a catalog JSON URL to discover and update modules in one click.</p>
          <button class="btn btn-primary" id="btnGoAddSource">Add Sync Source</button>
        </div>
      `;
      document.getElementById("btnGoAddSource").addEventListener("click", () => {
        state.syncTab = "sources";
        syncModalTabUI();
        renderSyncModal();
      });
      return;
    }

    const res = state.syncCheckResult;
    const actionable = (res?.items || []).filter((it) => it.status === "new" || it.status === "update");

    let html = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">
        <div class="muted small">Checking ${sources.length} enabled sync source(s).</div>
        <div style="display:flex;gap:8px;">
          ${
            actionable.length > 0
              ? `<button class="btn btn-primary btn-sm" id="btnSyncAllActionable">${Icons.svg("download", 14)} Install / Update All (${actionable.length})</button>`
              : ""
          }
          <button class="btn btn-sm" id="btnCheckNow" ${state.syncChecking ? "disabled" : ""}>
            ${Icons.svg("refresh", 14)} ${state.syncChecking ? "Checking..." : "Check Now"}
          </button>
        </div>
      </div>
    `;

    if (res?.sources?.length) {
      const failed = res.sources.filter((s) => !s.ok);
      if (failed.length) {
        html += `
          <div class="alert-banner" style="margin-bottom:14px;">
            <div>
              <strong>Some sync sources returned errors:</strong>
              <ul>${failed.map((f) => `<li><strong>${esc(f.sourceName)}</strong>: ${esc(f.error)}</li>`).join("")}</ul>
            </div>
          </div>
        `;
      }
    }

    if (state.syncChecking && !res) {
      html += `<div class="muted" style="padding:24px;text-align:center;">Scanning configured module sources...</div>`;
    } else if (!res || res.items.length === 0) {
      html += `<div class="empty-state" style="padding:24px;"><h2>No modules found in sync sources</h2><p>Drop <code>.zip</code> packages, module folders, or a <code>catalog.json</code> into your configured source and click Check Now.</p></div>`;
    } else {
      const rows = res.items
        .map((item, idx) => {
          let badge = '<span class="status-badge status-ok">Up to Date</span>';
          let btnLabel = "Reinstall";
          let btnClass = "btn btn-sm";
          if (item.status === "new") {
            badge = '<span class="status-badge status-new">New</span>';
            btnLabel = "Install";
            btnClass = "btn btn-primary btn-sm";
          } else if (item.status === "update") {
            badge = `<span class="status-badge status-update">Update v${esc(item.installedVersion)} &rarr; v${esc(item.version)}</span>`;
            btnLabel = "Update";
            btnClass = "btn btn-primary btn-sm";
          }
          return `
            <div class="item-row">
              <div class="item-row-main">
                <div class="item-row-title">
                  <span>${esc(item.name)}</span>
                  <span class="ver-badge">v${esc(item.version)}</span>
                  ${badge}
                </div>
                <div class="item-row-sub">
                  ${esc(item.description || "No description.")} &bull; Source: <strong>${esc(item.sourceName)}</strong>
                </div>
              </div>
              <div class="item-row-actions">
                <button class="${btnClass}" data-sync-install-idx="${idx}">${Icons.svg("download", 14)} ${btnLabel}</button>
              </div>
            </div>
          `;
        })
        .join("");
      html += `<div class="item-list">${rows}</div>`;
    }

    body.innerHTML = html;

    document.getElementById("btnCheckNow")?.addEventListener("click", runSyncCheck);
    document.getElementById("btnSyncAllActionable")?.addEventListener("click", async () => {
      let okCount = 0;
      for (const item of actionable) {
        try {
          await shellApi("sync/install", item);
          okCount++;
        } catch (e) {
          toast(`Failed to install ${item.name}: ${e.message}`, "error");
        }
      }
      await refreshModules(false);
      toast(`Installed / updated ${okCount} module(s).`, "success");
      await runSyncCheck();
    });

    body.querySelectorAll("[data-sync-install-idx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.getAttribute("data-sync-install-idx"));
        const item = state.syncCheckResult.items[idx];
        if (!item) return;
        btn.disabled = true;
        btn.textContent = "Installing...";
        try {
          const result = await shellApi("sync/install", item);
          await refreshModules(false);
          toast(
            `${result.action === "updated" ? "Updated" : "Installed"} ${result.module.name} v${result.module.version}`,
            "success"
          );
          await runSyncCheck();
        } catch (e) {
          toast(e.message, "error", 5000);
          btn.disabled = false;
        }
      });
    });
  }

  function renderSyncSourcesTab(body) {
    const sources = state.config.syncSources || [];
    const editing = sources.find((s) => s.id === state.editingSourceId) || {
      id: "",
      name: "",
      type: "folder",
      location: "",
      branch: "main",
      subpath: "",
      token: "",
      enabled: true,
    };

    const formHtml = `
      <form id="syncSourceForm" class="form-grid">
        <div class="form-field">
          <label for="srcName">Source Name</label>
          <input class="input" id="srcName" required placeholder="e.g. Formetco Shared Modules" value="${esc(editing.name)}" />
        </div>
        <div class="form-field">
          <label for="srcType">Source Type</label>
          <select class="select" id="srcType">
            <option value="folder" ${editing.type === "folder" ? "selected" : ""}>Shared Folder / Network Drive (UNC)</option>
            <option value="github" ${editing.type === "github" ? "selected" : ""}>GitHub Repository (owner/repo)</option>
            <option value="url" ${editing.type === "url" ? "selected" : ""}>Catalog JSON URL (HTTP/HTTPS)</option>
          </select>
        </div>
        <div class="form-field full">
          <label for="srcLocation" id="srcLocationLabel">Folder Path / UNC Share</label>
          <div class="input-row">
            <input class="input" id="srcLocation" required placeholder="\\\\fileserver\\Formetco\\TSE-Modules" value="${esc(editing.location)}" />
            <button type="button" class="btn" id="btnBrowseSyncFolder">${Icons.svg("folder", 14)} Browse</button>
          </div>
        </div>
        <div class="form-field" id="grpBranch">
          <label for="srcBranch">Branch (GitHub)</label>
          <input class="input" id="srcBranch" placeholder="main" value="${esc(editing.branch || "main")}" />
        </div>
        <div class="form-field" id="grpSubpath">
          <label for="srcSubpath">Subfolder (optional)</label>
          <input class="input" id="srcSubpath" placeholder="modules" value="${esc(editing.subpath || "")}" />
        </div>
        <div class="form-field full" id="grpToken">
          <label for="srcToken">Access Token (optional — for private repos/intranet)</label>
          <input class="input" id="srcToken" type="password" placeholder="Leave blank for public/open sources" value="${esc(editing.token || "")}" />
        </div>
        <div class="form-field full" style="flex-direction:row;justify-content:flex-end;gap:8px;">
          ${state.editingSourceId ? '<button type="button" class="btn" id="btnCancelEditSrc">Cancel Edit</button>' : ""}
          <button type="submit" class="btn btn-primary">${state.editingSourceId ? "Update Source" : "Add Sync Source"}</button>
        </div>
      </form>
    `;

    const listHtml =
      sources.length === 0
        ? `<div class="muted small" style="text-align:center;padding:12px;">No sync sources saved yet. Add one above — saved portably in <code>data/config.json</code>.</div>`
        : `<div class="item-list">${sources
            .map(
              (s) => `
          <div class="item-row">
            <div class="item-row-main">
              <div class="item-row-title">
                <span>${esc(s.name)}</span>
                <span class="cat-badge">${esc(s.type.toUpperCase())}</span>
              </div>
              <div class="item-row-sub"><code>${esc(s.location)}</code></div>
            </div>
            <div class="item-row-actions">
              <button class="btn btn-sm" data-src-edit="${esc(s.id)}">Edit</button>
              <button class="btn btn-danger btn-sm" data-src-del="${esc(s.id)}">${Icons.svg("trash", 14)}</button>
            </div>
          </div>`
            )
            .join("")}</div>`;

    body.innerHTML = formHtml + listHtml;

    const typeSel = document.getElementById("srcType");
    const locInput = document.getElementById("srcLocation");
    const locLabel = document.getElementById("srcLocationLabel");
    const browseBtn = document.getElementById("btnBrowseSyncFolder");
    const grpBranch = document.getElementById("grpBranch");
    const grpSubpath = document.getElementById("grpSubpath");
    const grpToken = document.getElementById("grpToken");

    function updateTypeFields() {
      const t = typeSel.value;
      browseBtn.style.display = t === "folder" ? "inline-flex" : "none";
      grpBranch.style.display = t === "github" ? "flex" : "none";
      grpSubpath.style.display = t === "github" ? "flex" : "none";
      grpToken.style.display = t === "folder" ? "none" : "flex";
      if (t === "folder") {
        locLabel.textContent = "Shared Folder or Network Drive Path";
        locInput.placeholder = "\\\\fileserver\\Formetco\\TSE-Modules  or  C:\\Shared\\Modules";
      } else if (t === "github") {
        locLabel.textContent = "GitHub Repository (owner/repo or URL)";
        locInput.placeholder = "formetco/tse-toolkit-modules";
      } else {
        locLabel.textContent = "Catalog JSON URL";
        locInput.placeholder = "https://intranet.formetco.com/tse-modules/catalog.json";
      }
    }
    updateTypeFields();
    typeSel.addEventListener("change", updateTypeFields);

    browseBtn.addEventListener("click", async () => {
      try {
        const res = await shellApi("sync/sources/browse-folder");
        if (!res.canceled && res.path) locInput.value = res.path;
      } catch (e) {
        toast(e.message, "error");
      }
    });

    document.getElementById("btnCancelEditSrc")?.addEventListener("click", () => {
      state.editingSourceId = null;
      renderSyncModal();
    });

    document.getElementById("syncSourceForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await shellApi("sync/sources/upsert", {
          id: state.editingSourceId || undefined,
          name: document.getElementById("srcName").value.trim(),
          type: typeSel.value,
          location: locInput.value.trim(),
          branch: document.getElementById("srcBranch").value.trim() || "main",
          subpath: document.getElementById("srcSubpath").value.trim(),
          token: document.getElementById("srcToken").value.trim(),
          enabled: true,
        });
        state.config.syncSources = await shellApi("sync/sources/list");
        state.editingSourceId = null;
        renderHeroMeta();
        renderSyncModal();
        toast("Sync source saved.", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    body.querySelectorAll("[data-src-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.editingSourceId = btn.getAttribute("data-src-edit");
        renderSyncModal();
      });
    });

    body.querySelectorAll("[data-src-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-src-del");
        try {
          state.config.syncSources = await shellApi("sync/sources/delete", { id });
          if (state.editingSourceId === id) state.editingSourceId = null;
          renderHeroMeta();
          renderSyncModal();
          toast("Sync source removed.", "info");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // --- Developer Guide Modal ---

  function openGuideModal() {
    const body = document.getElementById("guideModalBody");
    const sampleManifest = `{
  "id": "my-formetco-tool",
  "name": "My Formetco Tool",
  "version": "1.0.0",
  "description": "Short summary shown on the Base Page launcher.",
  "category": "Diagnostics",
  "author": "Formetco TSE",
  "icon": "network",
  "entry": "index.html",
  "tags": ["led", "network"],
  "permissions": ["storage", "clipboard", "network", "files", "shell", "launch"]
}`;

    const sampleHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="stylesheet" href="/sdk/toolkit-theme.css" />
</head>
<body>
  <div class="ft-card">
    <h2>My Tool</h2>
    <button class="ft-btn ft-btn-primary" id="btnPing">Ping Controller</button>
    <pre class="ft-pre" id="out"></pre>
  </div>
  <script>
    // window.FormetcoToolkit (alias: window.toolkit) is auto-injected!
    document.getElementById("btnPing").onclick = async () => {
      const res = await toolkit.net.ping("192.168.1.100", { count: 2 });
      document.getElementById("out").textContent = JSON.stringify(res, null, 2);
      toolkit.app.toast(res.alive ? "Device online!" : "No response", res.alive ? "success" : "warning");
    };
  </script>
</body>
</html>`;

    body.innerHTML = `
      <div class="doc-section">
        <h3>1. Module Structure</h3>
        <p class="muted small">
          A module is simply a folder (or <code>.zip</code> / <code>.ftmod</code>) containing <code>manifest.json</code>, <code>index.html</code>, and any CSS/JS/scripts/EXEs it needs. Drop it into <code>modules/</code> or import the <code>.zip</code> in the app — no rebuild needed!
        </p>
        <h3>2. Example <code>manifest.json</code></h3>
        <div class="code-block">${esc(sampleManifest)}</div>
        <h3>3. Example <code>index.html</code></h3>
        <div class="code-block">${esc(sampleHtml)}</div>
        <h3>4. Built-in Windows Bridge SDK (<code>window.FormetcoToolkit</code> / <code>window.toolkit</code>)</h3>
        <table class="doc-table">
          <thead>
            <tr><th>Namespace</th><th>Key Methods</th><th>Permission</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><code>toolkit.net</code></td>
              <td><code>ping</code>, <code>tcpCheck</code>, <code>portScan</code>, <code>dnsLookup</code>, <code>httpRequest</code> (no CORS), <code>tcpSend</code>, <code>getInterfaces</code></td>
              <td><code>network</code></td>
            </tr>
            <tr>
              <td><code>toolkit.files</code></td>
              <td><code>openFileDialog</code>, <code>saveFileDialog</code>, <code>openFolderDialog</code>, <code>readText</code>, <code>writeText</code>, <code>readBase64</code>, <code>writeBase64</code>, <code>listDir</code>, <code>exists</code>, <code>getModuleFilePath</code></td>
              <td><code>files</code></td>
            </tr>
            <tr>
              <td><code>toolkit.shell</code></td>
              <td><code>runPowerShell</code>, <code>runPowerShellFile</code>, <code>runCommand</code></td>
              <td><code>shell</code></td>
            </tr>
            <tr>
              <td><code>toolkit.shell</code></td>
              <td><code>launch</code> (external EXEs/PuTTY/URLs/terminals), <code>openInExplorer</code></td>
              <td><code>launch</code></td>
            </tr>
            <tr>
              <td><code>toolkit.storage</code></td>
              <td><code>get</code>, <code>set</code>, <code>delete</code>, <code>getAll</code>, <code>clear</code> (portable per-module JSON)</td>
              <td><code>storage</code> (default)</td>
            </tr>
            <tr>
              <td><code>toolkit.clipboard</code></td>
              <td><code>copy</code>, <code>read</code></td>
              <td><code>clipboard</code> (default)</td>
            </tr>
            <tr>
              <td><code>toolkit.app</code></td>
              <td><code>getInfo</code>, <code>getTheme</code>, <code>onThemeChange</code>, <code>toast</code>, <code>setTabBadge</code></td>
              <td>none</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
    openModal("modalGuide");
  }

  // --- Drag & Drop Module Installer ---

  function initDragAndDrop() {
    const overlay = document.getElementById("dropOverlay");
    let dragDepth = 0;

    window.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepth++;
      overlay.classList.add("visible");
    });

    window.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });

    window.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) overlay.classList.remove("visible");
    });

    window.addEventListener("drop", async (e) => {
      e.preventDefault();
      dragDepth = 0;
      overlay.classList.remove("visible");
      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length) return;

      for (const file of files) {
        if (!file.name.toLowerCase().endsWith(".zip") && !file.name.toLowerCase().endsWith(".ftmod")) {
          toast(`Skipped '${file.name}': drop a .zip or .ftmod module archive.`, "warning");
          continue;
        }
        try {
          const buf = await file.arrayBuffer();
          const res = await uploadModuleBytes(buf);
          await refreshModules(false);
          toast(
            `${res.action === "updated" ? "Updated" : "Installed"} ${res.module.name} v${res.module.version}`,
            "success"
          );
        } catch (err) {
          toast(`Failed to import ${file.name}: ${err.message}`, "error", 5000);
        }
      }
    });
  }

  // --- Messages from Module Iframes ---

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "toolkit:toast" && msg.message) {
      toast(msg.message, msg.level || "info");
    } else if (msg.type === "toolkit:badge" && msg.moduleId) {
      const tab = state.openTabs.find((t) => t.id === msg.moduleId);
      if (tab) {
        tab.badge = msg.badge || "";
        renderTabs();
      }
    }
  });

  // --- Wire Up Events ---

  function bindEvents() {
    document.getElementById("btnHomeBrand").addEventListener("click", () => selectTab("__home__"));
    document.getElementById("btnImportTop").addEventListener("click", importZipDialog);
    document.getElementById("btnSyncTop").addEventListener("click", () => openSyncModal("available"));
    document.getElementById("btnManageTop").addEventListener("click", openManageModal);
    document.getElementById("btnRefreshTop").addEventListener("click", () => refreshModules(true));
    document.getElementById("btnGuideTop").addEventListener("click", openGuideModal);
    document.getElementById("btnThemeTop").addEventListener("click", toggleTheme);

    document.getElementById("btnImportFolderHero").addEventListener("click", importFolderDialog);
    document.getElementById("btnOpenModulesDirHero").addEventListener("click", () => openModuleFolder(""));

    document.getElementById("searchInput").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderLauncher();
    });

    document.getElementById("btnViewGrid").addEventListener("click", async () => {
      state.config.viewMode = "grid";
      renderLauncher();
      shellApi("config/update", { viewMode: "grid" }).catch(() => {});
    });

    document.getElementById("btnViewList").addEventListener("click", async () => {
      state.config.viewMode = "list";
      renderLauncher();
      shellApi("config/update", { viewMode: "list" }).catch(() => {});
    });

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.remove("open");
      });
    });

    document.querySelectorAll("[data-sync-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.syncTab = btn.getAttribute("data-sync-tab");
        syncModalTabUI();
        renderSyncModal();
      });
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });
  }

  hydrateStaticIcons();
  bindEvents();
  initDragAndDrop();
  loadInitialState();
})();
