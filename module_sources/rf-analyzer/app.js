/**
 * Formetco TSE — RF Spectrum Analyzer & US FCC Wireless Mic Coordinator Controller
 */
(function () {
  "use strict";

  const Fcc = window.RfFccUs;
  const Scanners = window.RfScanners;

  const MIN_DBM = -120;
  const MAX_DBM = -20;
  const PAD = { left: 54, right: 18, top: 24, bottom: 32 };

  const state = {
    sourceType: "rf_explorer", // rf_explorer | tinysa | shure_net
    ports: [],
    selectedPort: "",
    shureIp: "192.168.1.150",
    shurePort: 2202,
    shureChannel: 1,
    bandPresetId: "us_uhf_full",
    startMhz: 470,
    stopMhz: 663,
    thresholdDbm: -85,
    includeLicensed: false,
    showTv: true,
    showBanned: true,
    showMaxHold: true,

    scanning: false,
    simulating: false,
    activeDriver: null,
    simTimer: null,
    sweepCount: 0,
    sourceLabel: "Not Connected",

    freqsMhz: new Float32Array(0),
    currentDbm: new Float32Array(0),
    maxHoldDbm: new Float32Array(0),
    analysis: null,
    hoverPos: null,

    schoolLogoDataUrl: "",
    schoolLogoName: "",
  };

  // --- DOM Elements ---
  const elSource = document.getElementById("selSource");
  const elUsbGroup = document.getElementById("usbPortGroup");
  const elShureGroup = document.getElementById("shureNetGroup");
  const elPort = document.getElementById("selPort");
  const elShureIp = document.getElementById("inpShureIp");
  const elShurePort = document.getElementById("inpShurePort");
  const elShureCh = document.getElementById("selShureCh");
  const elBandPreset = document.getElementById("selBandPreset");
  const elThreshold = document.getElementById("selThreshold");
  const elStartMhz = document.getElementById("inpStartMhz");
  const elStopMhz = document.getElementById("inpStopMhz");
  const elSiteName = document.getElementById("inpSiteName");
  const elChkLicensed = document.getElementById("chkLicensed");
  const elSchoolLogoPreview = document.getElementById("schoolLogoPreview");

  const btnRefreshPorts = document.getElementById("btnRefreshPorts");
  const btnPickSchoolLogo = document.getElementById("btnPickSchoolLogo");
  const btnClearSchoolLogo = document.getElementById("btnClearSchoolLogo");
  const btnImportCsv = document.getElementById("btnImportCsv");
  const btnTestShure = document.getElementById("btnTestShure");
  const btnResetPeaks = document.getElementById("btnResetPeaks");
  const btnSimulate = document.getElementById("btnSimulate");
  const btnStartScan = document.getElementById("btnStartScan");
  const btnToggleTv = document.getElementById("btnToggleTv");
  const btnToggleBanned = document.getElementById("btnToggleBanned");
  const btnToggleMaxHold = document.getElementById("btnToggleMaxHold");
  const btnExportReport = document.getElementById("btnExportReport");
  const btnCopyOpen = document.getElementById("btnCopyOpen");

  const rfCanvas = document.getElementById("rfCanvas");
  const rfCtx = rfCanvas.getContext("2d");
  const hoverReadout = document.getElementById("hoverReadout");

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // --- Persistence ---

  async function loadSavedSettings() {
    try {
      const saved = await toolkit.storage.get("rfSettings");
      if (saved && typeof saved === "object") {
        if (saved.sourceType) state.sourceType = saved.sourceType;
        if (saved.selectedPort) state.selectedPort = saved.selectedPort;
        if (saved.shureIp) state.shureIp = saved.shureIp;
        if (saved.shurePort) state.shurePort = Number(saved.shurePort);
        if (saved.shureChannel) state.shureChannel = Number(saved.shureChannel);
        if (saved.bandPresetId) state.bandPresetId = saved.bandPresetId;
        if (saved.startMhz) state.startMhz = Number(saved.startMhz);
        if (saved.stopMhz) state.stopMhz = Number(saved.stopMhz);
        if (saved.thresholdDbm) state.thresholdDbm = Number(saved.thresholdDbm);
        if (typeof saved.includeLicensed === "boolean") state.includeLicensed = saved.includeLicensed;
      }
    } catch {
      // First run
    }
  }

  function saveSettings() {
    toolkit.storage
      .set("rfSettings", {
        sourceType: state.sourceType,
        selectedPort: state.selectedPort,
        shureIp: state.shureIp,
        shurePort: state.shurePort,
        shureChannel: state.shureChannel,
        bandPresetId: state.bandPresetId,
        startMhz: state.startMhz,
        stopMhz: state.stopMhz,
        thresholdDbm: state.thresholdDbm,
        includeLicensed: state.includeLicensed,
      })
      .catch(() => {});
  }

  // --- COM Port Discovery ---

  async function refreshPorts(showToast = false) {
    try {
      const ports = await toolkit.serial.listPorts();
      state.ports = ports || [];
      if (!state.ports.length) {
        elPort.innerHTML = `<option value="">No USB RF analyzers detected on COM ports</option>`;
        state.selectedPort = "";
      } else {
        const exists = state.ports.some((p) => p.port === state.selectedPort);
        if (!exists) state.selectedPort = state.ports[0].port;
        elPort.innerHTML = state.ports
          .map((p) => {
            const label = p.description && p.description !== p.port ? `${p.port} — ${p.description}` : p.port;
            return `<option value="${esc(p.port)}" ${p.port === state.selectedPort ? "selected" : ""}>${esc(label)}</option>`;
          })
          .join("");
      }
      if (showToast) {
        toolkit.app.toast(
          state.ports.length ? `Found ${state.ports.length} serial COM port(s).` : "No USB COM ports detected.",
          state.ports.length ? "info" : "warning"
        );
      }
    } catch (e) {
      toolkit.app.toast(`Port scan failed: ${e.message}`, "error");
    }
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

  // --- Sweep Data Ingestion & Analysis ---

  function clearScanData() {
    state.freqsMhz = new Float32Array(0);
    state.currentDbm = new Float32Array(0);
    state.maxHoldDbm = new Float32Array(0);
    state.sweepCount = 0;
    state.analysis = null;
    updateReadoutsAndLists();
    drawRfCanvas();
  }

  function ingestSweep(freqs, dbm) {
    const sameGrid =
      state.freqsMhz.length === freqs.length &&
      freqs.length > 0 &&
      Math.abs(state.freqsMhz[0] - freqs[0]) < 0.05 &&
      Math.abs(state.freqsMhz[freqs.length - 1] - freqs[freqs.length - 1]) < 0.05;

    state.freqsMhz = freqs;
    state.currentDbm = dbm;
    if (!sameGrid || state.maxHoldDbm.length !== dbm.length) {
      state.maxHoldDbm = Float32Array.from(dbm);
    } else {
      for (let i = 0; i < dbm.length; i++) {
        if (dbm[i] > state.maxHoldDbm[i]) state.maxHoldDbm[i] = dbm[i];
      }
    }
    state.sweepCount++;
    reanalyze();
  }

  function reanalyze() {
    if (state.freqsMhz.length >= 4) {
      const traceForAnalysis = state.showMaxHold ? state.maxHoldDbm : state.currentDbm;
      state.analysis = Fcc.analyzeRfSpectrum(
        state.freqsMhz,
        traceForAnalysis,
        state.thresholdDbm,
        state.includeLicensed
      );
    } else {
      state.analysis = null;
    }
    updateReadoutsAndLists();
    drawRfCanvas();
  }

  // --- Start / Stop Hardware Scan & Simulator ---

  async function stopAllScans() {
    if (state.simTimer) {
      clearInterval(state.simTimer);
      state.simTimer = null;
    }
    state.simulating = false;

    if (state.activeDriver) {
      const drv = state.activeDriver;
      state.activeDriver = null;
      await drv.stop().catch(() => {});
    }
    state.scanning = false;
    toolkit.app.setTabBadge("");
    updateControlsUI();
  }

  async function toggleHardwareScan() {
    if (state.scanning) {
      await stopAllScans();
      return;
    }
    await stopAllScans();

    const startMhz = Math.max(50, Number(elStartMhz.value) || 470);
    const stopMhz = Math.max(startMhz + 2, Number(elStopMhz.value) || 663);
    state.startMhz = startMhz;
    state.stopMhz = stopMhz;
    clearScanData();

    const onSweep = (freqs, dbm) => ingestSweep(freqs, dbm);
    const onStatus = (msg) => {
      document.getElementById("deviceInfoText").textContent = msg;
      state.sourceLabel = msg;
    };
    const onError = (msg) => {
      toolkit.app.toast(msg, "error", 6000);
      stopAllScans();
    };

    try {
      if (state.sourceType === "rf_explorer" || state.sourceType === "tinysa") {
        if (!state.selectedPort) {
          toolkit.app.toast("Select a plugged-in USB RF analyzer COM port first (or click Simulate RF Scan).", "warning");
          return;
        }
        state.activeDriver =
          state.sourceType === "rf_explorer"
            ? new Scanners.RfExplorerDriver(state.selectedPort, startMhz, stopMhz, onSweep, onStatus, onError)
            : new Scanners.TinySaDriver(state.selectedPort, startMhz, stopMhz, onSweep, onStatus, onError);
        state.scanning = true;
        updateControlsUI();
        toolkit.app.setTabBadge(state.selectedPort);
        await state.activeDriver.start();
      } else {
        const ip = (elShureIp.value || "").trim();
        const port = Number(elShurePort.value) || 2202;
        const ch = Number(elShureCh.value) || 1;
        if (!ip) {
          toolkit.app.toast("Enter the Shure receiver's IP address first.", "warning");
          return;
        }
        state.shureIp = ip;
        state.shurePort = port;
        state.shureChannel = ch;
        saveSettings();

        state.activeDriver = new Scanners.ShureSteppedScanner(ip, port, ch, startMhz, stopMhz, onSweep, onStatus, onError);
        state.scanning = true;
        updateControlsUI();
        toolkit.app.setTabBadge("SHURE");
        // Runs stepped sweep async loop
        state.activeDriver.start();
      }
    } catch (e) {
      toolkit.app.toast(`Failed to start RF scan: ${e.message}`, "error", 5000);
      await stopAllScans();
    }
  }

  async function toggleSimulate() {
    if (state.simulating) {
      await stopAllScans();
      return;
    }
    await stopAllScans();

    const startMhz = Math.max(50, Number(elStartMhz.value) || 470);
    const stopMhz = Math.max(startMhz + 2, Number(elStopMhz.value) || 663);
    state.startMhz = startMhz;
    state.stopMhz = stopMhz;
    clearScanData();

    const sim = new Scanners.RfSimulator(startMhz, stopMhz);
    state.simulating = true;
    state.sourceLabel = `Simulated Stadium RF Scan (${startMhz}–${stopMhz} MHz)`;
    document.getElementById("deviceInfoText").textContent = state.sourceLabel;
    updateControlsUI();
    toolkit.app.setTabBadge("SIM");
    toolkit.app.toast("Simulating stadium RF scan with active US DTV channels and banned 600 MHz LTE.", "info");

    const first = sim.nextSweep();
    ingestSweep(first.freqs, first.dbm);
    state.simTimer = setInterval(() => {
      if (!state.simulating) return;
      const s = sim.nextSweep();
      ingestSweep(s.freqs, s.dbm);
    }, 550);
  }

  async function testShureConnection() {
    const ip = (elShureIp.value || "").trim();
    const port = Number(elShurePort.value) || 2202;
    if (!ip) {
      toolkit.app.toast("Enter the Shure receiver IP address first.", "warning");
      return;
    }
    try {
      const info = await Scanners.identifyShureReceiver(ip, port);
      const summary = `Connected: ${info.model} (${info.deviceId})${info.rfBand ? ` • Band ${info.rfBand}` : ""}${info.ch1FreqMhz ? ` • Ch1 ${info.ch1FreqMhz} MHz` : ""}`;
      document.getElementById("deviceInfoText").textContent = summary;
      toolkit.app.toast(summary, "success", 5000);
    } catch (e) {
      toolkit.app.toast(
        `Shure receiver unreachable at ${ip}:${port} (${e.message}). On SLX-D+, enable Controller Access -> Allow.`,
        "error",
        6000
      );
    }
  }

  async function importCsvScan() {
    try {
      const res = await toolkit.files.openFileDialog({
        title: "Import RF Spectrum CSV Scan (WWB / RF Explorer / TinySA)",
        filters: ["RF Scan CSV (*.csv;*.txt)", "All files (*.*)"],
        multiple: false,
      });
      if (res.canceled || !res.path) return;
      await stopAllScans();
      const txt = await toolkit.files.readText(res.path);
      const parsed = Scanners.parseCsvScan(txt.content);
      state.startMhz = Math.floor(parsed.freqs[0]);
      state.stopMhz = Math.ceil(parsed.freqs[parsed.freqs.length - 1]);
      elStartMhz.value = String(state.startMhz);
      elStopMhz.value = String(state.stopMhz);
      clearScanData();

      const fname = res.path.split(/[\\/]/).pop() || "CSV Scan";
      state.sourceLabel = `Imported Scan: ${fname}`;
      document.getElementById("deviceInfoText").textContent = `${state.sourceLabel} (${parsed.freqs.length} points)`;
      ingestSweep(parsed.freqs, parsed.dbm);
      toolkit.app.toast(`Imported ${parsed.freqs.length} RF points from ${fname}`, "success");
    } catch (e) {
      toolkit.app.toast(`CSV import failed: ${e.message}`, "error", 5000);
    }
  }

  // --- High-DPI RF Spectrum Graph Renderer ---

  function syncCanvasSize(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width * dpr));
    const h = Math.max(140, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { width: rect.width, height: rect.height, dpr };
  }

  function drawRfCanvas() {
    const { width, height, dpr } = syncCanvasSize(rfCanvas);
    const ctx = rfCtx;
    ctx.save();
    ctx.scale(dpr, dpr);

    const plotW = width - PAD.left - PAD.right;
    const plotH = height - PAD.top - PAD.bottom;
    const minMhz = state.freqsMhz.length ? state.freqsMhz[0] : state.startMhz;
    const maxMhz = state.freqsMhz.length ? state.freqsMhz[state.freqsMhz.length - 1] : state.stopMhz;
    const span = Math.max(1, maxMhz - minMhz);

    const mhzToX = (mhz) => PAD.left + ((mhz - minMhz) / span) * plotW;
    const xToMhz = (x) => minMhz + Math.max(0, Math.min(1, (x - PAD.left) / plotW)) * span;
    const dbmToY = (dbm) => PAD.top + ((MAX_DBM - Math.max(MIN_DBM, Math.min(MAX_DBM, dbm))) / (MAX_DBM - MIN_DBM)) * plotH;

    // Background
    ctx.fillStyle = "#07080b";
    ctx.fillRect(0, 0, width, height);

    // 1. Highlight Recommended Open Legal Ranges subtly in emerald
    if (state.analysis && state.analysis.openRanges.length) {
      ctx.fillStyle = "rgba(34, 229, 100, 0.065)";
      state.analysis.openRanges.forEach((r) => {
        const x1 = Math.max(PAD.left, mhzToX(r.startMhz));
        const x2 = Math.min(PAD.left + plotW, mhzToX(r.stopMhz));
        if (x2 > x1) ctx.fillRect(x1, PAD.top, x2 - x1, plotH);
      });
    }

    // 2. Shade US FCC Banned Bands in unmistakable hatched crimson
    if (state.showBanned) {
      const banned = Fcc.getOverlappingBannedBands(minMhz, maxMhz, state.includeLicensed);
      banned.forEach((b) => {
        const x1 = Math.max(PAD.left, mhzToX(b.startMhz));
        const x2 = Math.min(PAD.left + plotW, mhzToX(b.stopMhz));
        if (x2 - x1 < 2) return;

        ctx.fillStyle = b.kind === "banned" ? "rgba(177, 0, 15, 0.22)" : "rgba(245, 158, 11, 0.14)";
        ctx.fillRect(x1, PAD.top, x2 - x1, plotH);

        ctx.strokeStyle = b.kind === "banned" ? "rgba(255, 49, 49, 0.55)" : "rgba(245, 158, 11, 0.5)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x1, PAD.top);
        ctx.lineTo(x1, PAD.top + plotH);
        ctx.moveTo(x2, PAD.top);
        ctx.lineTo(x2, PAD.top + plotH);
        ctx.stroke();

        if (x2 - x1 > 46) {
          ctx.fillStyle = b.kind === "banned" ? "#ff7b85" : "#fbbf24";
          ctx.font = "800 10px 'Segoe UI', sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText(b.kind === "banned" ? "FCC BANNED" : "PART 74 LIC", (x1 + x2) / 2, PAD.top + 6);
        }
      });
    }

    // 3. US 6 MHz TV Channel grid (Ch 14–36 UHF / Ch 7–13 VHF)
    if (state.showTv) {
      ctx.font = "10px Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      for (let ch = 14; ch <= 36; ch++) {
        const cStart = 470 + (ch - 14) * 6;
        const cEnd = cStart + 6;
        if (cEnd < minMhz || cStart > maxMhz) continue;
        const x1 = mhzToX(cStart);
        const x2 = mhzToX(cEnd);
        if (x1 >= PAD.left && x1 <= PAD.left + plotW) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x1, PAD.top);
          ctx.lineTo(x1, PAD.top + plotH);
          ctx.stroke();
        }
        const midX = (Math.max(PAD.left, x1) + Math.min(PAD.left + plotW, x2)) / 2;
        if (x2 - x1 >= 22 && midX > PAD.left + 8 && midX < PAD.left + plotW - 8) {
          ctx.fillStyle = "rgba(154, 162, 177, 0.55)";
          ctx.fillText(`Ch${ch}`, midX, PAD.top + plotH - 4);
        }
      }
    }

    // 4. Horizontal dBm Grid Lines
    ctx.font = "11px Consolas, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let dbm = MAX_DBM; dbm >= MIN_DBM; dbm -= 10) {
      const y = dbmToY(dbm);
      ctx.strokeStyle = dbm === -80 || dbm === -100 ? "rgba(255,255,255,0.11)" : "rgba(255,255,255,0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = "#7b8494";
      ctx.fillText(`${dbm}`, PAD.left - 8, y);
    }

    // 5. Frequency X-Axis Ticks
    const tickStep = span <= 25 ? 2 : span <= 65 ? 5 : span <= 150 ? 10 : 20;
    const firstTick = Math.ceil(minMhz / tickStep) * tickStep;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let f = firstTick; f <= maxMhz; f += tickStep) {
      const x = mhzToX(f);
      ctx.fillStyle = "#9aa2b1";
      ctx.fillText(`${f} MHz`, x, PAD.top + plotH + 8);
    }

    // 6. Exclusion Threshold Line (Dashed Cyan)
    const ty = dbmToY(state.thresholdDbm);
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(PAD.left, ty);
    ctx.lineTo(PAD.left + plotW, ty);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#38bdf8";
    ctx.font = "700 10.5px Consolas, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(`THRESHOLD ${state.thresholdDbm} dBm`, PAD.left + 8, ty - 3);

    // 7. Max Hold Trace (Amber)
    if (state.showMaxHold && state.freqsMhz.length > 1) {
      ctx.strokeStyle = "#ffb000";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < state.freqsMhz.length; i++) {
        const x = mhzToX(state.freqsMhz[i]);
        const y = dbmToY(state.maxHoldDbm[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 8. Live RF Sweep Trace (Emerald with subtle fill)
    if (state.freqsMhz.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < state.freqsMhz.length; i++) {
        const x = mhzToX(state.freqsMhz[i]);
        const y = dbmToY(state.currentDbm[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#22e564";
      ctx.lineWidth = 1.7;
      ctx.stroke();

      ctx.lineTo(mhzToX(state.freqsMhz[state.freqsMhz.length - 1]), PAD.top + plotH);
      ctx.lineTo(mhzToX(state.freqsMhz[0]), PAD.top + plotH);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
      grad.addColorStop(0, "rgba(34, 229, 100, 0.25)");
      grad.addColorStop(1, "rgba(34, 229, 100, 0.02)");
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 9. Hover Crosshair
    if (state.hoverPos) {
      const { x, y } = state.hoverPos;
      if (x >= PAD.left && x <= PAD.left + plotW && y >= PAD.top && y <= PAD.top + plotH) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, PAD.top);
        ctx.lineTo(x, PAD.top + plotH);
        ctx.moveTo(PAD.left, y);
        ctx.lineTo(PAD.left + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        const mhz = xToMhz(x);
        const tv = Fcc.getTvChannel(mhz);
        const banned = Fcc.getBannedBand(mhz);
        const legal = Fcc.getLegalBand(mhz, state.includeLicensed);
        const statusStr = banned ? "US FCC BANNED" : legal ? "US LEGAL" : "RESTRICTED / LICENSED";

        let dbmStr = "";
        if (state.freqsMhz.length > 1) {
          const idx = Math.max(
            0,
            Math.min(state.freqsMhz.length - 1, Math.round(((mhz - minMhz) / span) * (state.freqsMhz.length - 1)))
          );
          dbmStr = `  •  Max: ${state.maxHoldDbm[idx].toFixed(1)} dBm`;
        }
        hoverReadout.style.display = "block";
        hoverReadout.textContent = `${mhz.toFixed(3)} MHz${tv ? ` (TV Ch ${tv})` : ""}  •  ${statusStr}${dbmStr}`;
      } else {
        hoverReadout.style.display = "none";
      }
    }

    ctx.strokeStyle = "#282c36";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD.left, PAD.top, plotW, plotH);
    ctx.restore();

    document.getElementById("rangeLabel").textContent = `${minMhz.toFixed(1)} — ${maxMhz.toFixed(1)} MHz`;
  }

  // --- Update KPIs, Open Ranges List, and Do Not Use List ---

  function updateReadoutsAndLists() {
    const a = state.analysis;
    const openEl = document.getElementById("openRangesList");
    const avoidEl = document.getElementById("avoidRangesList");

    if (!a) {
      document.getElementById("valOpenCount").textContent = "0";
      document.getElementById("valOpenSub").textContent = "No scan data yet";
      document.getElementById("valEstChannels").textContent = "0";
      const bannedOnly = Fcc.getOverlappingBannedBands(state.startMhz, state.stopMhz, state.includeLicensed);
      document.getElementById("valAvoidCount").textContent = String(bannedOnly.length);
      document.getElementById("valFloorPeak").textContent = "—";
      document.getElementById("valSweeps").textContent = "0 sweeps";
      document.getElementById("openListCount").textContent = "0";
      document.getElementById("avoidListCount").textContent = String(bannedOnly.length);

      openEl.innerHTML = `<div class="empty-note">Start a USB RF scan, Shure receiver scan, import a CSV sweep, or click <strong>Simulate RF Scan</strong> to coordinate US FCC-legal open wireless microphone ranges.</div>`;
      avoidEl.innerHTML = bannedOnly.length
        ? bannedOnly.map(renderAvoidCard).join("")
        : `<div class="empty-note">No US banned bands overlap ${state.startMhz}–${state.stopMhz} MHz. Start a scan to flag active high-RF interference.</div>`;
      return;
    }

    document.getElementById("valOpenCount").textContent = String(a.openRanges.length);
    document.getElementById("valOpenSub").textContent = a.openRanges.length
      ? `Best: ${a.openRanges[0].startMhz.toFixed(1)}–${a.openRanges[0].stopMhz.toFixed(1)} MHz`
      : "No open ranges below threshold";
    document.getElementById("valEstChannels").textContent = String(a.estTotalChannels);
    document.getElementById("valAvoidCount").textContent = String(a.avoidRanges.length);
    document.getElementById("valFloorPeak").textContent = `${a.noiseFloorDbm.toFixed(0)} / ${a.peakRfDbm.toFixed(0)} dBm`;
    document.getElementById("valSweeps").textContent = `${state.sweepCount} sweep${state.sweepCount === 1 ? "" : "s"}`;

    document.getElementById("openListCount").textContent = String(a.openRanges.length);
    document.getElementById("avoidListCount").textContent = String(a.avoidRanges.length);

    openEl.innerHTML = a.openRanges.length
      ? a.openRanges
          .map(
            (r) => `
          <div class="range-item">
            <div class="range-top">
              <span class="range-freq">${r.startMhz.toFixed(2)} – ${r.stopMhz.toFixed(2)} MHz ${r.tvLabel ? `<span style="color:var(--muted);font-weight:600;font-size:12px;">(${esc(r.tvLabel)})</span>` : ""}</span>
              <span class="badge badge-open">${esc(r.quality)} • ~${r.estChannels} CH</span>
            </div>
            <div class="range-meta">${esc(r.bandNote)}</div>
            <div class="range-sub">Span: ${r.bandwidthMhz.toFixed(2)} MHz  •  Peak: ${r.peakDbm.toFixed(1)} dBm  •  Avg: ${r.avgDbm.toFixed(1)} dBm</div>
          </div>`
          )
          .join("")
      : `<div class="empty-note" style="color:var(--amber);">No clean US-legal ranges found below ${state.thresholdDbm} dBm.</div>`;

    avoidEl.innerHTML = a.avoidRanges.length
      ? a.avoidRanges.map(renderAvoidCard).join("")
      : `<div class="empty-note" style="color:var(--green);">No banned bands or high-RF interference detected in this span.</div>`;
  }

  function renderAvoidCard(r) {
    const isBanned = r.kind === "banned" || r.kind === "licensed_only";
    const peakStr = r.peakDbm !== null && Number.isFinite(r.peakDbm) ? ` • Measured Peak: ${r.peakDbm.toFixed(1)} dBm` : "";
    return `
      <div class="range-item ${isBanned ? "avoid-banned" : "avoid-rf"}">
        <div class="range-top">
          <span class="range-freq">${esc(r.label)}</span>
          <span class="badge ${isBanned ? "badge-banned" : "badge-rf"}">${esc(r.badge)}</span>
        </div>
        <div class="range-meta">${esc(r.reason)}</div>
        <div class="range-sub">${r.startMhz.toFixed(2)} – ${r.stopMhz.toFixed(2)} MHz${esc(peakStr)}</div>
      </div>
    `;
  }

  // --- Export Branded 4K JPG Coordination Report ---

  async function export4kReport() {
    const siteName = (elSiteName.value || "").trim();
    const now = new Date();
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const safeSite = siteName
      ? siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
      : "rf-scan";

    try {
      const res = await toolkit.files.saveFileDialog({
        defaultName: `formetco-rf-4k-${safeSite}-${dateStamp}.jpg`,
        filters: ["JPEG Image (*.jpg;*.jpeg)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;

      const outPath =
        res.path.toLowerCase().endsWith(".jpg") || res.path.toLowerCase().endsWith(".jpeg")
          ? res.path
          : `${res.path}.jpg`;

      const snapshot = {
        moduleVersion: window.toolkit?.manifest?.version || "1.0.0",
        siteName,
        schoolLogoDataUrl: state.schoolLogoDataUrl,
        sourceLabel: state.sourceLabel,
        timestamp: now.toLocaleString(),
        startMhz: state.freqsMhz.length ? Number(state.freqsMhz[0].toFixed(1)) : state.startMhz,
        stopMhz: state.freqsMhz.length ? Number(state.freqsMhz[state.freqsMhz.length - 1].toFixed(1)) : state.stopMhz,
        thresholdDbm: state.thresholdDbm,
        includeLicensed: state.includeLicensed,
        analysis: state.analysis || {
          openRanges: [],
          avoidRanges: Fcc.getOverlappingBannedBands(state.startMhz, state.stopMhz, state.includeLicensed),
          estTotalChannels: 0,
          noiseFloorDbm: null,
          peakRfDbm: null,
        },
      };

      const jpgBase64 = await window.RfReportExporter.renderJpegBase64(snapshot);
      await toolkit.files.writeBase64(outPath, jpgBase64);
      toolkit.app.toast(`Exported 4K (3840x2160) RF report to ${outPath}`, "success");
    } catch (e) {
      toolkit.app.toast(`Export failed: ${e.message}`, "error", 5000);
    }
  }

  // --- Controls State Sync ---

  function updateSourceVisibility() {
    const isShure = state.sourceType === "shure_net";
    elUsbGroup.style.display = isShure ? "none" : "flex";
    elShureGroup.style.display = isShure ? "flex" : "none";
    btnTestShure.style.display = isShure ? "inline-flex" : "none";
  }

  function updateControlsUI() {
    updateSourceVisibility();
    btnStartScan.className = state.scanning ? "btn btn-live" : "btn btn-primary";
    btnStartScan.textContent = state.scanning ? "Stop RF Scan" : "Start RF Scan";

    btnSimulate.className = state.simulating ? "btn btn-sim-active" : "btn";
    btnSimulate.textContent = state.simulating ? "Stop Simulation" : "Simulate RF Scan";

    const pill = document.getElementById("statusPill");
    const txt = document.getElementById("statusText");
    if (state.scanning) {
      pill.className = "status-pill live";
      txt.textContent = state.sourceType === "shure_net" ? "Shure Scanning" : "Live USB RF";
    } else if (state.simulating) {
      pill.className = "status-pill sim";
      txt.textContent = "Simulated RF";
    } else {
      pill.className = "status-pill";
      txt.textContent = "Idle";
    }

    btnToggleTv.classList.toggle("btn-active", state.showTv);
    btnToggleBanned.classList.toggle("btn-active", state.showBanned);
    btnToggleMaxHold.classList.toggle("btn-active", state.showMaxHold);
  }

  // --- Wire Events ---

  function bindEvents() {
    elSource.addEventListener("change", async () => {
      if (state.scanning) await stopAllScans();
      state.sourceType = elSource.value;
      saveSettings();
      updateControlsUI();
    });

    btnRefreshPorts.addEventListener("click", () => refreshPorts(true));
    elPort.addEventListener("change", () => {
      state.selectedPort = elPort.value;
      saveSettings();
    });

    elBandPreset.addEventListener("change", () => {
      const preset = Fcc.BAND_PRESETS.find((p) => p.id === elBandPreset.value);
      if (preset) {
        state.bandPresetId = preset.id;
        state.startMhz = preset.start;
        state.stopMhz = preset.stop;
        elStartMhz.value = String(preset.start);
        elStopMhz.value = String(preset.stop);
        saveSettings();
        clearScanData();
      }
    });

    [elStartMhz, elStopMhz].forEach((inp) => {
      inp.addEventListener("change", () => {
        state.startMhz = Math.max(50, Number(elStartMhz.value) || 470);
        state.stopMhz = Math.max(state.startMhz + 2, Number(elStopMhz.value) || 663);
        saveSettings();
        clearScanData();
      });
    });

    elThreshold.addEventListener("change", () => {
      state.thresholdDbm = Number(elThreshold.value);
      saveSettings();
      reanalyze();
    });

    elChkLicensed.addEventListener("change", () => {
      state.includeLicensed = elChkLicensed.checked;
      saveSettings();
      reanalyze();
    });

    btnPickSchoolLogo.addEventListener("click", pickSchoolLogo);
    btnClearSchoolLogo.addEventListener("click", () => {
      state.schoolLogoDataUrl = "";
      state.schoolLogoName = "";
      updateSchoolLogoUI();
    });

    btnImportCsv.addEventListener("click", importCsvScan);
    btnTestShure.addEventListener("click", testShureConnection);
    btnResetPeaks.addEventListener("click", clearScanData);
    btnSimulate.addEventListener("click", toggleSimulate);
    btnStartScan.addEventListener("click", toggleHardwareScan);
    btnExportReport.addEventListener("click", export4kReport);

    btnToggleTv.addEventListener("click", () => {
      state.showTv = !state.showTv;
      updateControlsUI();
      drawRfCanvas();
    });
    btnToggleBanned.addEventListener("click", () => {
      state.showBanned = !state.showBanned;
      updateControlsUI();
      drawRfCanvas();
    });
    btnToggleMaxHold.addEventListener("click", () => {
      state.showMaxHold = !state.showMaxHold;
      updateControlsUI();
      reanalyze();
    });

    btnCopyOpen.addEventListener("click", async () => {
      const open = state.analysis?.openRanges || [];
      if (!open.length) {
        toolkit.app.toast("No open ranges calculated yet.", "warning");
        return;
      }
      const txt = open
        .map(
          (r) =>
            `${r.startMhz.toFixed(2)} - ${r.stopMhz.toFixed(2)} MHz${r.tvLabel ? ` (${r.tvLabel})` : ""} | ${r.quality} | Peak ${r.peakDbm.toFixed(1)} dBm | ~${r.estChannels} ch`
        )
        .join("\n");
      await toolkit.clipboard.copy(txt);
      toolkit.app.toast("Copied US FCC-legal open ranges to clipboard.", "success");
    });

    rfCanvas.addEventListener("mousemove", (e) => {
      const rect = rfCanvas.getBoundingClientRect();
      state.hoverPos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      drawRfCanvas();
    });
    rfCanvas.addEventListener("mouseleave", () => {
      state.hoverPos = null;
      hoverReadout.style.display = "none";
      drawRfCanvas();
    });

    window.addEventListener("resize", drawRfCanvas);
    window.addEventListener("beforeunload", () => {
      stopAllScans();
    });
  }

  // --- Boot ---

  async function init() {
    await loadSavedSettings();
    elBandPreset.innerHTML = Fcc.BAND_PRESETS.map(
      (p) => `<option value="${esc(p.id)}" ${p.id === state.bandPresetId ? "selected" : ""}>${esc(p.name)}</option>`
    ).join("");

    elSource.value = state.sourceType;
    elShureIp.value = state.shureIp;
    elShurePort.value = String(state.shurePort);
    elShureCh.value = String(state.shureChannel);
    elStartMhz.value = String(state.startMhz);
    elStopMhz.value = String(state.stopMhz);
    elThreshold.value = String(state.thresholdDbm);
    elChkLicensed.checked = state.includeLicensed;

    bindEvents();
    await refreshPorts(false);
    updateControlsUI();
    updateReadoutsAndLists();
    drawRfCanvas();
  }

  init();
})();
