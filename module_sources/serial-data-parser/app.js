/**
 * Formetco TSE — Serial Data Parser & Live LED Scoreboard Controller
 */
(function () {
  "use strict";

  const Profiles = window.ScoreboardProfiles;
  const Parsers = window.ScoreboardParsers;

  const state = {
    ports: [],
    selectedPort: "",
    brandId: "daktronics",
    modelId: "as5000",
    sportId: "football",
    baudRate: 19200,
    dataBits: 8,
    parity: "N",
    stopBits: "1",
    sessionId: null,
    connected: false,
    simulating: false,
    simTimer: null,
    pollTimer: null,
    logPaused: false,
    frameCount: 0,
    totalBytes: 0,
    checksumOkCount: 0,
    checksumBadCount: 0,
    lastRxTime: 0,
    lastFrameBytes: null,
    lastFrameHex: "",
    packetHistory: [],
    parsedData: {},
    prevParsedData: {},
    customOffsetsByKey: {},
    engine: null,
    simulator: null,
  };

  // --- DOM Elements ---
  const elPort = document.getElementById("selPort");
  const elBrand = document.getElementById("selBrand");
  const elModel = document.getElementById("selModel");
  const elSport = document.getElementById("selSport");
  const elBaud = document.getElementById("selBaud");
  const elDataBits = document.getElementById("selDataBits");
  const elParity = document.getElementById("selParity");
  const elStopBits = document.getElementById("selStopBits");

  const btnRefreshPorts = document.getElementById("btnRefreshPorts");
  const btnConnect = document.getElementById("btnConnect");
  const btnSimulate = document.getElementById("btnSimulate");
  const btnResetBoard = document.getElementById("btnResetBoard");
  const btnPauseLog = document.getElementById("btnPauseLog");
  const btnClearLog = document.getElementById("btnClearLog");
  const btnCopyFrame = document.getElementById("btnCopyFrame");
  const btnExportLog = document.getElementById("btnExportLog");
  const btnResetOffsets = document.getElementById("btnResetOffsets");

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function profileKey() {
    return `${state.brandId}:${state.modelId}:${state.sportId}`;
  }

  function activeOffsets() {
    const key = profileKey();
    if (state.customOffsetsByKey[key]) {
      return state.customOffsetsByKey[key];
    }
    return Profiles.getDefaultOffsets(state.brandId, state.modelId, state.sportId);
  }

  function base64ToUint8(b64) {
    if (!b64) return new Uint8Array(0);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function formatBytesCount(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  // --- Persistence ---

  async function loadSavedSettings() {
    try {
      const saved = await toolkit.storage.get("settings");
      if (saved && typeof saved === "object") {
        if (saved.brandId) state.brandId = saved.brandId;
        if (saved.modelId) state.modelId = saved.modelId;
        if (saved.sportId) state.sportId = saved.sportId;
        if (saved.selectedPort) state.selectedPort = saved.selectedPort;
        if (saved.customOffsetsByKey) state.customOffsetsByKey = saved.customOffsetsByKey;
      }
    } catch {
      // First run
    }
  }

  function saveSettings() {
    toolkit.storage
      .set("settings", {
        brandId: state.brandId,
        modelId: state.modelId,
        sportId: state.sportId,
        selectedPort: state.selectedPort,
        customOffsetsByKey: state.customOffsetsByKey,
      })
      .catch(() => {});
  }

  // --- COM Port Discovery ---

  async function refreshPorts(showToast = false) {
    try {
      const ports = await toolkit.serial.listPorts();
      state.ports = ports || [];
      if (!state.ports.length) {
        elPort.innerHTML = `<option value="">No USB-to-Serial adapters detected</option>`;
        state.selectedPort = "";
      } else {
        const exists = state.ports.some((p) => p.port === state.selectedPort);
        if (!exists) state.selectedPort = state.ports[0].port;
        elPort.innerHTML = state.ports
          .map((p) => {
            const label = p.description && p.description !== p.port
              ? `${p.port} — ${p.description}`
              : p.port;
            return `<option value="${esc(p.port)}" ${p.port === state.selectedPort ? "selected" : ""}>${esc(label)}</option>`;
          })
          .join("");
      }
      if (showToast) {
        toolkit.app.toast(
          state.ports.length
            ? `Found ${state.ports.length} serial port(s).`
            : "No USB-to-Serial COM ports detected.",
          state.ports.length ? "info" : "warning"
        );
      }
    } catch (e) {
      toolkit.app.toast(`Port scan failed: ${e.message}`, "error");
    }
  }

  // --- Cascading Brand -> Model -> Sport Selectors ---

  function populateBrands() {
    elBrand.innerHTML = Profiles.BRANDS.map(
      (b) => `<option value="${esc(b.id)}" ${b.id === state.brandId ? "selected" : ""}>${esc(b.name)}</option>`
    ).join("");
  }

  function populateModels(applySerialDefaults = true) {
    const brand = Profiles.getBrand(state.brandId);
    if (!brand.models.some((m) => m.id === state.modelId)) {
      state.modelId = brand.models[0].id;
    }
    elModel.innerHTML = brand.models
      .map((m) => `<option value="${esc(m.id)}" ${m.id === state.modelId ? "selected" : ""}>${esc(m.name)}</option>`)
      .join("");

    if (applySerialDefaults) {
      const model = Profiles.getModel(state.brandId, state.modelId);
      state.baudRate = model.defaults.baudRate;
      state.dataBits = model.defaults.dataBits;
      state.parity = model.defaults.parity;
      state.stopBits = model.defaults.stopBits;
      elBaud.value = String(state.baudRate);
      elDataBits.value = String(state.dataBits);
      elParity.value = state.parity;
      elStopBits.value = String(state.stopBits);
    }
  }

  function populateSports() {
    elSport.innerHTML = Profiles.SPORTS.map(
      (s) => `<option value="${esc(s.id)}" ${s.id === state.sportId ? "selected" : ""}>${esc(s.name)}</option>`
    ).join("");
  }

  function reinitParserEngine() {
    const model = Profiles.getModel(state.brandId, state.modelId);
    const offsets = activeOffsets();
    if (!state.engine) {
      state.engine = new Parsers.SerialProtocolEngine(model.protocol, offsets);
    } else {
      state.engine.configure(model.protocol, offsets);
    }
    if (state.simulating) {
      state.simulator = new Parsers.ProtocolSimulator(model.protocol, state.sportId, offsets);
    }
    state.parsedData = {};
    state.prevParsedData = {};
    state.lastFrameBytes = null;
    updateProfileHeader();
    renderScoreboard();
    renderParsedFields();
    renderOffsetsTable();
  }

  function updateProfileHeader() {
    const brand = Profiles.getBrand(state.brandId);
    const model = Profiles.getModel(state.brandId, state.modelId);
    const sport = Profiles.getSport(state.sportId);
    document.getElementById("sbProfileLabel").textContent =
      `${brand.name}  •  ${model.name}  •  ${sport.name.toUpperCase()}  (${state.baudRate} ${state.dataBits}${state.parity}${state.stopBits})`;
    document.getElementById("protocolNote").textContent = model.note || "";
  }

  // --- COM Port Connect / Disconnect & Polling ---

  async function toggleConnect() {
    if (state.connected) {
      await disconnectPort();
      return;
    }
    if (!state.selectedPort) {
      toolkit.app.toast("Select a plugged-in USB-to-Serial COM port first (or use Simulate Feed).", "warning");
      return;
    }
    if (state.simulating) stopSimulation();

    try {
      const res = await toolkit.serial.open({
        port: state.selectedPort,
        baudRate: Number(elBaud.value),
        dataBits: Number(elDataBits.value),
        parity: elParity.value,
        stopBits: elStopBits.value,
      });
      state.sessionId = res.sessionId;
      state.connected = true;
      state.lastRxTime = 0;
      updateConnectionUI();
      toolkit.app.setTabBadge(state.selectedPort);
      toolkit.app.toast(`Connected to ${state.selectedPort} (${elBaud.value} ${elDataBits.value}${elParity.value}${elStopBits.value})`, "success");
      startPolling();
    } catch (e) {
      toolkit.app.toast(`Failed to open ${state.selectedPort}: ${e.message}`, "error", 5000);
    }
  }

  async function disconnectPort() {
    stopPolling();
    const sid = state.sessionId;
    state.sessionId = null;
    state.connected = false;
    updateConnectionUI();
    toolkit.app.setTabBadge("");
    if (sid) {
      try {
        await toolkit.serial.close(sid);
      } catch {
        // Ignore close errors
      }
    }
  }

  function startPolling() {
    stopPolling();
    let busy = false;
    state.pollTimer = setInterval(async () => {
      if (busy || !state.connected || !state.sessionId) return;
      busy = true;
      try {
        const res = await toolkit.serial.read(state.sessionId, { maxBytes: 16384 });
        if (res.error) {
          toolkit.app.toast(`Serial error on ${state.selectedPort}: ${res.error}`, "error", 5000);
          await disconnectPort();
          return;
        }
        if (res.byteCount > 0) {
          const bytes = base64ToUint8(res.bytesBase64);
          ingestRawBytes(bytes);
        } else {
          updateSignalPill();
        }
      } catch (e) {
        toolkit.app.toast(`Read error: ${e.message}`, "error");
        await disconnectPort();
      } finally {
        busy = false;
      }
    }, 80);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  // --- Protocol-Accurate Live Simulator ---

  function toggleSimulate() {
    if (state.simulating) {
      stopSimulation();
      return;
    }
    if (state.connected) {
      disconnectPort();
    }
    const model = Profiles.getModel(state.brandId, state.modelId);
    state.simulator = new Parsers.ProtocolSimulator(model.protocol, state.sportId, activeOffsets());
    state.simulating = true;
    updateConnectionUI();
    toolkit.app.setTabBadge("SIM");
    toolkit.app.toast(`Simulating ${model.name} (${Profiles.getSport(state.sportId).name}) serial stream.`, "info");

    // Emit first frame immediately, then every 500ms
    ingestRawBytes(state.simulator.nextFrameBytes());
    state.simTimer = setInterval(() => {
      if (!state.simulating || !state.simulator) return;
      ingestRawBytes(state.simulator.nextFrameBytes());
    }, 500);
  }

  function stopSimulation() {
    if (state.simTimer) {
      clearInterval(state.simTimer);
      state.simTimer = null;
    }
    state.simulating = false;
    state.simulator = null;
    updateConnectionUI();
    toolkit.app.setTabBadge("");
  }

  // --- Byte Ingestion & UI Updates ---

  function ingestRawBytes(bytes) {
    state.totalBytes += bytes.length;
    state.lastRxTime = Date.now();

    const packets = state.engine.feed(bytes);
    if (packets.length === 0) {
      // Still log raw unframed bytes if user is inspecting an unknown console
      recordRawPacket({
        rawBytes: bytes,
        payloadAscii: Parsers.bytesToAscii(bytes),
        checksumOk: null,
        meta: `Raw chunk (${bytes.length}B)`,
      });
    } else {
      packets.forEach((pkt) => {
        state.frameCount++;
        if (pkt.checksumOk === true) state.checksumOkCount++;
        else if (pkt.checksumOk === false) state.checksumBadCount++;
        state.prevParsedData = { ...state.parsedData };
        state.parsedData = { ...pkt.fields };
        recordRawPacket(pkt);
      });
      renderScoreboard();
      renderParsedFields();
      updateOffsetsLiveValues();
    }
    updateTelemetry();
  }

  function updateConnectionUI() {
    btnConnect.className = state.connected ? "btn btn-connected" : "btn btn-primary";
    btnConnect.textContent = state.connected ? `Disconnect (${state.selectedPort})` : "Connect COM Port";

    btnSimulate.className = state.simulating ? "btn btn-sim-active" : "btn";
    btnSimulate.textContent = state.simulating ? "Stop Simulation" : "Simulate Feed";

    elPort.disabled = state.connected;
    elBaud.disabled = state.connected;
    elDataBits.disabled = state.connected;
    elParity.disabled = state.connected;
    elStopBits.disabled = state.connected;

    updateSignalPill();
  }

  function updateSignalPill() {
    const pill = document.getElementById("signalPill");
    const txt = document.getElementById("signalText");
    const recent = state.lastRxTime > 0 && Date.now() - state.lastRxTime < 2500;

    if (state.simulating) {
      pill.className = "signal-pill sim";
      txt.textContent = "Simulated Feed";
    } else if (state.connected && recent) {
      pill.className = "signal-pill live";
      txt.textContent = `Receiving (${state.selectedPort})`;
    } else if (state.connected) {
      pill.className = "signal-pill waiting";
      txt.textContent = `Listening (${state.selectedPort})`;
    } else {
      pill.className = "signal-pill";
      txt.textContent = "Disconnected";
    }
  }

  function updateTelemetry() {
    document.getElementById("statFrames").textContent = `${state.frameCount} frame${state.frameCount === 1 ? "" : "s"}`;
    document.getElementById("statBytes").textContent = formatBytesCount(state.totalBytes);
    const totalChk = state.checksumOkCount + state.checksumBadCount;
    document.getElementById("statChecksum").textContent =
      totalChk > 0 ? `CHK: ${state.checksumOkCount} OK / ${state.checksumBadCount} BAD` : "CHK: —";

    const hornActive = Boolean(state.parsedData.horn);
    document.getElementById("hornLamp").classList.toggle("active", hornActive);
    updateSignalPill();
  }

  // --- Live Sport-Adaptive LED Scoreboard Renderer ---

  function valOr(key, fallback) {
    const v = state.parsedData[key];
    return v !== undefined && v !== null && String(v).trim() !== "" ? String(v) : fallback;
  }

  function dimClass(key) {
    const v = state.parsedData[key];
    return v !== undefined && v !== null && String(v).trim() !== "" ? "" : "led-dim";
  }

  function renderDots(count, maxDots, litClass) {
    const n = Math.max(0, Math.min(maxDots, parseInt(count, 10) || 0));
    let html = '<div class="led-dots">';
    for (let i = 0; i < maxDots; i++) {
      html += `<span class="led-dot ${i < n ? litClass : ""}"></span>`;
    }
    html += "</div>";
    return html;
  }

  function renderScoreboard() {
    const face = document.getElementById("scoreboardFace");
    const d = state.parsedData;
    const sport = state.sportId;

    if (sport === "football") {
      const homePoss = d.possession === "H";
      const guestPoss = d.possession === "G";
      face.innerHTML = `
        <div class="sb-main-grid">
          <div class="sb-team-col">
            <div class="sb-team-header">
              <span class="ind-arrow ${homePoss ? "lit" : ""}" title="Home Possession">◀</span>
              <span class="sb-label">HOME</span>
            </div>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("homeScore")}">${esc(valOr("homeScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">T.O.L.</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeTimeouts")}">${esc(valOr("homeTimeouts", "-"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-center-col">
            <span class="sb-label-sm">GAME CLOCK</span>
            <div class="led-well wide">
              <span class="led-digit led-clock ${dimClass("mainClock")}">${esc(valOr("mainClock", "--:--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">QUARTER</span>
                <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("period")}">${esc(valOr("period", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">PLAY CLOCK</span>
                <div class="led-well compact"><span class="led-digit led-sub-red ${dimClass("playClock")}">${esc(valOr("playClock", "--"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-team-col">
            <div class="sb-team-header">
              <span class="sb-label">GUEST</span>
              <span class="ind-arrow ${guestPoss ? "lit" : ""}" title="Guest Possession">▶</span>
            </div>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("guestScore")}">${esc(valOr("guestScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">T.O.L.</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestTimeouts")}">${esc(valOr("guestTimeouts", "-"))}</span></div>
              </div>
            </div>
          </div>
        </div>

        <div class="sb-bottom-strip">
          <div class="sb-stat-box">
            <span class="sb-label-sm">DOWN</span>
            <div class="led-well compact"><span class="led-digit led-sub ${dimClass("down")}">${esc(valOr("down", "-"))}</span></div>
          </div>
          <div class="sb-stat-box">
            <span class="sb-label-sm">TO GO</span>
            <div class="led-well compact"><span class="led-digit led-sub ${dimClass("toGo")}">${esc(valOr("toGo", "--"))}</span></div>
          </div>
          <div class="sb-stat-box">
            <span class="sb-label-sm">BALL ON</span>
            <div class="led-well compact"><span class="led-digit led-sub ${dimClass("ballOn")}">${esc(valOr("ballOn", "--"))}</span></div>
          </div>
        </div>
      `;
      return;
    }

    if (sport === "basketball") {
      const homePoss = d.possession === "H";
      const guestPoss = d.possession === "G";
      face.innerHTML = `
        <div class="sb-main-grid">
          <div class="sb-team-col">
            <div class="sb-team-header">
              <span class="ind-arrow ${homePoss ? "lit" : ""}">◀</span>
              <span class="sb-label">HOME</span>
              <span class="ind-badge ${d.homeBonus ? "lit-amber" : ""}">BONUS</span>
              <span class="ind-badge ${d.homeDoubleBonus ? "lit-red" : ""}">D-BONUS</span>
            </div>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("homeScore")}">${esc(valOr("homeScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">FOULS</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeFouls")}">${esc(valOr("homeFouls", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">T.O.L.</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeTimeouts")}">${esc(valOr("homeTimeouts", "-"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-center-col">
            <span class="sb-label-sm">GAME CLOCK</span>
            <div class="led-well wide">
              <span class="led-digit led-clock ${dimClass("mainClock")}">${esc(valOr("mainClock", "--:--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">PERIOD</span>
                <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("period")}">${esc(valOr("period", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">SHOT CLOCK</span>
                <div class="led-well compact"><span class="led-digit led-sub-red ${dimClass("shotClock")}">${esc(valOr("shotClock", "--"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-team-col">
            <div class="sb-team-header">
              <span class="ind-badge ${d.guestDoubleBonus ? "lit-red" : ""}">D-BONUS</span>
              <span class="ind-badge ${d.guestBonus ? "lit-amber" : ""}">BONUS</span>
              <span class="sb-label">GUEST</span>
              <span class="ind-arrow ${guestPoss ? "lit" : ""}">▶</span>
            </div>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("guestScore")}">${esc(valOr("guestScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">FOULS</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestFouls")}">${esc(valOr("guestFouls", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">T.O.L.</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestTimeouts")}">${esc(valOr("guestTimeouts", "-"))}</span></div>
              </div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (sport === "baseball") {
      const isTop = d.inningHalf === "T";
      const isBot = d.inningHalf === "B";
      face.innerHTML = `
        <div class="sb-main-grid">
          <div class="sb-team-col">
            <span class="sb-label">GUEST</span>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("guestScore")}">${esc(valOr("guestScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">HITS</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestHits")}">${esc(valOr("guestHits", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">ERR</span>
                <div class="led-well compact"><span class="led-digit led-sub-red ${dimClass("guestErrors")}">${esc(valOr("guestErrors", "-"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-center-col">
            <span class="sb-label-sm">INNING</span>
            <div style="display:flex;align-items:center;gap:14px;">
              <div style="display:flex;flex-direction:column;gap:6px;align-items:center;">
                <span class="ind-arrow ${isTop ? "lit-green" : ""}" title="Top of Inning">▲</span>
                <span class="ind-arrow ${isBot ? "lit-green" : ""}" title="Bottom of Inning">▼</span>
              </div>
              <div class="led-well">
                <span class="led-digit led-clock ${dimClass("inning")}">${esc(valOr("inning", "-"))}</span>
              </div>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">AT BAT</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("atBat")}">${esc(valOr("atBat", "--"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">PITCHES</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("pitchCount")}">${esc(valOr("pitchCount", "---"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-team-col">
            <span class="sb-label">HOME</span>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("homeScore")}">${esc(valOr("homeScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">HITS</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeHits")}">${esc(valOr("homeHits", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">ERR</span>
                <div class="led-well compact"><span class="led-digit led-sub-red ${dimClass("homeErrors")}">${esc(valOr("homeErrors", "-"))}</span></div>
              </div>
            </div>
          </div>
        </div>

        <div class="sb-bottom-strip">
          <div class="sb-stat-box">
            <span class="sb-label-sm">BALL (${esc(valOr("balls", "-"))})</span>
            ${renderDots(d.balls, 3, "lit-green")}
          </div>
          <div class="sb-stat-box">
            <span class="sb-label-sm">STRIKE (${esc(valOr("strikes", "-"))})</span>
            ${renderDots(d.strikes, 2, "lit-red")}
          </div>
          <div class="sb-stat-box">
            <span class="sb-label-sm">OUT (${esc(valOr("outs", "-"))})</span>
            ${renderDots(d.outs, 2, "lit-amber")}
          </div>
          <div class="sb-stat-box">
            <span class="sb-label-sm">CLOCK</span>
            <div class="led-well compact"><span class="led-digit led-sub ${dimClass("mainClock")}">${esc(valOr("mainClock", "--:--"))}</span></div>
          </div>
        </div>
      `;
      return;
    }

    if (sport === "hockey") {
      face.innerHTML = `
        <div class="sb-main-grid">
          <div class="sb-team-col">
            <span class="sb-label">HOME</span>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("homeScore")}">${esc(valOr("homeScore", "--"))}</span>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">SHOTS ON GOAL</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeShots")}">${esc(valOr("homeShots", "--"))}</span></div>
            </div>
            <div class="penalty-list">
              <span class="sb-label-sm">PENALTIES</span>
              <div class="penalty-row"><span>#${esc(valOr("homePen1Player", "--"))}</span><span style="color:var(--led-red)">${esc(valOr("homePen1Time", "-:--"))}</span></div>
              <div class="penalty-row"><span>#${esc(valOr("homePen2Player", "--"))}</span><span style="color:var(--led-red)">${esc(valOr("homePen2Time", "-:--"))}</span></div>
            </div>
          </div>

          <div class="sb-center-col">
            <span class="sb-label-sm">GAME CLOCK</span>
            <div class="led-well wide">
              <span class="led-digit led-clock ${dimClass("mainClock")}">${esc(valOr("mainClock", "--:--"))}</span>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">PERIOD</span>
              <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("period")}">${esc(valOr("period", "-"))}</span></div>
            </div>
          </div>

          <div class="sb-team-col">
            <span class="sb-label">GUEST</span>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("guestScore")}">${esc(valOr("guestScore", "--"))}</span>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">SHOTS ON GOAL</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestShots")}">${esc(valOr("guestShots", "--"))}</span></div>
            </div>
            <div class="penalty-list">
              <span class="sb-label-sm">PENALTIES</span>
              <div class="penalty-row"><span>#${esc(valOr("guestPen1Player", "--"))}</span><span style="color:var(--led-red)">${esc(valOr("guestPen1Time", "-:--"))}</span></div>
              <div class="penalty-row"><span>#${esc(valOr("guestPen2Player", "--"))}</span><span style="color:var(--led-red)">${esc(valOr("guestPen2Time", "-:--"))}</span></div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (sport === "volleyball") {
      const homeServe = d.serve === "H";
      const guestServe = d.serve === "G";
      face.innerHTML = `
        <div class="sb-main-grid">
          <div class="sb-team-col">
            <div class="sb-team-header">
              <span class="ind-badge ${homeServe ? "lit-green" : ""}">SERVE</span>
              <span class="sb-label">HOME</span>
            </div>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("homeScore")}">${esc(valOr("homeScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">SETS WON</span>
                <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("homeSets")}">${esc(valOr("homeSets", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">T.O.L.</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeTimeouts")}">${esc(valOr("homeTimeouts", "-"))}</span></div>
              </div>
            </div>
          </div>

          <div class="sb-center-col">
            <span class="sb-label-sm">GAME CLOCK</span>
            <div class="led-well wide">
              <span class="led-digit led-clock ${dimClass("mainClock")}">${esc(valOr("mainClock", "--:--"))}</span>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">CURRENT SET</span>
              <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("period")}">${esc(valOr("period", "-"))}</span></div>
            </div>
          </div>

          <div class="sb-team-col">
            <div class="sb-team-header">
              <span class="sb-label">GUEST</span>
              <span class="ind-badge ${guestServe ? "lit-green" : ""}">SERVE</span>
            </div>
            <div class="led-well">
              <span class="led-digit led-score ${dimClass("guestScore")}">${esc(valOr("guestScore", "--"))}</span>
            </div>
            <div class="sb-stat-row">
              <div class="sb-stat-box">
                <span class="sb-label-sm">SETS WON</span>
                <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("guestSets")}">${esc(valOr("guestSets", "-"))}</span></div>
              </div>
              <div class="sb-stat-box">
                <span class="sb-label-sm">T.O.L.</span>
                <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestTimeouts")}">${esc(valOr("guestTimeouts", "-"))}</span></div>
              </div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    // Soccer
    face.innerHTML = `
      <div class="sb-main-grid">
        <div class="sb-team-col">
          <span class="sb-label">HOME</span>
          <div class="led-well">
            <span class="led-digit led-score ${dimClass("homeScore")}">${esc(valOr("homeScore", "--"))}</span>
          </div>
          <div class="sb-stat-row">
            <div class="sb-stat-box">
              <span class="sb-label-sm">SHOTS</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeShots")}">${esc(valOr("homeShots", "-"))}</span></div>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">SAVES</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeSaves")}">${esc(valOr("homeSaves", "-"))}</span></div>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">CK</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("homeCorners")}">${esc(valOr("homeCorners", "-"))}</span></div>
            </div>
          </div>
        </div>

        <div class="sb-center-col">
          <span class="sb-label-sm">MATCH CLOCK</span>
          <div class="led-well wide">
            <span class="led-digit led-clock ${dimClass("mainClock")}">${esc(valOr("mainClock", "--:--"))}</span>
          </div>
          <div class="sb-stat-box">
            <span class="sb-label-sm">HALF</span>
            <div class="led-well compact"><span class="led-digit led-sub-green ${dimClass("period")}">${esc(valOr("period", "-"))}</span></div>
          </div>
        </div>

        <div class="sb-team-col">
          <span class="sb-label">GUEST</span>
          <div class="led-well">
            <span class="led-digit led-score ${dimClass("guestScore")}">${esc(valOr("guestScore", "--"))}</span>
          </div>
          <div class="sb-stat-row">
            <div class="sb-stat-box">
              <span class="sb-label-sm">SHOTS</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestShots")}">${esc(valOr("guestShots", "-"))}</span></div>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">SAVES</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestSaves")}">${esc(valOr("guestSaves", "-"))}</span></div>
            </div>
            <div class="sb-stat-box">
              <span class="sb-label-sm">CK</span>
              <div class="led-well compact"><span class="led-digit led-sub ${dimClass("guestCorners")}">${esc(valOr("guestCorners", "-"))}</span></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // --- Parsed Fields Grid ---

  function renderParsedFields() {
    const grid = document.getElementById("parsedFieldsGrid");
    const labels = Profiles.getFieldLabels(state.sportId);
    grid.innerHTML = Object.entries(labels)
      .map(([key, label]) => {
        const val = state.parsedData[key];
        const prev = state.prevParsedData[key];
        const changed = val !== undefined && prev !== undefined && val !== prev;
        let display = "—";
        if (typeof val === "boolean") display = val ? "ACTIVE" : "OFF";
        else if (val !== undefined && val !== null && String(val).trim() !== "") display = String(val);
        return `
          <div class="field-tile ${changed ? "changed" : ""}">
            <span class="field-tile-key">${esc(label)}</span>
            <span class="field-tile-val">${esc(display)}</span>
          </div>
        `;
      })
      .join("");
  }

  // --- Raw Serial Monitor (Hex + ASCII + Live Byte Diff Highlighting) ---

  function recordRawPacket(pkt) {
    const bytes = pkt.rawBytes;
    const hexParts = [];
    const plainHex = [];
    const prev = state.lastFrameBytes;

    for (let i = 0; i < bytes.length; i++) {
      const h = bytes[i].toString(16).toUpperCase().padStart(2, "0");
      plainHex.push(h);
      const isDiff = prev && prev.length === bytes.length && prev[i] !== bytes[i];
      hexParts.push(isDiff ? `<span class="byte-changed">${h}</span>` : h);
    }

    state.lastFrameBytes = bytes;
    state.lastFrameHex = plainHex.join(" ");

    const entry = {
      time: new Date().toLocaleTimeString(),
      meta: pkt.meta || `${bytes.length}B`,
      checksumOk: pkt.checksumOk,
      hexHtml: hexParts.join(" "),
      plainHex: state.lastFrameHex,
      ascii: pkt.payloadAscii || Parsers.bytesToAscii(bytes),
    };

    state.packetHistory.unshift(entry);
    if (state.packetHistory.length > 60) state.packetHistory.pop();

    if (state.logPaused) return;
    renderMonitorLog();
  }

  function renderMonitorLog() {
    const el = document.getElementById("rawMonitorLog");
    if (!state.packetHistory.length) {
      el.innerHTML = `<div style="color:#666e7d;">Waiting for incoming serial frames... Connect a USB-to-Serial adapter or click <strong>Simulate Feed</strong> to test.</div>`;
      return;
    }
    el.innerHTML = state.packetHistory
      .slice(0, 25)
      .map((p) => {
        const chkHtml =
          p.checksumOk === true
            ? '<span class="chk-ok">CHK OK</span>'
            : p.checksumOk === false
            ? '<span class="chk-bad">CHK BAD</span>'
            : "";
        return `
          <div class="packet-entry">
            <div class="packet-meta">
              <span>${esc(p.time)}</span>
              <span>${esc(p.meta)}</span>
              ${chkHtml}
            </div>
            <div class="packet-hex">${p.hexHtml}</div>
            <div class="packet-ascii">${esc(p.ascii)}</div>
          </div>
        `;
      })
      .join("");
  }

  // --- Custom Byte-Offset Override Table ---

  function renderOffsetsTable() {
    const tbody = document.getElementById("offsetTableBody");
    const labels = Profiles.getFieldLabels(state.sportId);
    const offsets = activeOffsets();

    tbody.innerHTML = Object.entries(labels)
      .map(([key, label]) => {
        const spec = offsets[key] || { offset: 0, length: 0 };
        const val = state.parsedData[key] ?? "—";
        return `
          <tr>
            <td><strong>${esc(label)}</strong> <span style="color:#666e7d;font-family:var(--mono);font-size:11px;">(${esc(key)})</span></td>
            <td><input type="number" min="0" max="511" class="offset-input" data-off-key="${esc(key)}" data-off-prop="offset" value="${spec.offset}" /></td>
            <td><input type="number" min="0" max="64" class="offset-input" data-off-key="${esc(key)}" data-off-prop="length" value="${spec.length}" /></td>
            <td style="font-family:var(--mono);" data-off-live="${esc(key)}">${esc(String(val))}</td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-off-key]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const key = inp.getAttribute("data-off-key");
        const prop = inp.getAttribute("data-off-prop");
        const pk = profileKey();
        const current = { ...activeOffsets() };
        current[key] = { ...(current[key] || { offset: 0, length: 1 }), [prop]: Math.max(0, Number(inp.value) || 0) };
        state.customOffsetsByKey[pk] = current;
        state.engine.updateOffsets(current);
        saveSettings();
        renderScoreboard();
        renderParsedFields();
        updateOffsetsLiveValues();
      });
    });
  }

  function updateOffsetsLiveValues() {
    document.querySelectorAll("[data-off-live]").forEach((cell) => {
      const key = cell.getAttribute("data-off-live");
      const v = state.parsedData[key];
      cell.textContent = v !== undefined && v !== null && String(v) !== "" ? String(v) : "—";
    });
  }

  // --- Wire Events ---

  function bindEvents() {
    btnRefreshPorts.addEventListener("click", () => refreshPorts(true));
    elPort.addEventListener("change", () => {
      state.selectedPort = elPort.value;
      saveSettings();
    });

    elBrand.addEventListener("change", () => {
      state.brandId = elBrand.value;
      populateModels(true);
      saveSettings();
      reinitParserEngine();
    });

    elModel.addEventListener("change", () => {
      state.modelId = elModel.value;
      const model = Profiles.getModel(state.brandId, state.modelId);
      state.baudRate = model.defaults.baudRate;
      state.dataBits = model.defaults.dataBits;
      state.parity = model.defaults.parity;
      state.stopBits = model.defaults.stopBits;
      elBaud.value = String(state.baudRate);
      elDataBits.value = String(state.dataBits);
      elParity.value = state.parity;
      elStopBits.value = String(state.stopBits);
      saveSettings();
      reinitParserEngine();
    });

    elSport.addEventListener("change", () => {
      state.sportId = elSport.value;
      saveSettings();
      reinitParserEngine();
    });

    [elBaud, elDataBits, elParity, elStopBits].forEach((sel) => {
      sel.addEventListener("change", () => {
        state.baudRate = Number(elBaud.value);
        state.dataBits = Number(elDataBits.value);
        state.parity = elParity.value;
        state.stopBits = elStopBits.value;
        updateProfileHeader();
      });
    });

    btnConnect.addEventListener("click", toggleConnect);
    btnSimulate.addEventListener("click", toggleSimulate);

    btnResetBoard.addEventListener("click", () => {
      state.parsedData = {};
      state.prevParsedData = {};
      state.frameCount = 0;
      state.totalBytes = 0;
      state.checksumOkCount = 0;
      state.checksumBadCount = 0;
      if (state.engine) state.engine.reset();
      renderScoreboard();
      renderParsedFields();
      updateTelemetry();
    });

    btnPauseLog.addEventListener("click", () => {
      state.logPaused = !state.logPaused;
      btnPauseLog.textContent = state.logPaused ? "Resume Log" : "Pause Log";
      if (!state.logPaused) renderMonitorLog();
    });

    btnClearLog.addEventListener("click", () => {
      state.packetHistory = [];
      state.lastFrameBytes = null;
      renderMonitorLog();
    });

    btnCopyFrame.addEventListener("click", async () => {
      if (!state.lastFrameHex) {
        toolkit.app.toast("No frame received yet.", "warning");
        return;
      }
      try {
        await toolkit.clipboard.copy(state.lastFrameHex);
        toolkit.app.toast("Copied last frame hex to clipboard.", "success");
      } catch (e) {
        toolkit.app.toast(e.message, "error");
      }
    });

    btnExportLog.addEventListener("click", async () => {
      if (!state.packetHistory.length) {
        toolkit.app.toast("No captured packets to export.", "warning");
        return;
      }
      try {
        const res = await toolkit.files.saveFileDialog({
          defaultName: `serial-capture-${state.brandId}-${state.sportId}.log`,
          filters: ["Log files (*.log;*.txt)", "All files (*.*)"],
        });
        if (res.canceled || !res.path) return;
        const lines = state.packetHistory
          .slice()
          .reverse()
          .map((p) => `[${p.time}] ${p.meta}\nHEX  : ${p.plainHex}\nASCII: ${p.ascii}\n`);
        await toolkit.files.writeText(res.path, lines.join("\n"));
        toolkit.app.toast(`Saved capture to ${res.path}`, "success");
      } catch (e) {
        toolkit.app.toast(`Export failed: ${e.message}`, "error");
      }
    });

    btnResetOffsets.addEventListener("click", () => {
      delete state.customOffsetsByKey[profileKey()];
      saveSettings();
      reinitParserEngine();
      toolkit.app.toast("Restored default byte offsets for this profile.", "info");
    });

    document.querySelectorAll("[data-diag-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.getAttribute("data-diag-tab");
        document.querySelectorAll("[data-diag-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".diag-pane").forEach((p) => p.classList.toggle("active", p.id === `pane-${tab}`));
      });
    });

    window.addEventListener("beforeunload", () => {
      if (state.sessionId) {
        toolkit.serial.close(state.sessionId).catch(() => {});
      }
    });
  }

  // --- Boot ---

  async function init() {
    await loadSavedSettings();
    populateBrands();
    populateModels(true);
    populateSports();
    bindEvents();
    reinitParserEngine();
    await refreshPorts(false);
    updateConnectionUI();
  }

  init();
})();
