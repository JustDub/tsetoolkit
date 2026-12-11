/**
 * Formetco TSE — IP Network Scanner Controller
 */
(function () {
  "use strict";

  const Engine = window.IpNetworkEngine;

  const state = {
    adapters: [],
    selectedAlias: "",
    rangePresetId: "adapter_auto",
    portProfile: "av_standard",
    startIp: "192.168.1.1",
    endIp: "192.168.1.254",
    scanning: false,
    abortRequested: false,
    devices: [],
    filterQuery: "",
    scannedCount: 0,
    totalToScan: 0,
    lastDurationSec: null,
    schoolLogoDataUrl: "",
    schoolLogoName: "",
  };

  // --- DOM ---
  const elAdapter = document.getElementById("selAdapter");
  const elRangePreset = document.getElementById("selRangePreset");
  const elPortProfile = document.getElementById("selPortProfile");
  const elStartIp = document.getElementById("inpStartIp");
  const elEndIp = document.getElementById("inpEndIp");
  const elSiteName = document.getElementById("inpSiteName");
  const elFilter = document.getElementById("inpFilter");
  const elSchoolLogoPreview = document.getElementById("schoolLogoPreview");

  const btnRefreshNics = document.getElementById("btnRefreshNics");
  const btnPickSchoolLogo = document.getElementById("btnPickSchoolLogo");
  const btnClearSchoolLogo = document.getElementById("btnClearSchoolLogo");
  const btnCopyCsv = document.getElementById("btnCopyCsv");
  const btnExportReport = document.getElementById("btnExportReport");
  const btnClear = document.getElementById("btnClear");
  const btnSimulate = document.getElementById("btnSimulate");
  const btnScan = document.getElementById("btnScan");

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function selectedAdapter() {
    return state.adapters.find((a) => a.alias === state.selectedAlias) || state.adapters[0] || null;
  }

  // --- Adapter Discovery & UI ---

  async function refreshAdapters(showToast = false) {
    try {
      const list = await Engine.listNetworkAdapters();
      state.adapters = list || [];

      if (!state.adapters.length) {
        elAdapter.innerHTML = `<option value="">No network adapters found</option>`;
        state.selectedAlias = "";
      } else {
        const exists = state.adapters.some((a) => a.alias === state.selectedAlias);
        if (!exists) {
          const preferred = state.adapters.find((a) => a.status === "Up" && a.ip) || state.adapters[0];
          state.selectedAlias = preferred.alias;
        }
        elAdapter.innerHTML = state.adapters
          .map((a) => {
            const ipStr = a.ip ? `${a.ip}/${a.prefix}` : "No IPv4";
            const statusStr = a.status === "Up" ? a.role : "Disconnected";
            const label = `${a.alias} — ${ipStr} (${statusStr})`;
            return `<option value="${esc(a.alias)}" ${a.alias === state.selectedAlias ? "selected" : ""}>${esc(label)}</option>`;
          })
          .join("");
      }

      applyAdapterRangeIfAuto();
      updateAdapterCards();

      if (showToast) {
        toolkit.app.toast(`Detected ${state.adapters.length} LAN/WAN network adapter(s).`, "info");
      }
    } catch (e) {
      toolkit.app.toast(`Adapter scan failed: ${e.message}`, "error");
    }
  }

  function applyAdapterRangeIfAuto() {
    if (state.rangePresetId !== "adapter_auto") return;
    const nic = selectedAdapter();
    if (nic && nic.ip) {
      state.startIp = nic.subnetStart;
      state.endIp = nic.subnetEnd;
      elStartIp.value = state.startIp;
      elEndIp.value = state.endIp;
    }
  }

  function updateAdapterCards() {
    const nic = selectedAdapter();
    if (nic) {
      document.getElementById("valAdapterIp").textContent = nic.ip ? `${nic.ip}/${nic.prefix}` : "No IPv4";
      document.getElementById("valAdapterMeta").textContent = `${nic.alias} • ${nic.status} ${nic.linkSpeed ? `(${nic.linkSpeed})` : ""}`;
      document.getElementById("valGateway").textContent = nic.gateway || "None (Local LAN)";
    } else {
      document.getElementById("valAdapterIp").textContent = "—";
      document.getElementById("valAdapterMeta").textContent = "No interface selected";
      document.getElementById("valGateway").textContent = "—";
    }
    document.getElementById("valSubnetRange").textContent = `Range: ${state.startIp} – ${state.endIp}`;
  }

  // --- School / Venue Logo Picker ---

  function mimeFromPath(filePath) {
    const lower = String(filePath || "").toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".bmp")) return "image/bmp";
    if (lower.endsWith(".gif")) return "image/gif";
    return "image/jpeg";
  }

  function updateSchoolLogoUI() {
    if (state.schoolLogoDataUrl) {
      elSchoolLogoPreview.src = state.schoolLogoDataUrl;
      elSchoolLogoPreview.style.display = "block";
      btnClearSchoolLogo.style.display = "inline-flex";
      btnPickSchoolLogo.textContent = state.schoolLogoName
        ? `Change (${state.schoolLogoName.slice(0, 14)})`
        : "Change Logo";
    } else {
      elSchoolLogoPreview.src = "";
      elSchoolLogoPreview.style.display = "none";
      btnClearSchoolLogo.style.display = "none";
      btnPickSchoolLogo.textContent = "Add Logo";
    }
  }

  async function pickSchoolLogo() {
    try {
      const res = await toolkit.files.openFileDialog({
        title: "Select School / Venue Logo Image",
        filters: ["Image Files (*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.svg)", "All files (*.*)"],
        multiple: false,
      });
      if (res.canceled || !res.path) return;
      const fileData = await toolkit.files.readBase64(res.path);
      state.schoolLogoDataUrl = `data:${mimeFromPath(res.path)};base64,${fileData.base64}`;
      const parts = res.path.split(/[\\/]/);
      state.schoolLogoName = parts[parts.length - 1] || "logo";
      updateSchoolLogoUI();
      toolkit.app.toast(`Added venue logo: ${state.schoolLogoName}`, "success");
    } catch (e) {
      toolkit.app.toast(`Could not load logo image: ${e.message}`, "error");
    }
  }

  // --- Subnet Scan Execution ---

  async function toggleScan() {
    if (state.scanning) {
      state.abortRequested = true;
      btnScan.disabled = true;
      btnScan.textContent = "Stopping...";
      return;
    }

    const startIp = elStartIp.value.trim();
    const endIp = elEndIp.value.trim();
    let allIps;
    try {
      allIps = Engine.expandIpRange(startIp, endIp, 1024);
    } catch (e) {
      toolkit.app.toast(e.message, "warning", 4500);
      return;
    }

    state.startIp = startIp;
    state.endIp = endIp;
    state.scanning = true;
    state.abortRequested = false;
    state.devices = [];
    state.scannedCount = 0;
    state.totalToScan = allIps.length;
    state.lastDurationSec = null;
    updateAdapterCards();
    updateScanStatusUI();
    renderDeviceTable();

    const ports = Engine.PORT_PROFILES[state.portProfile] || [];
    const nic = selectedAdapter();
    const chunkSize = 32;
    const t0 = performance.now();
    toolkit.app.setTabBadge("SCAN");

    try {
      for (let i = 0; i < allIps.length; i += chunkSize) {
        if (state.abortRequested) break;
        const chunk = allIps.slice(i, i + chunkSize);
        const found = await Engine.scanIpChunk(chunk, ports, nic);
        if (found.length) {
          found.forEach((dev) => {
            if (!state.devices.some((e) => e.ip === dev.ip)) {
              state.devices.push(dev);
            }
          });
          state.devices.sort((a, b) => a.ipNum - b.ipNum);
        }
        state.scannedCount = Math.min(allIps.length, i + chunk.length);
        state.lastDurationSec = (performance.now() - t0) / 1000;
        updateScanStatusUI();
        renderDeviceTable();
      }

      state.lastDurationSec = (performance.now() - t0) / 1000;
      toolkit.app.toast(
        state.abortRequested
          ? `Scan stopped — found ${state.devices.length} online device(s).`
          : `Scan complete in ${state.lastDurationSec.toFixed(1)}s — ${state.devices.length} online device(s) found.`,
        "success"
      );
    } catch (e) {
      toolkit.app.toast(`Network scan error: ${e.message}`, "error", 5000);
    } finally {
      state.scanning = false;
      state.abortRequested = false;
      btnScan.disabled = false;
      toolkit.app.setTabBadge(state.devices.length ? String(state.devices.length) : "");
      updateScanStatusUI();
    }
  }

  function runSimulation() {
    if (state.scanning) return;
    state.startIp = elStartIp.value.trim() || "192.168.1.1";
    state.endIp = elEndIp.value.trim() || "192.168.1.254";
    state.devices = Engine.buildSimulatedDevices(state.startIp);
    state.totalToScan = 254;
    state.scannedCount = 254;
    state.lastDurationSec = 2.4;
    updateAdapterCards();
    updateScanStatusUI();
    renderDeviceTable();
    toolkit.app.setTabBadge("SIM");
    toolkit.app.toast(`Simulated stadium AV/LED network (${state.devices.length} devices).`, "info");
  }

  function updateScanStatusUI() {
    btnScan.className = state.scanning ? "btn btn-live" : "btn btn-primary";
    btnScan.textContent = state.scanning ? "Stop Scan" : "Start IP Scan";

    const pill = document.getElementById("statusPill");
    const txt = document.getElementById("statusText");
    const pWrap = document.getElementById("progressWrap");
    const pFill = document.getElementById("progressFill");

    const pct = state.totalToScan > 0 ? Math.round((state.scannedCount / state.totalToScan) * 100) : 0;

    if (state.scanning) {
      pill.className = "status-pill scanning";
      txt.textContent = `Scanning ${pct}% (${state.scannedCount}/${state.totalToScan})`;
      pWrap.classList.add("visible");
      pFill.style.width = `${pct}%`;
    } else if (state.devices.length > 0) {
      pill.className = "status-pill live";
      txt.textContent = `Complete (${state.devices.length} online)`;
      pWrap.classList.remove("visible");
    } else {
      pill.className = "status-pill";
      txt.textContent = "Idle";
      pWrap.classList.remove("visible");
    }

    document.getElementById("valFoundCount").textContent = String(state.devices.length);
    document.getElementById("valScanProgress").textContent = state.scanning
      ? `Scanning ${pct}%...`
      : state.totalToScan > 0
      ? `Checked ${state.scannedCount} / ${state.totalToScan} IPs`
      : "Ready";
    document.getElementById("valDuration").textContent =
      state.lastDurationSec !== null ? `${state.lastDurationSec.toFixed(1)} s` : "—";
    document.getElementById("valHostsChecked").textContent = `${state.scannedCount} IPs scanned`;
  }

  // --- Device Table Renderer ---

  function renderDeviceTable() {
    const tbody = document.getElementById("deviceTableBody");
    const q = state.filterQuery.trim().toLowerCase();

    const filtered = state.devices.filter((d) => {
      if (!q) return true;
      const hay = [
        d.ip,
        d.hostname,
        d.mac,
        d.vendor,
        d.deviceType,
        ...(d.openPorts || []).map((p) => Engine.formatPortLabel(p)),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="empty-cell">
            ${
              state.scanning
                ? "Scanning network range — online devices will appear here live..."
                : state.devices.length > 0
                ? `No discovered devices matched "${esc(state.filterQuery)}".`
                : 'Select a LAN/WAN interface and IP range, then click <strong>Start IP Scan</strong> (or <strong>Simulate Network</strong> to preview).'
            }
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map((d) => {
        const portsHtml =
          d.openPorts && d.openPorts.length
            ? `<div class="port-tags">${d.openPorts
                .map((p) => {
                  const isAv = p === 2202 || p === 554 || p === 5000 || p === 502;
                  return `<span class="port-tag ${isAv ? "av" : ""}">${esc(Engine.formatPortLabel(p))}</span>`;
                })
                .join("")}</div>`
            : `<span style="color:var(--subtle);font-size:12px;">ICMP / ARP</span>`;

        const hasHttp = (d.openPorts || []).includes(80) || (d.openPorts || []).includes(443) || (d.openPorts || []).includes(8080);
        const webUrl = (d.openPorts || []).includes(443)
          ? `https://${d.ip}`
          : (d.openPorts || []).includes(8080)
          ? `http://${d.ip}:8080`
          : `http://${d.ip}`;

        return `
          <tr>
            <td class="ip-cell">${esc(d.ip)}</td>
            <td>${esc(d.hostname || "—")}</td>
            <td class="mac-cell">${esc(d.mac || "—")}</td>
            <td>
              <div class="vendor-cell">
                <span class="vendor-name ${d.isRandomizedMac ? "rand" : ""}">${esc(d.vendor || "—")}</span>
                <span class="device-type">${esc(d.deviceType || "Network Device")}</span>
              </div>
            </td>
            <td>${portsHtml}</td>
            <td><span class="lat-pill ${d.latencyMs > 30 ? "slow" : ""}">${d.latencyMs} ms</span></td>
            <td>
              <div class="row-actions">
                <button class="btn btn-sm" data-copy-ip="${esc(d.ip)}">Copy IP</button>
                ${hasHttp ? `<button class="btn btn-sm" data-open-web="${esc(webUrl)}">Open Web</button>` : ""}
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-copy-ip]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ip = btn.getAttribute("data-copy-ip");
        await toolkit.clipboard.copy(ip);
        toolkit.app.toast(`Copied ${ip}`, "info", 1800);
      });
    });

    tbody.querySelectorAll("[data-open-web]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const url = btn.getAttribute("data-open-web");
        try {
          await toolkit.shell.launch(url);
        } catch (e) {
          toolkit.app.toast(`Failed to open ${url}: ${e.message}`, "error");
        }
      });
    });
  }

  // --- Copy CSV & Export Branded 4K JPG Report ---

  async function copyTableCsv() {
    if (!state.devices.length) {
      toolkit.app.toast("No devices discovered yet.", "warning");
      return;
    }
    const lines = [
      "IP Address,Hostname,MAC Address,Vendor (MAC OUI),Device Type,Open Ports,Latency (ms)",
      ...state.devices.map((d) => {
        const ports = (d.openPorts || []).map((p) => Engine.formatPortLabel(p)).join(" | ");
        const clean = (v) => String(v ?? "").replace(/"/g, '""');
        return `"${clean(d.ip)}","${clean(d.hostname)}","${clean(d.mac)}","${clean(d.vendor)}","${clean(d.deviceType)}","${clean(ports)}","${clean(d.latencyMs)}"`;
      }),
    ];
    await toolkit.clipboard.copy(lines.join("\n"));
    toolkit.app.toast(`Copied ${state.devices.length} device(s) as CSV to clipboard.`, "success");
  }

  async function export4kReport() {
    const siteName = (elSiteName.value || "").trim();
    const nic = selectedAdapter();
    const now = new Date();
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const safeSite = siteName
      ? siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
      : "ip-scan";

    try {
      const res = await toolkit.files.saveFileDialog({
        defaultName: `formetco-ip-4k-${safeSite}-${dateStamp}.jpg`,
        filters: ["JPEG Image (*.jpg;*.jpeg)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;

      const outPath =
        res.path.toLowerCase().endsWith(".jpg") || res.path.toLowerCase().endsWith(".jpeg")
          ? res.path
          : `${res.path}.jpg`;

      const profileOpt = elPortProfile.options[elPortProfile.selectedIndex];
      const snapshot = {
        moduleVersion: window.toolkit?.manifest?.version || "1.0.0",
        siteName,
        schoolLogoDataUrl: state.schoolLogoDataUrl,
        timestamp: now.toLocaleString(),
        adapterLabel: nic ? `${nic.alias} (${nic.description})` : "Local Network Interface",
        localIp: nic?.ip ? `${nic.ip}/${nic.prefix}` : "—",
        gateway: nic?.gateway || "None",
        startIp: state.startIp,
        endIp: state.endIp,
        durationLabel: state.lastDurationSec !== null ? `${state.lastDurationSec.toFixed(1)}s` : "—",
        portProfileLabel: profileOpt?.textContent?.split("(")[0].trim() || "Standard",
        devices: [...state.devices],
      };

      const jpgBase64 = await window.IpReportExporter.renderJpegBase64(snapshot);
      await toolkit.files.writeBase64(outPath, jpgBase64);
      toolkit.app.toast(`Exported 4K (3840x2160) IP report to ${outPath}`, "success");
    } catch (e) {
      toolkit.app.toast(`Export failed: ${e.message}`, "error", 5000);
    }
  }

  // --- Wire Events ---

  function bindEvents() {
    btnRefreshNics.addEventListener("click", () => refreshAdapters(true));

    elAdapter.addEventListener("change", () => {
      state.selectedAlias = elAdapter.value;
      applyAdapterRangeIfAuto();
      updateAdapterCards();
    });

    elRangePreset.addEventListener("change", () => {
      state.rangePresetId = elRangePreset.value;
      if (state.rangePresetId === "adapter_auto") {
        applyAdapterRangeIfAuto();
      } else {
        const preset = Engine.RANGE_PRESETS.find((p) => p.id === state.rangePresetId);
        if (preset && preset.start) {
          state.startIp = preset.start;
          state.endIp = preset.stop;
          elStartIp.value = state.startIp;
          elEndIp.value = state.endIp;
        }
      }
      updateAdapterCards();
    });

    [elStartIp, elEndIp].forEach((inp) => {
      inp.addEventListener("change", () => {
        state.startIp = elStartIp.value.trim();
        state.endIp = elEndIp.value.trim();
        updateAdapterCards();
      });
    });

    elPortProfile.addEventListener("change", () => {
      state.portProfile = elPortProfile.value;
    });

    elFilter.addEventListener("input", () => {
      state.filterQuery = elFilter.value;
      renderDeviceTable();
    });

    btnPickSchoolLogo.addEventListener("click", pickSchoolLogo);
    btnClearSchoolLogo.addEventListener("click", () => {
      state.schoolLogoDataUrl = "";
      state.schoolLogoName = "";
      updateSchoolLogoUI();
    });

    btnScan.addEventListener("click", toggleScan);
    btnSimulate.addEventListener("click", runSimulation);
    btnClear.addEventListener("click", () => {
      if (state.scanning) return;
      state.devices = [];
      state.scannedCount = 0;
      state.totalToScan = 0;
      state.lastDurationSec = null;
      toolkit.app.setTabBadge("");
      updateScanStatusUI();
      renderDeviceTable();
    });

    btnCopyCsv.addEventListener("click", copyTableCsv);
    btnExportReport.addEventListener("click", export4kReport);
  }

  // --- Boot ---

  async function init() {
    elRangePreset.innerHTML = Engine.RANGE_PRESETS.map(
      (p) => `<option value="${esc(p.id)}" ${p.id === state.rangePresetId ? "selected" : ""}>${esc(p.name)}</option>`
    ).join("");
    bindEvents();
    await refreshAdapters(false);
    updateScanStatusUI();
  }

  init();
})();
