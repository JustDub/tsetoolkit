/**
 * Formetco TSE Toolkit — Base Page & Shell Controller (Dark Mode Only, Synced with GitHub)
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
    syncCheckResult: null,
    syncChecking: false,
  };

  // --- API Helper ---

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

  // --- State Sync & Rendering ---

  async function loadInitialState() {
    try {
      const data = await shellApi("state");
      state.info = data.info;
      state.config = data.config;
      state.modules = data.modules || [];
      state.moduleErrors = data.moduleErrors || [];
      renderAll();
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
    try {
      state.syncCheckResult = await shellApi("sync/check", {});
      updateSyncBadge();
    } catch {
      // Offline or unreachable — fail silently in background
    }
  }

  async function refreshModules(showToast = false) {
    try {
      const res = await shellApi("modules/refresh");
      state.modules = res.modules || [];
      state.moduleErrors = res.moduleErrors || [];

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
        toast(`Refreshed — ${state.modules.length} installed module(s).`, "info");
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
    el.innerHTML = `
      <span class="meta-pill">v${esc(state.info.appVersion)}</span>
      <span class="meta-pill">${enabledCount} Installed Tool${enabledCount === 1 ? "" : "s"}</span>
      <span class="meta-pill accent">${Icons.svg("shield", 12)} Synced with GitHub</span>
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
        <strong>${state.moduleErrors.length} module(s) could not be loaded:</strong>
        <ul>${items}</ul>
      </div>
    `;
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
      toast(`Module '${mod.name}' is disabled. Enable it in Installed Modules.`, "warning");
      return;
    }

    const existing = state.openTabs.find((t) => t.id === moduleId);
    if (existing) {
      selectTab(moduleId);
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.className = "module-frame";
    iframe.allow = "microphone; autoplay";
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
          <img src="/shell/assets/logo.png" class="empty-logo" alt="Formetco" />
          <h2>${disabledCount > 0 ? "All Installed Modules Are Disabled" : "No Modules Installed Yet"}</h2>
          <p>
            ${
              disabledCount > 0
                ? `You have ${disabledCount} disabled module(s). Open Installed Modules to re-enable them.`
                : "This toolkit is synced with GitHub. Click <strong>Sync Modules</strong> to install or update available Formetco TSE tools."
            }
          </p>
          <button class="btn btn-primary" id="emptySyncBtn">
            ${Icons.svg("cloud", 16)} Sync Modules from GitHub
          </button>
        </div>
      `;

      document.getElementById("emptySyncBtn").addEventListener("click", openSyncModal);
      return;
    }

    toolbar.style.display = "flex";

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

    document.getElementById("btnViewGrid").classList.toggle("active", state.config.viewMode !== "list");
    document.getElementById("btnViewList").classList.toggle("active", state.config.viewMode === "list");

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
          Modules are verified and synced with GitHub.
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary btn-sm" id="mgrOpenSync">${Icons.svg("cloud", 14)} Sync with GitHub</button>
        </div>
      </div>
    `;

    if (state.modules.length === 0) {
      body.innerHTML =
        headerActions +
        `<div class="empty-state" style="padding:26px;">
          <h2>No modules installed</h2>
          <p>Click <strong>Sync with GitHub</strong> to install available Formetco TSE modules.</p>
        </div>`;
    } else {
      const elevatedSet = new Set(["network", "files", "shell", "launch", "serial"]);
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
                  By ${esc(m.author)} &bull; ${formatBytes(m.sizeBytes)}
                </div>
                <div class="perm-tags">${permTags}</div>
              </div>
              <div class="item-row-actions">
                <button class="btn btn-sm" data-mgr-toggle="${esc(m.id)}" data-enabled="${m.enabled ? "1" : "0"}">
                  ${m.enabled ? "Disable" : "Enable"}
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

    document.getElementById("mgrOpenSync")?.addEventListener("click", () => {
      closeModal("modalManage");
      openSyncModal();
    });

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

    body.querySelectorAll("[data-mgr-remove]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-mgr-remove");
        const mod = state.modules.find((m) => m.id === id);
        if (!confirm(`Uninstall "${mod?.name || id}" from this portable toolkit?`)) return;
        const clearData = confirm(
          "Also delete this module's saved portable settings/data?\nClick Cancel to keep its saved data."
        );
        try {
          await shellApi("modules/uninstall", { id, clearData });
          await refreshModules(false);
          renderManageModal();
          checkSyncBadgeSilently();
          toast(`Uninstalled ${mod?.name || id}.`, "info");
        } catch (e) {
          toast(e.message, "error");
        }
      });
    });
  }

  // --- GitHub Sync Modal ---

  function openSyncModal() {
    renderSyncModal();
    openModal("modalSync");
    runSyncCheck();
  }

  async function runSyncCheck() {
    state.syncChecking = true;
    renderSyncModal();
    try {
      state.syncCheckResult = await shellApi("sync/check", {});
      updateSyncBadge();
    } catch (e) {
      toast(`GitHub sync failed: ${e.message}`, "error");
    } finally {
      state.syncChecking = false;
      renderSyncModal();
    }
  }

  function renderSyncModal() {
    const body = document.getElementById("syncModalBody");
    const res = state.syncCheckResult;
    const actionable = (res?.items || []).filter((it) => it.status === "new" || it.status === "update");

    let html = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="meta-pill accent">${Icons.svg("shield", 12)} Synced with GitHub</span>
          <span class="muted small">Verified module registry</span>
        </div>
        <div style="display:flex;gap:8px;">
          ${
            actionable.length > 0
              ? `<button class="btn btn-primary btn-sm" id="btnSyncAllActionable">${Icons.svg("download", 14)} Install / Update All (${actionable.length})</button>`
              : ""
          }
          <button class="btn btn-sm" id="btnCheckNow" ${state.syncChecking ? "disabled" : ""}>
            ${Icons.svg("refresh", 14)} ${state.syncChecking ? "Checking..." : "Check for Updates"}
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
              <strong>Unable to reach GitHub:</strong>
              <ul>${failed.map((f) => `<li>${esc(f.error)}</li>`).join("")}</ul>
            </div>
          </div>
        `;
      }
    }

    if (state.syncChecking && !res) {
      html += `<div class="muted" style="padding:28px;text-align:center;">Checking GitHub for available modules...</div>`;
    } else if (!res || res.items.length === 0) {
      html += `
        <div class="empty-state" style="padding:26px;">
          <h2>Up to Date — No Modules Published Yet</h2>
          <p>Synced with GitHub. New Formetco TSE modules will appear here automatically as soon as they are published.</p>
        </div>`;
    } else {
      const rows = res.items
        .map((item) => {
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
                  <span class="cat-badge">${esc(item.category || "General")}</span>
                  ${badge}
                </div>
                <div class="item-row-sub">
                  ${esc(item.description || "No description provided.")}
                </div>
              </div>
              <div class="item-row-actions">
                <button class="${btnClass}" data-sync-install-id="${esc(item.id)}">${Icons.svg("download", 14)} ${btnLabel}</button>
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
          await shellApi("sync/install", { id: item.id });
          okCount++;
        } catch (e) {
          toast(`Failed to install ${item.name}: ${e.message}`, "error");
        }
      }
      await refreshModules(false);
      toast(`Installed / updated ${okCount} module(s) from GitHub.`, "success");
      await runSyncCheck();
    });

    body.querySelectorAll("[data-sync-install-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const modId = btn.getAttribute("data-sync-install-id");
        btn.disabled = true;
        btn.textContent = "Installing...";
        try {
          const result = await shellApi("sync/install", { id: modId });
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
    document.getElementById("btnSyncTop").addEventListener("click", openSyncModal);
    document.getElementById("btnManageTop").addEventListener("click", openManageModal);
    document.getElementById("btnRefreshTop").addEventListener("click", () => refreshModules(true));

    document.getElementById("btnSyncHero").addEventListener("click", openSyncModal);
    document.getElementById("btnManageHero").addEventListener("click", openManageModal);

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

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });
  }

  hydrateStaticIcons();
  bindEvents();
  loadInitialState();
})();
