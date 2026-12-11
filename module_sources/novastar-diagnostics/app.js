/**
 * Formetco TSE — NovaStar Diagnostics & Control Workbench Controller
 */
(function () {
  "use strict";

  const Engine = window.NovaStarEngine;
  const BoardCanvas = window.NovaStarBoardCanvas;

  const state = {
    adapters: [],
    selectedAlias: "",
    scanning: false,
    abortScan: false,
    processors: [],
    selectedProcId: null,
    activeTab: "controls",
    overlayMode: "topology", // topology | mapping | thermal | power
    editMode: "inspect", // inspect | wire | move
    activeWirePort: 1,
    snapToGrid: true,
    dragMove: null, // { cabId, offsetWx, offsetWy, previewX, previewY, w, h, moved }
    dragWire: null, // { port, visitedIds, lastCab, cursorX, cursorY }
    undoStack: [],
    selectedCabId: null,
    pollTimerId: null,
    schoolLogoDataUrl: "",
    schoolLogoName: "",
    logs: [],
  };

  // --- DOM ---
  const selAdapter = document.getElementById("selAdapter");
  const btnRefreshNics = document.getElementById("btnRefreshNics");
  const inpStartIp = document.getElementById("inpStartIp");
  const inpEndIp = document.getElementById("inpEndIp");
  const inpDirectIp = document.getElementById("inpDirectIp");
  const selDirectProto = document.getElementById("selDirectProto");
  const btnDirectConnect = document.getElementById("btnDirectConnect");
  const inpSiteName = document.getElementById("inpSiteName");
  const schoolLogoPreview = document.getElementById("schoolLogoPreview");
  const btnPickSchoolLogo = document.getElementById("btnPickSchoolLogo");
  const btnClearSchoolLogo = document.getElementById("btnClearSchoolLogo");
  const btnScanProcessors = document.getElementById("btnScanProcessors");
  const btnSimulate = document.getElementById("btnSimulate");
  const btnExportReport = document.getElementById("btnExportReport");
  const scanProgressWrap = document.getElementById("scanProgressWrap");
  const scanProgressFill = document.getElementById("scanProgressFill");

  const valFleetCount = document.getElementById("valFleetCount");
  const valScanStatus = document.getElementById("valScanStatus");
  const fleetList = document.getElementById("fleetList");
  const workbenchEmpty = document.getElementById("workbenchEmpty");
  const workbenchActive = document.getElementById("workbenchActive");

  // Workbench Header & Vitals
  const procName = document.getElementById("procName");
  const procProtoBadge = document.getElementById("procProtoBadge");
  const procStateBadge = document.getElementById("procStateBadge");
  const procMetaLine = document.getElementById("procMetaLine");
  const btnOpenWebUi = document.getElementById("btnOpenWebUi");
  const btnReadHardware = document.getElementById("btnReadHardware");
  const btnSendHardware = document.getElementById("btnSendHardware");
  const btnSaveFlash = document.getElementById("btnSaveFlash");

  // H-Series Specific DOM
  const hseriesBar = document.getElementById("hseriesBar");
  const selHScreen = document.getElementById("selHScreen");
  const hPresetBtns = document.getElementById("hPresetBtns");
  const tabBtnHSeries = document.getElementById("tabBtnHSeries");
  const btnAddHLayer = document.getElementById("btnAddHLayer");
  const hLayersList = document.getElementById("hLayersList");
  const valHSlotsSummary = document.getElementById("valHSlotsSummary");
  const hSlotsList = document.getElementById("hSlotsList");

  const vitDisplayMode = document.getElementById("vitDisplayMode");
  const vitMappingState = document.getElementById("vitMappingState");
  const vitBrightness = document.getElementById("vitBrightness");
  const vitNits = document.getElementById("vitNits");
  const vitActiveInput = document.getElementById("vitActiveInput");
  const vitInputRes = document.getElementById("vitInputRes");
  const vitOutputs = document.getElementById("vitOutputs");
  const vitCabinets = document.getElementById("vitCabinets");
  const vitTempCard = document.getElementById("vitTempCard");
  const vitTemp = document.getElementById("vitTemp");
  const vitTempSub = document.getElementById("vitTempSub");
  const vitPowerCard = document.getElementById("vitPowerCard");
  const vitPower = document.getElementById("vitPower");
  const vitVoltage = document.getElementById("vitVoltage");

  // Tab 1 Controls
  const tagDirtyState = document.getElementById("tagDirtyState");
  const btnToggleMapping = document.getElementById("btnToggleMapping");
  const rngBrightness = document.getElementById("rngBrightness");
  const valBrightnessReadout = document.getElementById("valBrightnessReadout");
  const selGamma = document.getElementById("selGamma");
  const selColorTemp = document.getElementById("selColorTemp");
  const btnSaveConfigBackup = document.getElementById("btnSaveConfigBackup");
  const btnLoadConfigBackup = document.getElementById("btnLoadConfigBackup");
  const valActivePattern = document.getElementById("valActivePattern");
  const rngGridWidth = document.getElementById("rngGridWidth");
  const rngMoveSpeed = document.getElementById("rngMoveSpeed");

  // Tab 2 Layout & Click-and-Drag Controls
  const boardCanvas = document.getElementById("boardCanvas");
  const valBoardResolution = document.getElementById("valBoardResolution");
  const cabinetInspectorBody = document.getElementById("cabinetInspectorBody");
  const wireToolOpts = document.getElementById("wireToolOpts");
  const moveToolOpts = document.getElementById("moveToolOpts");
  const selWirePort = document.getElementById("selWirePort");
  const btnClearWirePort = document.getElementById("btnClearWirePort");
  const chkSnapGrid = document.getElementById("chkSnapGrid");
  const btnAddCabinet = document.getElementById("btnAddCabinet");
  const btnDeleteCabinet = document.getElementById("btnDeleteCabinet");
  const btnUndoLayout = document.getElementById("btnUndoLayout");
  const valDragHint = document.getElementById("valDragHint");
  const inpLayCols = document.getElementById("inpLayCols");
  const inpLayRows = document.getElementById("inpLayRows");
  const inpCabW = document.getElementById("inpCabW");
  const inpCabH = document.getElementById("inpCabH");
  const selLayRouting = document.getElementById("selLayRouting");
  const btnApplyLayout = document.getElementById("btnApplyLayout");

  // Tab 3 I/O
  const valInputsSummary = document.getElementById("valInputsSummary");
  const valOutputsSummary = document.getElementById("valOutputsSummary");
  const inputsList = document.getElementById("inputsList");
  const outputsList = document.getElementById("outputsList");

  // Tab 4 Telemetry
  const chassisVitalsRow = document.getElementById("chassisVitalsRow");
  const selPollInterval = document.getElementById("selPollInterval");
  const btnRefreshTelemetry = document.getElementById("btnRefreshTelemetry");
  const valTelemetrySummary = document.getElementById("valTelemetrySummary");
  const telemetryTableBody = document.getElementById("telemetryTableBody");

  // Tab 5 Console
  const inpRawHex = document.getElementById("inpRawHex");
  const btnSendRawHex = document.getElementById("btnSendRawHex");
  const btnClearConsole = document.getElementById("btnClearConsole");
  const consoleLog = document.getElementById("consoleLog");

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

  function currentProc() {
    return state.processors.find((p) => p.id === state.selectedProcId) || null;
  }

  function addLog(type, text) {
    const ts = new Date().toLocaleTimeString();
    state.logs.push({ ts, type, text });
    if (state.logs.length > 250) state.logs.shift();
    renderConsole();
  }

  function renderConsole() {
    consoleLog.innerHTML = state.logs
      .map((l) => `<div class="log-line log-${esc(l.type)}">[${esc(l.ts)}] ${esc(l.text)}</div>`)
      .join("");
    consoleLog.scrollTop = consoleLog.scrollHeight;
  }

  // --- Adapter Discovery ---

  async function refreshAdapters(showToast = false) {
    try {
      const list = await Engine.listNetworkAdapters();
      state.adapters = list || [];
      if (!state.adapters.length) {
        selAdapter.innerHTML = `<option value="">No network adapters detected</option>`;
        state.selectedAlias = "";
      } else {
        if (!state.adapters.some((a) => a.alias === state.selectedAlias)) {
          const pref = state.adapters.find((a) => a.status === "Up" && a.ip) || state.adapters[0];
          state.selectedAlias = pref.alias;
        }
        selAdapter.innerHTML = state.adapters
          .map((a) => {
            const ipStr = a.ip ? `${a.ip}/${a.prefix}` : "No IPv4";
            const label = `${a.alias} — ${ipStr} (${a.status}${a.linkSpeed ? ` ${a.linkSpeed}` : ""})`;
            return `<option value="${esc(a.alias)}" ${a.alias === state.selectedAlias ? "selected" : ""}>${esc(label)}</option>`;
          })
          .join("");
      }
      applyAdapterSubnet();
      if (showToast) toolkit.app.toast(`Detected ${state.adapters.length} network adapter(s).`, "info");
    } catch (e) {
      toolkit.app.toast(`Adapter lookup failed: ${e.message}`, "error");
    }
  }

  function applyAdapterSubnet() {
    const nic = selectedAdapter();
    if (nic && nic.ip) {
      inpStartIp.value = nic.subnetStart;
      inpEndIp.value = nic.subnetEnd;
    }
  }

  // --- NovaStar Processor Network Discovery ---

  async function scanForNovaStar() {
    if (state.scanning) {
      state.abortScan = true;
      btnScanProcessors.disabled = true;
      btnScanProcessors.textContent = "Stopping...";
      return;
    }

    let allIps;
    try {
      allIps = Engine.expandIpRange(inpStartIp.value.trim(), inpEndIp.value.trim(), 512);
    } catch (e) {
      toolkit.app.toast(e.message, "warning", 4500);
      return;
    }

    const nic = selectedAdapter();
    state.scanning = true;
    state.abortScan = false;
    state.processors = state.processors.filter((p) => !p.simulated);
    btnScanProcessors.textContent = "Stop Scan";
    scanProgressWrap.classList.add("visible");
    scanProgressFill.style.width = "4%";
    valScanStatus.textContent = "Phase 1: UDP 3800 NovaStar broadcast discovery...";
    addLog("info", `Starting NovaStar scan on ${nic ? `${nic.alias} (${nic.ip})` : "default interface"}: ${inpStartIp.value} – ${inpEndIp.value}`);
    toolkit.app.setTabBadge("SCAN");

    const seenIps = new Set();
    const registerProcessor = (proc) => {
      if (!proc) return;
      const idx = state.processors.findIndex((p) => p.ip === proc.ip && p.port === proc.port);
      if (idx >= 0) state.processors[idx] = proc;
      else state.processors.push(proc);
      if (!state.selectedProcId) state.selectedProcId = proc.id;
      renderFleet();
      renderWorkbench();
    };

    try {
      // Phase 1: UDP 3800 Broadcast
      const udpHits = await Engine.udpBroadcastDiscover(nic?.ip || "");
      for (const hit of udpHits) {
        if (hit.ip && !seenIps.has(hit.ip)) {
          seenIps.add(hit.ip);
          addLog("rx", `UDP 3800 discovery reply from ${hit.ip}: ${hit.raw}`);
          const proc = await Engine.probeSingleProcessor(hit.ip, null, "", addLog);
          registerProcessor(proc);
        }
      }

      // Phase 2: Async Subnet TCP Scan on NovaStar ports (8001, 5200, 15200)
      const chunkSize = 32;
      for (let i = 0; i < allIps.length; i += chunkSize) {
        if (state.abortScan) break;
        const chunk = allIps.slice(i, i + chunkSize);
        const pct = Math.round(((i + chunk.length) / allIps.length) * 100);
        scanProgressFill.style.width = `${pct}%`;
        valScanStatus.textContent = `Phase 2: Probing NovaStar ports (${pct}% — ${i + chunk.length}/${allIps.length} IPs)...`;

        const candidates = await Engine.scanSubnetChunkForNovaStar(chunk);
        for (const cand of candidates) {
          if (state.abortScan) break;
          if (!cand.ip || seenIps.has(cand.ip)) continue;
          seenIps.add(cand.ip);
          const openPorts = Array.isArray(cand.openPorts) ? cand.openPorts : [cand.openPorts];
          addLog("info", `NovaStar port hit at ${cand.ip} (ports: ${openPorts.join(", ")}) — handshaking...`);
          const proc = await Engine.probeSingleProcessor(cand.ip, openPorts, cand.mac || "", addLog);
          registerProcessor(proc);
        }
      }

      valScanStatus.textContent = state.processors.length
        ? `Scan complete — ${state.processors.length} NovaStar processor(s) online`
        : "Scan complete — 0 NovaStar processors found on this subnet";
      toolkit.app.toast(
        state.processors.length
          ? `Found ${state.processors.length} NovaStar processor(s)!`
          : "No NovaStar processors responded on this range. Try Direct Connect IP or Simulate Fleet.",
        state.processors.length ? "success" : "warning",
        4000
      );
    } catch (e) {
      addLog("err", `Scan error: ${e.message}`);
      toolkit.app.toast(`Scan error: ${e.message}`, "error", 5000);
    } finally {
      state.scanning = false;
      state.abortScan = false;
      btnScanProcessors.disabled = false;
      btnScanProcessors.textContent = "Scan for NovaStar";
      scanProgressWrap.classList.remove("visible");
      toolkit.app.setTabBadge(state.processors.length ? String(state.processors.length) : "");
    }
  }

  async function directConnectIp() {
    const ip = inpDirectIp.value.trim();
    if (Engine.ipToInt(ip) === null) {
      toolkit.app.toast("Enter a valid IPv4 address (e.g. 192.168.0.10).", "warning");
      return;
    }
    const forcedProto = selDirectProto.value || "auto";
    btnDirectConnect.disabled = true;
    btnDirectConnect.textContent = "Probing...";
    addLog("info", `Direct probing NovaStar (${forcedProto}) on ${ip}...`);
    try {
      const proc = await Engine.probeSingleProcessor(ip, null, "", addLog, forcedProto);
      if (!proc) {
        toolkit.app.toast(`No NovaStar processor responded on ${ip} (checked H-Series :6000, COEX :8001, Mars/VX :5200/:15200).`, "warning", 4500);
        return;
      }
      const idx = state.processors.findIndex((p) => p.ip === proc.ip && p.port === proc.port);
      if (idx >= 0) state.processors[idx] = proc;
      else state.processors.unshift(proc);
      state.selectedProcId = proc.id;
      renderFleet();
      renderWorkbench();
      toolkit.app.toast(`Connected to ${proc.model} at ${ip}:${proc.port}!`, "success");
    } catch (e) {
      toolkit.app.toast(`Direct connect failed: ${e.message}`, "error");
    } finally {
      btnDirectConnect.disabled = false;
      btnDirectConnect.textContent = "Connect";
    }
  }

  function loadSimulatedFleet() {
    state.processors = Engine.buildSimulatedFleet();
    state.selectedProcId = state.processors[0].id;
    state.selectedCabId = state.processors[0].cabinets[0]?.id || null;
    valScanStatus.textContent = `Simulation Mode — ${state.processors.length} demo NovaStar processors loaded`;
    addLog("info", "Loaded offline demo simulator (H9 Enhanced, VX1000, MX40 Pro COEX).");
    renderFleet();
    renderWorkbench();
    toolkit.app.setTabBadge("SIM");
    toolkit.app.toast(`Loaded ${state.processors.length} offline demo processors (H9 Enhanced, VX1000, MX40 Pro).`, "info");
  }

  // --- Render Fleet Rail ---

  function renderFleet() {
    valFleetCount.textContent = `${state.processors.length} Found`;
    if (!state.processors.length) {
      fleetList.innerHTML = `
        <div class="fleet-empty">
          No NovaStar processors discovered yet.<br /><br />
          Click <strong>Scan for NovaStar</strong> (scans UDP 3800 + TCP 5200 / 15200 / 8001), enter a <strong>Direct Connect IP</strong>, or click <strong>Simulate Fleet</strong> to preview all diagnostics.
        </div>
      `;
      return;
    }

    fleetList.innerHTML = state.processors
      .map((p) => {
        const activeOut = (p.outputs || []).filter((o) => o.active).length;
        const temps = (p.cabinets || []).map((c) => c.tempC).filter((t) => t !== null && t !== undefined);
        if (p.chassis?.boardTempC !== null && p.chassis?.boardTempC !== undefined) temps.push(p.chassis.boardTempC);
        const peakTxt = temps.length ? `${Math.max(...temps).toFixed(0)}°C` : "Temp —";
        const brTxt = p.brightnessPct !== null && p.brightnessPct !== undefined ? `${p.brightnessPct}%` : "Br —";
        const resTxt = p.layout?.totalW ? `${p.layout.totalW}×${p.layout.totalH} (${activeOut}P)` : `${activeOut}P Active`;
        return `
          <div class="fleet-item ${p.id === state.selectedProcId ? "selected" : ""}" data-proc-id="${esc(p.id)}">
            <div class="fleet-item-top">
              <span class="fleet-model">${esc(p.model)}</span>
              <span class="fleet-status-dot"></span>
            </div>
            <div class="fleet-ip">${esc(p.ip)}:${p.port} • ${esc(p.protocol === "hseries" ? "H-Series" : p.protocol === "coex" ? "COEX" : "Mars/VX")}</div>
            <div class="fleet-sub">
              <span>${esc(resTxt)}</span>
              <span>${esc(brTxt)} • ${esc(peakTxt)}</span>
            </div>
          </div>
        `;
      })
      .join("");

    fleetList.querySelectorAll(".fleet-item").forEach((el) => {
      el.addEventListener("click", () => {
        state.selectedProcId = el.getAttribute("data-proc-id");
        const p = currentProc();
        state.selectedCabId = p?.cabinets?.[0]?.id || null;
        renderFleet();
        renderWorkbench();
      });
    });
  }

  // --- Render Active Processor Workbench ---

  function renderWorkbench() {
    const proc = currentProc();
    if (!proc) {
      workbenchEmpty.style.display = "block";
      workbenchActive.style.display = "none";
      return;
    }

    workbenchEmpty.style.display = "none";
    workbenchActive.style.display = "block";

    // Banner & H-Series visibility
    const isHSeries = proc.protocol === "hseries";
    procName.textContent = proc.name;
    procProtoBadge.textContent = proc.protocolLabel;
    procStateBadge.textContent = proc.simulated ? "SIMULATED" : "LIVE HARDWARE";
    procStateBadge.className = proc.simulated ? "state-badge sim" : "state-badge";
    const summaryExtra = proc.lastReadSummary ? `  •  ${proc.lastReadSummary}` : "";
    procMetaLine.textContent = `IP ${proc.ip}:${proc.port}  •  MAC ${proc.mac || "—"}  •  FW ${proc.firmware || "Not Reported"}  •  SN ${proc.serial || "—"}${summaryExtra}`;
    btnOpenWebUi.style.display = isHSeries || proc.protocol === "coex" ? "inline-flex" : "none";
    hseriesBar.style.display = isHSeries ? "flex" : "none";
    tabBtnHSeries.style.display = isHSeries ? "inline-block" : "none";
    if (!isHSeries && state.activeTab === "hseries") {
      state.activeTab = "controls";
      document.querySelectorAll("#wbTabs .wb-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-tab") === "controls"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-controls"));
    }
    if (isHSeries) {
      renderHSeriesSection(proc);
    }

    // Vitals Strip (100% honest — shows "Not Reported" when real hardware has not returned a field)
    const activeIn = (proc.inputs || []).find((i) => i.selected) || (proc.inputs || []).find((i) => i.active);
    const activeOuts = (proc.outputs || []).filter((o) => o.active);
    const cabTemps = (proc.cabinets || []).map((c) => c.tempC).filter((t) => t !== null && t !== undefined);
    const allTemps = proc.chassis?.boardTempC !== null && proc.chassis?.boardTempC !== undefined
      ? [proc.chassis.boardTempC, ...cabTemps]
      : cabTemps;
    const peakTemp = allTemps.length ? Math.max(...allTemps) : null;
    const cabVolts = (proc.cabinets || []).map((c) => c.voltage).filter((v) => v !== null && v !== undefined);
    const minVolt = cabVolts.length ? Math.min(...cabVolts) : null;
    const cabPowers = (proc.cabinets || []).map((c) => c.powerW).filter((w) => w !== null && w !== undefined);
    const totalW = cabPowers.length ? cabPowers.reduce((a, b) => a + b, 0) : null;

    vitDisplayMode.textContent = proc.testPattern && proc.testPattern !== "off"
      ? `Pattern: ${proc.testPattern.toUpperCase()}`
      : proc.displayMode
      ? proc.displayMode.toUpperCase()
      : "Not Reported";
    vitMappingState.textContent =
      proc.mappingEnabled === null || proc.mappingEnabled === undefined
        ? "Mapping: —"
        : proc.mappingEnabled
        ? "Mapping: ACTIVE (ON)"
        : "Mapping: OFF";

    const hasBr = proc.brightnessPct !== null && proc.brightnessPct !== undefined;
    vitBrightness.textContent = hasBr ? `${proc.brightnessPct}%` : "Not Reported";
    vitNits.textContent = hasBr && proc.maxNits ? `~${Math.round((proc.brightnessPct / 100) * proc.maxNits)} nits` : hasBr ? `${Math.round((proc.brightnessPct / 100) * 255)} / 255` : "—";

    vitActiveInput.textContent = activeIn ? activeIn.name : (proc.inputs || []).length ? "No Active Signal" : "Not Reported";
    vitInputRes.textContent = activeIn && activeIn.active ? `${activeIn.res} @ ${activeIn.hz}` : (proc.inputs || []).length ? "Inactive" : "—";

    vitOutputs.textContent = (proc.outputs || []).length ? `${activeOuts.length} / ${proc.outputs.length} Active` : "Not Reported";
    vitCabinets.textContent = proc.cabinets.length
      ? `${proc.cabinets.length} Cabinets (${proc.layout.totalW}×${proc.layout.totalH})`
      : "0 Cabinets Read";

    const bTemp = proc.chassis?.boardTempC;
    vitTemp.textContent =
      bTemp !== null && bTemp !== undefined && peakTemp !== null
        ? `${Number(bTemp).toFixed(1)}°C / ${peakTemp.toFixed(1)}°C`
        : peakTemp !== null
        ? `${peakTemp.toFixed(1)}°C`
        : "Not Reported";
    const fpgaTxt = proc.chassis?.fpgaTempC !== null && proc.chassis?.fpgaTempC !== undefined ? `FPGA ${Number(proc.chassis.fpgaTempC).toFixed(1)}°C` : "";
    const fanTxt = proc.chassis?.fanRpm !== null && proc.chassis?.fanRpm !== undefined ? `Fan ${proc.chassis.fanRpm} RPM` : "";
    vitTempSub.textContent = [fpgaTxt, fanTxt].filter(Boolean).join(" • ") || "No sensor telemetry reported";
    vitTempCard.className = peakTemp !== null && peakTemp >= 60 ? "vital-card crit" : peakTemp !== null && peakTemp >= 52 ? "vital-card warn" : "vital-card";

    vitPower.textContent = totalW !== null ? `${(totalW / 1000).toFixed(2)} kW` : minVolt !== null ? `${minVolt.toFixed(2)} V` : "Not Reported";
    const v5Txt = proc.chassis?.voltage5V !== null && proc.chassis?.voltage5V !== undefined ? `+5V ${Number(proc.chassis.voltage5V).toFixed(2)}V` : "";
    const minVTxt = minVolt !== null ? `Min Cab ${minVolt.toFixed(2)}V` : "";
    vitVoltage.textContent = [minVTxt, v5Txt].filter(Boolean).join(" • ") || "No power telemetry reported";
    vitPowerCard.className = minVolt !== null && minVolt < 4.75 ? "vital-card crit" : minVolt !== null && minVolt < 4.85 ? "vital-card warn" : "vital-card";

    // Tab 1: Controls, Mapping, Brightness & Test Patterns
    tagDirtyState.style.display = proc.dirty ? "inline-block" : "none";
    btnToggleMapping.textContent = proc.mappingEnabled ? "Mapping ACTIVE (Click to Stop)" : "Trigger Mapping: OFF";
    btnToggleMapping.className = proc.mappingEnabled ? "btn btn-mapping active" : "btn btn-mapping";

    document.querySelectorAll("#displayModeBtns .seg-btn").forEach((b) => {
      b.classList.toggle("active", Boolean(proc.displayMode) && b.getAttribute("data-mode") === proc.displayMode && (!proc.testPattern || proc.testPattern === "off"));
    });

    rngBrightness.value = String(hasBr ? proc.brightnessPct : 0);
    valBrightnessReadout.textContent = hasBr
      ? `${proc.brightnessPct}% (${Math.round((proc.brightnessPct / 100) * 255)} / 255)`
      : "Not Reported (Drag to set)";
    selGamma.value = String(proc.gamma || 2.8);
    selColorTemp.value = String(proc.colorTemp || 6500);

    valActivePattern.textContent = proc.testPattern
      ? (Engine.MARS_TEST_PATTERNS[proc.testPattern]?.label || proc.testPattern)
      : "Not Reported";
    document.querySelectorAll("#patternGrid .pat-tile").forEach((t) => {
      t.classList.toggle("active", Boolean(proc.testPattern) && t.getAttribute("data-pattern") === proc.testPattern);
    });

    // Tab 2: Board Layout & Inspector
    valBoardResolution.textContent = proc.layout?.totalW
      ? `Canvas: ${proc.layout.totalW} × ${proc.layout.totalH} px  •  ${proc.cabinets.length} Cabinets`
      : `Canvas: Not Reported by Hardware (0 Cabinets)`;
    inpLayCols.value = String(proc.layout?.cols || 8);
    inpLayRows.value = String(proc.layout?.rows || 4);
    inpCabW.value = String(proc.layout?.cabW || 256);
    inpCabH.value = String(proc.layout?.cabH || 256);
    selLayRouting.value = proc.layout?.routing || "row_snake_tl";
    syncDragToolbarUI(proc);
    renderBoardCanvas();
    renderCabinetInspector();

    // Tab 3: Inputs & Outputs
    renderIOLists(proc);

    // Tab 4: Power & Thermal Telemetry
    renderTelemetry(proc);
  }

  function renderHSeriesSection(proc) {
    const screens = proc.screens || [];
    const activeScr = screens.find((s) => s.id === proc.activeScreenId) || screens[0];

    if (!screens.length) {
      selHScreen.innerHTML = `<option value="0">Screen 1 (Default — No screen list reported)</option>`;
    } else {
      selHScreen.innerHTML = screens
        .map(
          (s) =>
            `<option value="${s.id}" ${s.id === proc.activeScreenId ? "selected" : ""}>${esc(s.name)}${s.layout?.totalW ? ` (${s.layout.totalW}×${s.layout.totalH})` : ""}</option>`
        )
        .join("");
    }

    const curPresetId = activeScr?.activePresetId ?? null;
    const presetList = (proc.presets || []).length
      ? proc.presets
      : [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, name: `Preset ${n}` }));
    hPresetBtns.innerHTML = presetList
      .map(
        (pr) =>
          `<button class="preset-btn ${pr.id === curPresetId ? "active" : ""}" data-h-preset="${pr.id}">P${pr.id}${pr.name !== `Preset ${pr.id}` ? `: ${esc(pr.name)}` : ""}</button>`
      )
      .join("");

    hPresetBtns.querySelectorAll("[data-h-preset]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pid = Number(btn.getAttribute("data-h-preset"));
        await Engine.recallHSeriesPreset(proc, pid, addLog);
        renderWorkbench();
        toolkit.app.toast(`Sent Preset #${pid} recall command (W0201).`, "success", 2200);
      });
    });

    // Layers List
    const layers = activeScr?.layers || [];
    if (!layers.length) {
      hLayersList.innerHTML = `<div class="fleet-empty">No active layers reported by hardware yet. Click <strong>+ Add Layer</strong> to send a new layer, or check the <strong>Protocol Console</strong>.</div>`;
    } else {
      hLayersList.innerHTML = layers
        .map((l) => {
          const inputOpts = (proc.inputs || []).length
            ? proc.inputs
                .map((inp) => `<option value="${esc(inp.id)}" ${inp.id === l.inputId ? "selected" : ""}>${esc(inp.name)}${inp.active ? " ●" : " (Off)"}</option>`)
                .join("")
            : `<option value="">Input #1</option>`;
          return `
            <div class="layer-card" data-layer-id="${l.id}">
              <div class="layer-head">
                <span class="layer-title">${esc(l.name)} (Z${l.zOrder})</span>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-primary" style="height:26px;font-size:11px;" data-layer-apply="${l.id}">Apply</button>
                  <button class="btn" style="height:26px;font-size:11px;color:#fca5a5;" data-layer-del="${l.id}">Close</button>
                </div>
              </div>
              <div class="layer-grid">
                <div class="field">
                  <label>Input Source</label>
                  <select class="select" data-lfield="inputId">${inputOpts}</select>
                </div>
                <div class="field">
                  <label>X (px)</label>
                  <input type="number" class="input mono-input" data-lfield="x" value="${l.x}" />
                </div>
                <div class="field">
                  <label>Y (px)</label>
                  <input type="number" class="input mono-input" data-lfield="y" value="${l.y}" />
                </div>
                <div class="field">
                  <label>Width</label>
                  <input type="number" class="input mono-input" data-lfield="w" value="${l.w}" />
                </div>
                <div class="field">
                  <label>Height</label>
                  <input type="number" class="input mono-input" data-lfield="h" value="${l.h}" />
                </div>
              </div>
            </div>
          `;
        })
        .join("");

      hLayersList.querySelectorAll("[data-layer-apply]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const lid = Number(btn.getAttribute("data-layer-apply"));
          const card = btn.closest(".layer-card");
          const updates = {
            inputId: card.querySelector('[data-lfield="inputId"]').value,
            x: Number(card.querySelector('[data-lfield="x"]').value) || 0,
            y: Number(card.querySelector('[data-lfield="y"]').value) || 0,
            w: Math.max(64, Number(card.querySelector('[data-lfield="w"]').value) || 640),
            h: Math.max(64, Number(card.querySelector('[data-lfield="h"]').value) || 360),
          };
          await Engine.updateHSeriesLayer(proc, lid, updates, addLog);
          renderWorkbench();
          toolkit.app.toast(`Sent H-Series Layer #${lid} update.`, "success", 2000);
        });
      });

      hLayersList.querySelectorAll("[data-layer-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const lid = Number(btn.getAttribute("data-layer-del"));
          await Engine.removeHSeriesLayer(proc, lid, addLog);
          renderWorkbench();
          toolkit.app.toast(`Sent Close Layer #${lid}.`, "info", 1800);
        });
      });
    }

    // Modular Card Slots List
    const slots = proc.slots || [];
    if (!slots.length) {
      valHSlotsSummary.textContent = "Not Reported by Hardware";
      hSlotsList.innerHTML = `<div class="fleet-empty">No modular card slot data returned by this processor. Use <strong>Open Web UI</strong> to view H-Series slots or check OpenAPI/UDP 6000 settings.</div>`;
    } else {
      const totalSlotW = slots.filter((s) => !s.slot.startsWith("PSU")).reduce((a, s) => a + (s.powerW || 0), 0);
      valHSlotsSummary.textContent = `${slots.length} Modules Installed • Chassis ~${totalSlotW}W`;
      hSlotsList.innerHTML = slots
        .map((s) => {
          const bCls = s.slot.startsWith("PSU") ? "psu" : s.slot.startsWith("OUT") ? "out" : "";
          const hasT = s.tempC !== null && s.tempC !== undefined;
          const tCls = hasT && s.tempC >= 55 ? "temp-hot" : hasT && s.tempC >= 48 ? "temp-warn" : "temp-ok";
          return `
            <div class="slot-row">
              <span class="slot-badge ${bCls}">${esc(s.slot)}</span>
              <div class="io-left">
                <span class="io-name">${esc(s.card)}</span>
                <span class="io-detail">${esc(s.role)}${s.activePorts ? ` • ${esc(s.activePorts)}` : ""}</span>
              </div>
              <div class="slot-metrics">
                <div class="${tCls}">${hasT ? `${Number(s.tempC).toFixed(1)}°C` : "—"}</div>
                <div>${s.powerW !== null && s.powerW !== undefined ? `${s.powerW} W • ` : ""}${esc(s.status || "—")}</div>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  function syncDragToolbarUI(proc) {
    wireToolOpts.style.display = state.editMode === "wire" ? "flex" : "none";
    moveToolOpts.style.display = state.editMode === "move" ? "flex" : "none";
    btnUndoLayout.disabled = state.undoStack.length === 0;
    boardCanvas.style.cursor =
      state.editMode === "move" ? "grab" : state.editMode === "wire" ? "crosshair" : "pointer";

    const portCount = (proc?.outputs || []).length || 10;
    if (state.activeWirePort > portCount) state.activeWirePort = 1;
    selWirePort.innerHTML = Array.from({ length: portCount }, (_, idx) => {
      const p = idx + 1;
      const out = (proc?.outputs || []).find((o) => o.port === p);
      const loadTxt = out && out.active ? ` (${out.cabinets}c • ${out.loadPct}%)` : " (Empty)";
      return `<option value="${p}" ${p === state.activeWirePort ? "selected" : ""}>Port ${p}${loadTxt}</option>`;
    }).join("");

    if (state.editMode === "wire") {
      valDragHint.innerHTML = `<strong>Drag-Wire Mode (Port ${state.activeWirePort}):</strong> Click and drag across cabinets in exact physical cable order (C1 → C2 → C3…). Dragging starts a fresh chain on Port ${state.activeWirePort}.`;
    } else if (state.editMode === "move") {
      valDragHint.innerHTML = `<strong>Drag-Move Mode:</strong> Click and drag any cabinet to rearrange the wall, make cutouts, or stagger rows. Use <strong>+ Add Cabinet</strong> / <strong>Remove Selected</strong> to customize the shape.`;
    } else {
      valDragHint.innerHTML = `Click any cabinet to inspect its port, pixel coordinates, temperature, and voltage. Switch to <strong>Drag-Wire Ports</strong> or <strong>Drag-Move Cabinets</strong> above for custom click-and-drag editing.`;
    }
  }

  function pushLayoutUndoSnapshot(proc) {
    if (!proc) return;
    const snap = JSON.stringify({
      procId: proc.id,
      screenId: proc.activeScreenId ?? null,
      layout: proc.layout,
      cabinets: proc.cabinets,
    });
    state.undoStack.push(snap);
    if (state.undoStack.length > 25) state.undoStack.shift();
    btnUndoLayout.disabled = false;
  }

  function recalculateTopologyFromCabinets(proc) {
    if (!proc) return;
    const cabW = proc.layout?.cabW || 256;
    const cabH = proc.layout?.cabH || 256;

    // Re-index cardIndex per port cleanly and compute canvas bounds
    const byPort = new Map();
    let maxRight = cabW;
    let maxBottom = cabH;
    let maxCol = 0;
    let maxRow = 0;

    proc.cabinets.forEach((c) => {
      c.x = Math.max(0, Math.round(c.x || 0));
      c.y = Math.max(0, Math.round(c.y || 0));
      c.col = Math.max(0, Math.round(c.x / cabW));
      c.row = Math.max(0, Math.round(c.y / cabH));
      maxRight = Math.max(maxRight, c.x + (c.w || cabW));
      maxBottom = Math.max(maxBottom, c.y + (c.h || cabH));
      maxCol = Math.max(maxCol, c.col);
      maxRow = Math.max(maxRow, c.row);

      if (c.port > 0) {
        if (!byPort.has(c.port)) byPort.set(c.port, []);
        byPort.get(c.port).push(c);
      } else {
        c.cardIndex = 0;
      }
    });

    byPort.forEach((list, portNum) => {
      list.sort((a, b) => (a.cardIndex || 999) - (b.cardIndex || 999));
      list.forEach((c, idx) => {
        c.cardIndex = idx + 1;
        c.id = `P${portNum}-C${idx + 1}`;
      });
    });

    let unwiredIdx = 1;
    proc.cabinets.forEach((c) => {
      if (!c.port || c.port <= 0) {
        c.id = `UNW-${unwiredIdx++}`;
      }
    });

    proc.layout.totalW = maxRight;
    proc.layout.totalH = maxBottom;
    proc.layout.cols = Math.max(1, maxCol + 1);
    proc.layout.rows = Math.max(1, maxRow + 1);

    const totalPorts = (proc.outputs || []).length || 10;
    proc.outputs = Array.from({ length: totalPorts }, (_, idx) => {
      const p = idx + 1;
      const portCabs = proc.cabinets.filter((c) => c.port === p);
      const pixels = portCabs.reduce((acc, c) => acc + (c.w || cabW) * (c.h || cabH), 0);
      return {
        port: p,
        name: `Ethernet Port ${p}`,
        type: "RJ45 1G",
        active: portCabs.length > 0,
        cabinets: portCabs.length,
        pixels,
        maxPixels: 650000,
        loadPct: Math.round((pixels / 650000) * 100),
        backupOf: null,
      };
    });

    // Keep active H-Series screen object synced
    if (proc.protocol === "hseries" && Array.isArray(proc.screens)) {
      const scr = proc.screens.find((s) => s.id === proc.activeScreenId);
      if (scr) {
        scr.layout = proc.layout;
        scr.cabinets = proc.cabinets;
        scr.outputs = proc.outputs;
      }
    }

    proc.dirty = true;
  }

  function renderBoardCanvas() {
    const proc = currentProc();
    if (!proc) return;
    BoardCanvas.drawBoard(boardCanvas, proc, {
      overlay: state.overlayMode,
      editMode: state.editMode,
      activeWirePort: state.activeWirePort,
      selectedCabId: state.selectedCabId,
      dragMove: state.dragMove,
      dragWire: state.dragWire,
    });
  }

  function renderCabinetInspector() {
    const proc = currentProc();
    const cab = proc?.cabinets?.find((c) => c.id === state.selectedCabId);
    if (!cab) {
      cabinetInspectorBody.innerHTML = proc?.cabinets?.length
        ? "Click any cabinet on the board layout to inspect its Ethernet port, pixel coordinates, temperature, voltage, and link status."
        : "No cabinets read from hardware yet. Click <strong>Read from Hardware</strong>, check the <strong>Protocol Console</strong>, or use the Layout Editor / <strong>+ Add Cabinet</strong> to build a layout.";
      return;
    }
    const hasT = cab.tempC !== null && cab.tempC !== undefined;
    const hasV = cab.voltage !== null && cab.voltage !== undefined;
    const hasW = cab.powerW !== null && cab.powerW !== undefined;
    const tempStr = hasT ? `${Number(cab.tempC).toFixed(1)}°C / ${((Number(cab.tempC) * 9) / 5 + 32).toFixed(1)}°F` : "Not Reported";
    const tCls = !hasT ? "" : cab.tempC >= 58 ? "temp-hot" : cab.tempC >= 50 ? "temp-warn" : "temp-ok";
    const vCls = !hasV ? "" : cab.voltage < 4.75 ? "temp-hot" : "temp-ok";

    cabinetInspectorBody.innerHTML = `
      <div class="insp-kv"><span>Cabinet ID</span><span>${esc(cab.id)}</span></div>
      <div class="insp-kv"><span>Ethernet Port</span><span>${cab.port > 0 ? `Port ${cab.port} (Card #${cab.cardIndex})` : "Unwired"}</span></div>
      <div class="insp-kv"><span>Grid Position</span><span>Col ${cab.col + 1}, Row ${cab.row + 1}</span></div>
      <div class="insp-kv"><span>Pixel Origin (X, Y)</span><span>(${cab.x}, ${cab.y})</span></div>
      <div class="insp-kv"><span>Resolution</span><span>${cab.w} × ${cab.h} px</span></div>
      <div class="insp-kv"><span>Temperature</span><span class="${tCls}">${tempStr}</span></div>
      <div class="insp-kv"><span>Supply Voltage</span><span class="${vCls}">${hasV ? `${Number(cab.voltage).toFixed(2)} V` : "Not Reported"}</span></div>
      <div class="insp-kv"><span>Est. Power Draw</span><span>${hasW ? `${cab.powerW} W` : "Not Reported"}</span></div>
      <div class="insp-kv"><span>Bit Error Rate</span><span>${esc(cab.ber || "—")}</span></div>
      <div class="insp-kv"><span>Card Firmware</span><span>${esc(cab.firmware || "—")}</span></div>
    `;
  }

  function renderIOLists(proc) {
    const ins = proc.inputs || [];
    const outs = proc.outputs || [];
    const activeInCnt = ins.filter((i) => i.active).length;
    const activeOutCnt = outs.filter((o) => o.active).length;
    valInputsSummary.textContent = ins.length ? `${activeInCnt} Active • ${ins.length - activeInCnt} Inactive` : "Not Reported";
    valOutputsSummary.textContent = outs.length ? `${activeOutCnt} Active • ${outs.length - activeOutCnt} Inactive` : "Not Reported";

    if (!ins.length) {
      inputsList.innerHTML = `<div class="fleet-empty">No video input connector status was returned by this processor. Check the <strong>Protocol Console</strong> for raw hardware replies.</div>`;
    } else {
      inputsList.innerHTML = ins
        .map(
          (inp) => `
          <div class="io-row ${inp.active ? "active" : "inactive"} ${inp.selected ? "selected-src" : ""}">
            <div class="io-left">
              <span class="io-name">${esc(inp.name)} ${inp.selected ? "• CURRENT" : ""}</span>
              <span class="io-detail">${esc(inp.type)} • ${inp.active ? `${esc(inp.res)} @ ${esc(inp.hz)} (${esc(inp.depth)} ${esc(inp.hdr)})` : "No Video Signal"}</span>
            </div>
            <div class="io-right">
              <span class="status-chip ${inp.active ? "on" : "off"}">${inp.active ? "ACTIVE" : "INACTIVE"}</span>
              ${
                !inp.selected
                  ? `<button class="btn" style="height:26px;font-size:11px;" data-select-input="${esc(inp.id)}">Select</button>`
                  : ""
              }
            </div>
          </div>
        `
        )
        .join("");

      inputsList.querySelectorAll("[data-select-input]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-select-input");
          await Engine.selectInputSource(proc, id, addLog);
          renderWorkbench();
          toolkit.app.toast(`Sent input switch command.`, "success", 2000);
        });
      });
    }

    if (!outs.length) {
      outputsList.innerHTML = `<div class="fleet-empty">No Ethernet output port data was returned by this processor.</div>`;
    } else {
      outputsList.innerHTML = outs
        .map((o) => {
          const barCls = o.loadPct > 100 ? "over" : o.loadPct >= 85 ? "high" : "";
          return `
            <div class="io-row ${o.active ? "active" : "inactive"}">
              <div class="io-left">
                <span class="io-name">${esc(o.name)}</span>
                <span class="io-detail">${o.active ? `${o.cabinets} cabinet(s) • ${o.pixels.toLocaleString()} px (${o.loadPct}% of 650k max)` : "Inactive / 0 Cabinets Read"}</span>
              </div>
              <div class="io-right">
                ${
                  o.active
                    ? `<div class="load-bar"><div class="load-bar-fill ${barCls}" style="width:${Math.min(100, o.loadPct)}%"></div></div>`
                    : ""
                }
                <span class="status-chip ${o.active ? "on" : "off"}">${o.active ? "ACTIVE" : "INACTIVE"}</span>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  function renderTelemetry(proc) {
    const c = proc.chassis || {};
    const cabPowers = (proc.cabinets || []).map((x) => x.powerW).filter((w) => w !== null && w !== undefined);
    const totalW = cabPowers.length ? cabPowers.reduce((a, b) => a + b, 0) : null;
    const fmtC = (v) => (v !== null && v !== undefined ? `${Number(v).toFixed(1)}°C / ${(Number(v) * 9 / 5 + 32).toFixed(0)}°F` : "Not Reported");
    const fmtV = (v) => (v !== null && v !== undefined ? `${Number(v).toFixed(2)}V` : "—");

    chassisVitalsRow.innerHTML = `
      <div class="chassis-chip"><span>Mainboard Temp</span><strong>${fmtC(c.boardTempC)}</strong></div>
      <div class="chassis-chip"><span>FPGA Temp</span><strong>${c.fpgaTempC !== null && c.fpgaTempC !== undefined ? `${Number(c.fpgaTempC).toFixed(1)}°C` : "Not Reported"}</strong></div>
      <div class="chassis-chip"><span>+5V / +12V Rails</span><strong>${fmtV(c.voltage5V)} / ${fmtV(c.voltage12V)}</strong></div>
      <div class="chassis-chip"><span>Cooling Fan</span><strong>${c.fanRpm !== null && c.fanRpm !== undefined ? `${c.fanRpm} RPM` : "Not Reported"}</strong></div>
      <div class="chassis-chip"><span>Wall Power Est.</span><strong>${totalW !== null ? `${(totalW / 1000).toFixed(2)} kW (${(totalW / 208).toFixed(1)}A @208V)` : "Not Reported"}</strong></div>
      <div class="chassis-chip"><span>Redundancy</span><strong>${esc(c.redundancy || "Not Reported")}</strong></div>
    `;

    const cabs = proc.cabinets || [];
    if (!cabs.length) {
      valTelemetrySummary.textContent = "No Receiving Card Telemetry Read";
      valTelemetrySummary.style.color = "#9aa2b1";
      telemetryTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--muted);">No receiving card thermal or voltage readings were returned by this processor. Check the <strong>Protocol Console</strong> tab to see raw hardware responses.</td></tr>`;
      return;
    }

    const alerts = cabs.filter((x) => x.status === "Alert" || x.status === "Warning").length;
    valTelemetrySummary.textContent = alerts
      ? `${alerts} Alert / Warning Cabinet(s)`
      : `${cabs.length} Receiving Card(s) Read`;
    valTelemetrySummary.style.color = alerts ? "#ffb000" : "#22e564";

    telemetryTableBody.innerHTML = cabs
      .map((cab) => {
        const hasT = cab.tempC !== null && cab.tempC !== undefined;
        const hasV = cab.voltage !== null && cab.voltage !== undefined;
        const hasW = cab.powerW !== null && cab.powerW !== undefined;
        const tCls = !hasT ? "" : cab.tempC >= 58 ? "temp-hot" : cab.tempC >= 50 ? "temp-warn" : "temp-ok";
        const vCls = !hasV ? "" : cab.voltage < 4.75 || cab.voltage > 5.3 ? "temp-hot" : cab.voltage < 4.85 ? "temp-warn" : "temp-ok";
        const stCls = cab.status === "Alert" ? "temp-hot" : cab.status === "Warning" ? "temp-warn" : "temp-ok";
        return `
          <tr>
            <td><strong>${esc(cab.id)}</strong></td>
            <td>C${cab.col + 1}, R${cab.row + 1}</td>
            <td class="${tCls}">${hasT ? `${Number(cab.tempC).toFixed(1)}°C (${((Number(cab.tempC) * 9) / 5 + 32).toFixed(0)}°F)` : "—"}</td>
            <td class="${vCls}">${hasV ? `${Number(cab.voltage).toFixed(2)} V` : "—"}</td>
            <td>${hasW ? `${cab.powerW} W` : "—"}</td>
            <td>${esc(cab.ber || "—")}</td>
            <td class="${stCls}">${esc(cab.status || "—")}</td>
          </tr>
        `;
      })
      .join("");
  }

  // --- School / Venue Logo & 4K JPG Export ---

  function mimeFromPath(filePath) {
    const l = String(filePath || "").toLowerCase();
    if (l.endsWith(".png")) return "image/png";
    if (l.endsWith(".webp")) return "image/webp";
    if (l.endsWith(".svg")) return "image/svg+xml";
    return "image/jpeg";
  }

  function updateLogoUI() {
    if (state.schoolLogoDataUrl) {
      schoolLogoPreview.src = state.schoolLogoDataUrl;
      schoolLogoPreview.style.display = "block";
      btnClearSchoolLogo.style.display = "inline-flex";
      btnPickSchoolLogo.textContent = state.schoolLogoName ? `Change (${state.schoolLogoName.slice(0, 12)})` : "Change Logo";
    } else {
      schoolLogoPreview.src = "";
      schoolLogoPreview.style.display = "none";
      btnClearSchoolLogo.style.display = "none";
      btnPickSchoolLogo.textContent = "Add Logo";
    }
  }

  async function pickSchoolLogo() {
    try {
      const res = await toolkit.files.openFileDialog({
        title: "Select School / Venue Logo Image",
        filters: ["Image Files (*.png;*.jpg;*.jpeg;*.webp;*.svg)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;
      const data = await toolkit.files.readBase64(res.path);
      state.schoolLogoDataUrl = `data:${mimeFromPath(res.path)};base64,${data.base64}`;
      state.schoolLogoName = res.path.split(/[\\/]/).pop() || "logo";
      updateLogoUI();
      toolkit.app.toast(`Added venue logo: ${state.schoolLogoName}`, "success");
    } catch (e) {
      toolkit.app.toast(`Could not load logo: ${e.message}`, "error");
    }
  }

  async function export4kReport() {
    const proc = currentProc();
    if (!proc) {
      toolkit.app.toast("Select a NovaStar processor first before exporting.", "warning");
      return;
    }
    const siteName = inpSiteName.value.trim();
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const safe = (siteName || proc.model).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

    try {
      const res = await toolkit.files.saveFileDialog({
        defaultName: `formetco-novastar-4k-${safe}-${stamp}.jpg`,
        filters: ["JPEG Image (*.jpg;*.jpeg)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;
      const outPath = /\.(jpe?g)$/i.test(res.path) ? res.path : `${res.path}.jpg`;
      const jpgB64 = await window.NovaStarReportExporter.renderJpegBase64({
        moduleVersion: window.toolkit?.manifest?.version || "1.0.0",
        siteName,
        schoolLogoDataUrl: state.schoolLogoDataUrl,
        timestamp: now.toLocaleString(),
        overlayMode: state.overlayMode,
        proc,
      });
      await toolkit.files.writeBase64(outPath, jpgB64);
      toolkit.app.toast(`Exported 4K (3840x2160) NovaStar report to ${outPath}`, "success");
    } catch (e) {
      toolkit.app.toast(`Export failed: ${e.message}`, "error", 5000);
    }
  }

  // --- Config Backup Export / Import ---

  async function exportConfigBackup() {
    const proc = currentProc();
    if (!proc) return;
    try {
      const safe = proc.model.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const res = await toolkit.files.saveFileDialog({
        defaultName: `novastar-backup-${safe}.json`,
        filters: ["NovaStar Config JSON (*.json)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;
      const payload = {
        exportedAt: new Date().toISOString(),
        model: proc.model,
        brightnessPct: proc.brightnessPct,
        gamma: proc.gamma,
        colorTemp: proc.colorTemp,
        layout: proc.layout,
        cabinets: proc.cabinets,
      };
      await toolkit.files.writeText(res.path, JSON.stringify(payload, null, 2));
      toolkit.app.toast(`Saved hardware config backup to ${res.path}`, "success");
    } catch (e) {
      toolkit.app.toast(`Backup failed: ${e.message}`, "error");
    }
  }

  async function loadConfigBackup() {
    const proc = currentProc();
    if (!proc) return;
    try {
      const res = await toolkit.files.openFileDialog({
        title: "Load NovaStar Config Backup (.json)",
        filters: ["NovaStar Config JSON (*.json)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;
      const txt = await toolkit.files.readText(res.path);
      const data = JSON.parse(txt.content);
      if (data.brightnessPct !== undefined) proc.brightnessPct = Number(data.brightnessPct);
      if (data.gamma !== undefined) proc.gamma = Number(data.gamma);
      if (data.colorTemp !== undefined) proc.colorTemp = Number(data.colorTemp);
      if (data.layout && Array.isArray(data.cabinets)) {
        proc.layout = data.layout;
        proc.cabinets = data.cabinets;
      }
      proc.dirty = true;
      renderWorkbench();
      toolkit.app.toast("Backup loaded — click 'Send to Hardware' to push it to the processor.", "info", 4500);
    } catch (e) {
      toolkit.app.toast(`Could not load backup: ${e.message}`, "error");
    }
  }

  // --- Wire Events ---

  function bindEvents() {
    btnRefreshNics.addEventListener("click", () => refreshAdapters(true));
    selAdapter.addEventListener("change", () => {
      state.selectedAlias = selAdapter.value;
      applyAdapterSubnet();
    });

    btnScanProcessors.addEventListener("click", scanForNovaStar);
    btnDirectConnect.addEventListener("click", directConnectIp);
    inpDirectIp.addEventListener("keydown", (e) => { if (e.key === "Enter") directConnectIp(); });
    btnSimulate.addEventListener("click", loadSimulatedFleet);
    btnExportReport.addEventListener("click", export4kReport);

    btnPickSchoolLogo.addEventListener("click", pickSchoolLogo);
    btnClearSchoolLogo.addEventListener("click", () => {
      state.schoolLogoDataUrl = "";
      state.schoolLogoName = "";
      updateLogoUI();
    });

    // Workbench Tabs
    document.querySelectorAll("#wbTabs .wb-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const id = tab.getAttribute("data-tab");
        state.activeTab = id;
        document.querySelectorAll("#wbTabs .wb-tab").forEach((t) => t.classList.toggle("active", t === tab));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${id}`));
        if (id === "layout") setTimeout(renderBoardCanvas, 20);
      });
    });

    // Open Web UI & H-Series Screen / Add Layer
    btnOpenWebUi.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      try {
        await toolkit.shell.launch(`http://${proc.ip}`);
      } catch (e) {
        toolkit.app.toast(`Could not open browser: ${e.message}`, "error");
      }
    });

    selHScreen.addEventListener("change", () => {
      const proc = currentProc();
      if (!proc || proc.protocol !== "hseries") return;
      Engine.selectHSeriesScreen(proc, Number(selHScreen.value));
      state.selectedCabId = proc.cabinets?.[0]?.id || null;
      renderFleet();
      renderWorkbench();
    });

    btnAddHLayer.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc || proc.protocol !== "hseries") return;
      const activeInp = (proc.inputs || []).find((i) => i.active) || proc.inputs[0];
      await Engine.addHSeriesLayer(
        proc,
        { inputId: activeInp?.id, x: 120, y: 80, w: Math.min(1280, proc.layout.totalW), h: Math.min(720, proc.layout.totalH) },
        addLog
      );
      renderWorkbench();
      toolkit.app.toast("Added new PIP layer to active H-Series screen.", "success", 2000);
    });

    // Read From Hardware / Send To Hardware / Save to Flash
    btnReadHardware.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      btnReadHardware.disabled = true;
      try {
        await Engine.readFromHardware(proc, addLog);
        renderFleet();
        renderWorkbench();
        toolkit.app.toast(`Read live state & telemetry from ${proc.model}.`, "success");
      } catch (e) {
        toolkit.app.toast(`Read from hardware failed: ${e.message}`, "error", 5000);
      } finally {
        btnReadHardware.disabled = false;
      }
    });

    btnSendHardware.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      btnSendHardware.disabled = true;
      try {
        await Engine.sendToHardware(proc, addLog);
        renderFleet();
        renderWorkbench();
        toolkit.app.toast(`Sent configuration & board layout to ${proc.model}!`, "success");
      } catch (e) {
        toolkit.app.toast(`Send to hardware failed: ${e.message}`, "error", 5000);
      } finally {
        btnSendHardware.disabled = false;
      }
    });

    btnSaveFlash.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      try {
        await Engine.saveToFlash(proc, addLog);
        toolkit.app.toast(`Saved configuration to ${proc.model} hardware flash.`, "success");
      } catch (e) {
        toolkit.app.toast(`Save to flash failed: ${e.message}`, "error");
      }
    });

    // Tab 1: Mapping, Display Mode, Brightness, Patterns
    btnToggleMapping.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      try {
        await Engine.setMapping(proc, !proc.mappingEnabled, addLog);
        renderWorkbench();
        toolkit.app.toast(
          proc.mappingEnabled ? "Cabinet Mapping triggered ON — port & card IDs shown on wall." : "Cabinet Mapping turned OFF.",
          proc.mappingEnabled ? "warning" : "info"
        );
      } catch (e) {
        toolkit.app.toast(`Mapping command failed: ${e.message}`, "error");
      }
    });

    document.querySelectorAll("#displayModeBtns .seg-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const proc = currentProc();
        if (!proc) return;
        const mode = btn.getAttribute("data-mode");
        await Engine.setDisplayMode(proc, mode, addLog);
        renderWorkbench();
      });
    });

    rngBrightness.addEventListener("input", () => {
      const proc = currentProc();
      if (!proc) return;
      proc.brightnessPct = Number(rngBrightness.value);
      proc.dirty = true;
      valBrightnessReadout.textContent = `${proc.brightnessPct}% (${Math.round((proc.brightnessPct / 100) * 255)} / 255)`;
      vitBrightness.textContent = `${proc.brightnessPct}%`;
      tagDirtyState.style.display = "inline-block";
    });

    rngBrightness.addEventListener("change", async () => {
      const proc = currentProc();
      if (!proc) return;
      await Engine.setBrightness(proc, proc.brightnessPct, addLog);
      renderFleet();
      renderWorkbench();
    });

    document.querySelectorAll("#brightnessPresets .chip").forEach((chip) => {
      chip.addEventListener("click", async () => {
        const proc = currentProc();
        if (!proc) return;
        const val = Number(chip.getAttribute("data-br"));
        await Engine.setBrightness(proc, val, addLog);
        renderFleet();
        renderWorkbench();
      });
    });

    selGamma.addEventListener("change", () => {
      const proc = currentProc();
      if (!proc) return;
      proc.gamma = Number(selGamma.value);
      proc.dirty = true;
      renderWorkbench();
    });

    selColorTemp.addEventListener("change", () => {
      const proc = currentProc();
      if (!proc) return;
      proc.colorTemp = Number(selColorTemp.value);
      proc.dirty = true;
      renderWorkbench();
    });

    document.querySelectorAll("#patternGrid .pat-tile").forEach((tile) => {
      tile.addEventListener("click", async () => {
        const proc = currentProc();
        if (!proc) return;
        const pat = tile.getAttribute("data-pattern");
        await Engine.setTestPattern(
          proc,
          pat,
          { gridWidth: Number(rngGridWidth.value), moveSpeed: Number(rngMoveSpeed.value) },
          addLog
        );
        renderWorkbench();
      });
    });

    btnSaveConfigBackup.addEventListener("click", exportConfigBackup);
    btnLoadConfigBackup.addEventListener("click", loadConfigBackup);

    // Tab 2: Overlay modes, Click & Drag Edit Tools, Canvas Drag Handlers, Layout editor
    document.querySelectorAll("#overlayModeBtns .ov-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.overlayMode = btn.getAttribute("data-ov");
        document.querySelectorAll("#overlayModeBtns .ov-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderBoardCanvas();
      });
    });

    document.querySelectorAll("#editModeBtns .tool-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.editMode = btn.getAttribute("data-edit") || "inspect";
        state.dragMove = null;
        state.dragWire = null;
        document.querySelectorAll("#editModeBtns .tool-btn").forEach((b) => b.classList.toggle("active", b === btn));
        syncDragToolbarUI(currentProc());
        renderBoardCanvas();
      });
    });

    selWirePort.addEventListener("change", () => {
      state.activeWirePort = Number(selWirePort.value) || 1;
      syncDragToolbarUI(currentProc());
      renderBoardCanvas();
    });

    chkSnapGrid.addEventListener("change", () => {
      state.snapToGrid = chkSnapGrid.checked;
    });

    btnClearWirePort.addEventListener("click", () => {
      const proc = currentProc();
      if (!proc) return;
      pushLayoutUndoSnapshot(proc);
      proc.cabinets.forEach((c) => {
        if (c.port === state.activeWirePort) {
          c.port = 0;
          c.cardIndex = 0;
        }
      });
      recalculateTopologyFromCabinets(proc);
      renderFleet();
      renderWorkbench();
      toolkit.app.toast(`Cleared wiring on Ethernet Port ${state.activeWirePort}.`, "info", 2000);
    });

    btnAddCabinet.addEventListener("click", () => {
      const proc = currentProc();
      if (!proc) return;
      pushLayoutUndoSnapshot(proc);
      const cabW = proc.layout?.cabW || 256;
      const cabH = proc.layout?.cabH || 256;
      // Place in first open grid slot
      const occupied = new Set(proc.cabinets.map((c) => `${Math.round(c.x / cabW)},${Math.round(c.y / cabH)}`));
      let nx = 0;
      let ny = 0;
      let placed = false;
      for (let r = 0; r <= proc.layout.rows && !placed; r++) {
        for (let c = 0; c <= proc.layout.cols && !placed; c++) {
          if (!occupied.has(`${c},${r}`)) {
            nx = c * cabW;
            ny = r * cabH;
            placed = true;
          }
        }
      }
      const newCab = {
        id: `NEW-${Date.now()}`,
        port: state.activeWirePort || 1,
        cardIndex: 999,
        col: Math.round(nx / cabW),
        row: Math.round(ny / cabH),
        x: nx,
        y: ny,
        w: cabW,
        h: cabH,
        tempC: null,
        voltage: null,
        powerW: null,
        ber: "",
        status: "Unpolled",
        firmware: "",
      };
      proc.cabinets.push(newCab);
      recalculateTopologyFromCabinets(proc);
      state.selectedCabId = newCab.id;
      renderFleet();
      renderWorkbench();
      toolkit.app.toast(`Added cabinet at (${nx}, ${ny}) — drag it into position.`, "success", 2200);
    });

    btnDeleteCabinet.addEventListener("click", () => {
      const proc = currentProc();
      if (!proc || !state.selectedCabId) {
        toolkit.app.toast("Select a cabinet on the board first to remove it.", "warning");
        return;
      }
      pushLayoutUndoSnapshot(proc);
      proc.cabinets = proc.cabinets.filter((c) => c.id !== state.selectedCabId);
      state.selectedCabId = proc.cabinets[0]?.id || null;
      recalculateTopologyFromCabinets(proc);
      renderFleet();
      renderWorkbench();
      toolkit.app.toast("Removed cabinet from custom layout.", "info", 1800);
    });

    btnUndoLayout.addEventListener("click", () => {
      const proc = currentProc();
      if (!proc || !state.undoStack.length) return;
      const last = JSON.parse(state.undoStack.pop());
      if (last.procId === proc.id) {
        proc.layout = last.layout;
        proc.cabinets = last.cabinets;
        recalculateTopologyFromCabinets(proc);
        renderFleet();
        renderWorkbench();
        toolkit.app.toast("Undid last board layout change.", "info", 1600);
      }
    });

    // Mouse Click & Drag handlers on Board Canvas
    boardCanvas.addEventListener("mousedown", (e) => {
      const proc = currentProc();
      if (!proc) return;
      const cab = BoardCanvas.hitTest(boardCanvas, e.clientX, e.clientY);

      if (state.editMode === "inspect") {
        if (cab) {
          state.selectedCabId = cab.id;
          renderBoardCanvas();
          renderCabinetInspector();
        }
        return;
      }

      if (state.editMode === "move" && cab) {
        const wpt = BoardCanvas.clientToWorld(boardCanvas, e.clientX, e.clientY);
        if (!wpt) return;
        pushLayoutUndoSnapshot(proc);
        state.selectedCabId = cab.id;
        state.dragMove = {
          cabId: cab.id,
          offsetWx: wpt.wx - cab.x,
          offsetWy: wpt.wy - cab.y,
          previewX: cab.x,
          previewY: cab.y,
          w: cab.w || proc.layout.cabW,
          h: cab.h || proc.layout.cabH,
          moved: false,
        };
        boardCanvas.style.cursor = "grabbing";
        renderBoardCanvas();
        renderCabinetInspector();
        return;
      }

      if (state.editMode === "wire" && cab) {
        pushLayoutUndoSnapshot(proc);
        const port = state.activeWirePort || 1;
        // Clear previous assignments on this port and start a fresh chain at the clicked cabinet
        proc.cabinets.forEach((c) => {
          if (c.port === port) {
            c.port = 0;
            c.cardIndex = 0;
          }
        });
        cab.port = port;
        cab.cardIndex = 1;
        recalculateTopologyFromCabinets(proc);
        state.selectedCabId = cab.id;
        const cpt = BoardCanvas.clientToCanvas(boardCanvas, e.clientX, e.clientY);
        state.dragWire = {
          port,
          visitedCabs: new Set([cab]),
          lastCab: cab,
          cursorX: cpt.x,
          cursorY: cpt.y,
        };
        renderBoardCanvas();
        renderCabinetInspector();
      }
    });

    window.addEventListener("mousemove", (e) => {
      const proc = currentProc();
      if (!proc) return;

      if (state.dragMove) {
        const wpt = BoardCanvas.clientToWorld(boardCanvas, e.clientX, e.clientY);
        if (!wpt) return;
        let nx = Math.max(0, wpt.wx - state.dragMove.offsetWx);
        let ny = Math.max(0, wpt.wy - state.dragMove.offsetWy);
        if (state.snapToGrid) {
          // Snap cleanly to half-cabinet or full-cabinet increments (shift key allows half-cabinet stagger!)
          const stepX = e.shiftKey ? Math.max(8, Math.round(wpt.cabW / 2)) : wpt.cabW;
          const stepY = e.shiftKey ? Math.max(8, Math.round(wpt.cabH / 2)) : wpt.cabH;
          nx = Math.round(nx / stepX) * stepX;
          ny = Math.round(ny / stepY) * stepY;
        } else {
          nx = Math.round(nx / 8) * 8;
          ny = Math.round(ny / 8) * 8;
        }
        if (nx !== state.dragMove.previewX || ny !== state.dragMove.previewY) {
          state.dragMove.previewX = nx;
          state.dragMove.previewY = ny;
          state.dragMove.moved = true;
          renderBoardCanvas();
        }
        return;
      }

      if (state.dragWire) {
        const cpt = BoardCanvas.clientToCanvas(boardCanvas, e.clientX, e.clientY);
        state.dragWire.cursorX = cpt.x;
        state.dragWire.cursorY = cpt.y;
        const hovered = BoardCanvas.hitTest(boardCanvas, e.clientX, e.clientY);
        if (hovered && !state.dragWire.visitedCabs.has(hovered)) {
          const port = state.dragWire.port;
          const nextIdx = state.dragWire.visitedCabs.size + 1;
          hovered.port = port;
          hovered.cardIndex = nextIdx;
          recalculateTopologyFromCabinets(proc);
          state.dragWire.visitedCabs.add(hovered);
          state.dragWire.lastCab = hovered;
          state.selectedCabId = hovered.id;
          renderCabinetInspector();
        }
        renderBoardCanvas();
      }
    });

    window.addEventListener("mouseup", () => {
      const proc = currentProc();
      if (state.dragMove && proc) {
        const dm = state.dragMove;
        state.dragMove = null;
        const cab = proc.cabinets.find((c) => c.id === dm.cabId);
        if (cab && dm.moved) {
          cab.x = dm.previewX;
          cab.y = dm.previewY;
          recalculateTopologyFromCabinets(proc);
          renderFleet();
          renderWorkbench();
        } else {
          if (state.undoStack.length) state.undoStack.pop();
          syncDragToolbarUI(proc);
          renderBoardCanvas();
        }
      }

      if (state.dragWire && proc) {
        const wiredCount = state.dragWire.visitedCabs.size;
        const wiredPort = state.dragWire.port;
        state.dragWire = null;
        renderFleet();
        renderWorkbench();
        toolkit.app.toast(
          `Wired ${wiredCount} cabinet(s) on Ethernet Port ${wiredPort} — click 'Send to Hardware' when ready.`,
          "success",
          2800
        );
      }
    });

    btnApplyLayout.addEventListener("click", () => {
      const proc = currentProc();
      if (!proc) return;
      pushLayoutUndoSnapshot(proc);
      const cols = Math.max(1, Math.min(32, Number(inpLayCols.value) || 8));
      const rows = Math.max(1, Math.min(16, Number(inpLayRows.value) || 4));
      const cabW = Math.max(32, Math.min(1024, Number(inpCabW.value) || 256));
      const cabH = Math.max(32, Math.min(1024, Number(inpCabH.value) || 256));
      const routing = selLayRouting.value;
      const totalPorts = (proc.outputs || []).length || 10;
      const activePorts = Math.min(totalPorts, Math.max(1, Math.ceil((cols * rows * cabW * cabH) / 550000)));
      const rebuilt = Engine.buildBoardTopology({ cols, rows, cabW, cabH, totalPorts, activePorts, routing });
      proc.layout = rebuilt.layout;
      proc.cabinets = rebuilt.cabinets;
      proc.outputs = rebuilt.outputs;
      if (proc.protocol === "hseries" && Array.isArray(proc.screens)) {
        const scr = proc.screens.find((s) => s.id === proc.activeScreenId);
        if (scr) {
          scr.layout = proc.layout;
          scr.cabinets = proc.cabinets;
          scr.outputs = proc.outputs;
        }
      }
      proc.dirty = true;
      state.selectedCabId = proc.cabinets[0]?.id || null;
      renderFleet();
      renderWorkbench();
      toolkit.app.toast("Board layout updated — click 'Send to Hardware' to commit to the processor.", "info", 4000);
    });

    // Tab 4: Telemetry polling
    btnRefreshTelemetry.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      await Engine.readFromHardware(proc, addLog);
      renderFleet();
      renderWorkbench();
      toolkit.app.toast("Refreshed hardware power & thermal telemetry.", "info", 1800);
    });

    selPollInterval.addEventListener("change", () => {
      if (state.pollTimerId) {
        clearInterval(state.pollTimerId);
        state.pollTimerId = null;
      }
      const ms = Number(selPollInterval.value) || 0;
      if (ms > 0) {
        state.pollTimerId = setInterval(async () => {
          const proc = currentProc();
          if (!proc) return;
          await Engine.readFromHardware(proc, addLog).catch(() => {});
          renderFleet();
          renderWorkbench();
        }, ms);
      }
    });

    // Tab 5: Protocol Console Raw Frame Sender
    btnSendRawHex.addEventListener("click", async () => {
      const proc = currentProc();
      if (!proc) return;
      try {
        await Engine.sendRawHex(proc, inpRawHex.value, addLog);
      } catch (e) {
        addLog("err", `Raw send error: ${e.message}`);
        toolkit.app.toast(e.message, "error");
      }
    });

    btnClearConsole.addEventListener("click", () => {
      state.logs = [];
      renderConsole();
    });

    window.addEventListener("resize", () => {
      if (state.activeTab === "layout") renderBoardCanvas();
    });
  }

  // --- Boot ---

  async function init() {
    bindEvents();
    await refreshAdapters(false);
    renderFleet();
    renderWorkbench();
  }

  init();
})();
