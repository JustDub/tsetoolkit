/**
 * Formetco TSE — Venue RTA Analyzer Controller
 * High-DPI Logarithmic RTA Canvas, Peak Hold, FFT Overlay, Waterfall Spectrogram,
 * Microphone Capture (Raw Measurement Mode), and EQ Report Export.
 */
(function () {
  "use strict";

  const Venues = window.RtaVenues;
  const Dsp = window.RtaDsp;

  const FFT_SIZE = 8192;
  const MIN_HZ = 20;
  const MAX_HZ = 20000;
  const MIN_DB = -90;
  const MAX_DB = 0;

  const state = {
    devices: [],
    selectedDeviceId: "",
    venueId: "football-stadium",
    resolution: 3, // 3 = 1/3 oct, 6 = 1/6 oct, 12 = 1/12 oct
    weighting: "Z",
    speed: "medium",
    sensitivity: "normal",
    runningMic: false,
    simulating: false,
    frozen: false,
    showFft: true,
    showTarget: true,
    showPeak: true,
    showSpectro: false,

    audioCtx: null,
    mediaStream: null,
    analyser: null,
    sampleRate: 48000,
    rawFftDb: new Float32Array(FFT_SIZE / 2).fill(-100),
    timeDomain: new Float32Array(2048),
    bands: [],
    smoothedBands: new Float32Array(0),
    peakBands: new Float32Array(0),
    rmsDb: -100,
    peakDb: -100,
    clipHoldUntil: 0,

    analyzer: new Dsp.ProblemAnalyzer(),
    simulator: new Dsp.VenueSimulator(FFT_SIZE, 48000),
    lastAnalysis: null,
    lastUiUpdateMs: 0,
    rafId: null,
    hoverPos: null,
    schoolLogoDataUrl: "",
    schoolLogoName: "",
  };

  // --- DOM ---
  const elDevice = document.getElementById("selDevice");
  const elVenue = document.getElementById("selVenue");
  const elResolution = document.getElementById("selResolution");
  const elWeighting = document.getElementById("selWeighting");
  const elSpeed = document.getElementById("selSpeed");
  const elSensitivity = document.getElementById("selSensitivity");
  const elSiteName = document.getElementById("inpSiteName");
  const elSchoolLogoPreview = document.getElementById("schoolLogoPreview");
  const btnPickSchoolLogo = document.getElementById("btnPickSchoolLogo");
  const btnClearSchoolLogo = document.getElementById("btnClearSchoolLogo");

  const btnRefreshDevices = document.getElementById("btnRefreshDevices");
  const btnStart = document.getElementById("btnStart");
  const btnSimulate = document.getElementById("btnSimulate");
  const btnToggleFft = document.getElementById("btnToggleFft");
  const btnToggleTarget = document.getElementById("btnToggleTarget");
  const btnTogglePeak = document.getElementById("btnTogglePeak");
  const btnToggleSpectro = document.getElementById("btnToggleSpectro");
  const btnFreeze = document.getElementById("btnFreeze");
  const btnResetPeaks = document.getElementById("btnResetPeaks");
  const btnExportReport = document.getElementById("btnExportReport");
  const btnCopyRings = document.getElementById("btnCopyRings");
  const btnClearRings = document.getElementById("btnClearRings");

  const rtaCanvas = document.getElementById("rtaCanvas");
  const rtaCtx = rtaCanvas.getContext("2d");
  const spectroCanvas = document.getElementById("spectroCanvas");
  const spectroCtx = spectroCanvas.getContext("2d");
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
      const saved = await toolkit.storage.get("rtaSettings");
      if (saved && typeof saved === "object") {
        if (saved.venueId) state.venueId = saved.venueId;
        if (saved.resolution) state.resolution = Number(saved.resolution);
        if (saved.weighting) state.weighting = saved.weighting;
        if (saved.speed) state.speed = saved.speed;
        if (saved.sensitivity) state.sensitivity = saved.sensitivity;
        if (saved.selectedDeviceId) state.selectedDeviceId = saved.selectedDeviceId;
      }
    } catch {
      // First run
    }
  }

  function saveSettings() {
    toolkit.storage
      .set("rtaSettings", {
        venueId: state.venueId,
        resolution: state.resolution,
        weighting: state.weighting,
        speed: state.speed,
        sensitivity: state.sensitivity,
        selectedDeviceId: state.selectedDeviceId,
      })
      .catch(() => {});
  }

  // --- Audio Input Device Discovery ---

  async function refreshDevices(showToast = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      elDevice.innerHTML = `<option value="">Audio input API unavailable</option>`;
      return;
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const inputs = all.filter((d) => d.kind === "audioinput");
      state.devices = inputs;

      if (!inputs.length) {
        elDevice.innerHTML = `<option value="">No microphones detected — plug in a USB mic &amp; refresh</option>`;
        state.selectedDeviceId = "";
      } else {
        const exists = inputs.some((d) => d.deviceId === state.selectedDeviceId);
        if (!exists) state.selectedDeviceId = inputs[0].deviceId;
        elDevice.innerHTML = inputs
          .map((d, idx) => {
            const label = d.label || `Audio Input ${idx + 1} (click Start Mic to reveal device name)`;
            return `<option value="${esc(d.deviceId)}" ${d.deviceId === state.selectedDeviceId ? "selected" : ""}>${esc(label)}</option>`;
          })
          .join("");
      }

      if (showToast) {
        toolkit.app.toast(
          inputs.length ? `Detected ${inputs.length} audio input device(s).` : "No audio input devices found.",
          inputs.length ? "info" : "warning"
        );
      }
    } catch (e) {
      toolkit.app.toast(`Could not list audio devices: ${e.message}`, "error");
    }
  }

  // --- Bands Initialization ---

  function rebuildBands() {
    state.bands = Dsp.buildOctaveBands(state.resolution);
    state.smoothedBands = new Float32Array(state.bands.length).fill(MIN_DB);
    state.peakBands = new Float32Array(state.bands.length).fill(MIN_DB);
  }

  function resetPeaks() {
    state.peakBands.fill(MIN_DB);
    state.analyzer.reset();
    if (state.frozen) drawRta();
  }

  // --- Mic Capture (Raw Measurement Mode) ---

  async function startMic() {
    if (state.simulating) stopSimulation();
    if (state.runningMic) {
      stopMic();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toolkit.app.toast("Microphone capture is not available in this environment.", "error");
      return;
    }

    try {
      const audioConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      };
      if (state.selectedDeviceId) {
        audioConstraints.deviceId = { exact: state.selectedDeviceId };
      }

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      } catch {
        // Fallback to default device if saved deviceId was unplugged
        delete audioConstraints.deviceId;
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.25;
      analyser.minDecibels = -100;
      analyser.maxDecibels = 0;
      source.connect(analyser);

      state.audioCtx = ctx;
      state.mediaStream = stream;
      state.analyser = analyser;
      state.sampleRate = ctx.sampleRate || 48000;
      state.rawFftDb = new Float32Array(analyser.frequencyBinCount);
      state.timeDomain = new Float32Array(analyser.fftSize);
      state.runningMic = true;
      state.frozen = false;

      // Refresh device list now that mic permission is granted (populates real USB mic names!)
      const activeTrack = stream.getAudioTracks()[0];
      const activeDevId = activeTrack?.getSettings?.().deviceId;
      if (activeDevId) state.selectedDeviceId = activeDevId;
      await refreshDevices(false);

      document.getElementById("dspSpecs").textContent =
        `FFT: ${FFT_SIZE} pts (${(state.sampleRate / FFT_SIZE).toFixed(1)} Hz/bin) • ${(state.sampleRate / 1000).toFixed(1)} kHz • Raw Mic`;

      updateControlsUI();
      toolkit.app.setTabBadge("LIVE");
      toolkit.app.toast(`RTA active on ${activeTrack?.label || "Microphone"}`, "success");
      startLoop();
    } catch (e) {
      toolkit.app.toast(`Microphone access failed: ${e.message}`, "error", 5000);
    }
  }

  function stopMic() {
    state.runningMic = false;
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach((t) => t.stop());
      state.mediaStream = null;
    }
    if (state.audioCtx) {
      state.audioCtx.close().catch(() => {});
      state.audioCtx = null;
    }
    state.analyser = null;
    stopLoopIfIdle();
    toolkit.app.setTabBadge("");
    updateControlsUI();
  }

  // --- Venue Simulator ---

  function toggleSimulate() {
    if (state.simulating) {
      stopSimulation();
      return;
    }
    if (state.runningMic) stopMic();
    state.sampleRate = 48000;
    state.simulator = new Dsp.VenueSimulator(FFT_SIZE, state.sampleRate);
    state.simulating = true;
    state.frozen = false;
    state.analyzer.reset();
    document.getElementById("dspSpecs").textContent =
      `FFT: ${FFT_SIZE} pts (5.9 Hz/bin) • 48.0 kHz • Simulated Venue Feed`;
    updateControlsUI();
    toolkit.app.setTabBadge("SIM");
    toolkit.app.toast(`Simulating ${Venues.getVenue(state.venueId).name} acoustics with periodic feedback rings.`, "info");
    startLoop();
  }

  function stopSimulation() {
    state.simulating = false;
    stopLoopIfIdle();
    toolkit.app.setTabBadge("");
    updateControlsUI();
  }

  // --- Main Real-Time Loop ---

  function startLoop() {
    if (state.rafId) return;
    const tick = (nowMs) => {
      if (!state.runningMic && !state.simulating) {
        state.rafId = null;
        return;
      }
      if (!state.frozen) {
        processAudioFrame(nowMs);
      }
      drawRta();
      if (state.showSpectro && !state.frozen) {
        drawSpectrogramSlice();
      }
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function stopLoopIfIdle() {
    if (!state.runningMic && !state.simulating && state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
      drawRta();
    }
  }

  function processAudioFrame(nowMs) {
    if (state.runningMic && state.analyser) {
      state.analyser.getFloatFrequencyData(state.rawFftDb);
      state.analyser.getFloatTimeDomainData(state.timeDomain);
      let sumSq = 0;
      let maxAbs = 0;
      for (let i = 0; i < state.timeDomain.length; i++) {
        const s = state.timeDomain[i];
        sumSq += s * s;
        const a = Math.abs(s);
        if (a > maxAbs) maxAbs = a;
      }
      const rms = Math.sqrt(sumSq / state.timeDomain.length);
      state.rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
      state.peakDb = maxAbs > 1e-6 ? 20 * Math.log10(maxAbs) : -100;
      if (state.peakDb >= -0.5) state.clipHoldUntil = nowMs + 1500;
    } else if (state.simulating) {
      const venue = Venues.getVenue(state.venueId);
      const simFrame = state.simulator.nextFrame(venue);
      state.rawFftDb = simFrame.fftDb;
      state.rmsDb = simFrame.rmsDb;
      state.peakDb = simFrame.peakDb;
    }

    const rawBands = Dsp.computeOctaveLevels(
      state.rawFftDb,
      state.sampleRate,
      FFT_SIZE,
      state.bands,
      state.weighting
    );

    const alpha = state.speed === "fast" ? 0.45 : state.speed === "slow" ? 0.08 : 0.22;
    for (let i = 0; i < rawBands.length; i++) {
      state.smoothedBands[i] = state.smoothedBands[i] * (1 - alpha) + rawBands[i] * alpha;
      if (state.smoothedBands[i] > state.peakBands[i]) {
        state.peakBands[i] = state.smoothedBands[i];
      } else if (!state.showPeak) {
        state.peakBands[i] = state.smoothedBands[i];
      }
    }

    const venue = Venues.getVenue(state.venueId);
    state.lastAnalysis = state.analyzer.analyze(
      state.rawFftDb,
      state.sampleRate,
      FFT_SIZE,
      venue,
      state.weighting,
      state.sensitivity,
      nowMs
    );

    if (nowMs - state.lastUiUpdateMs >= 140) {
      state.lastUiUpdateMs = nowMs;
      updateReadoutsAndIssues(nowMs);
    }
  }

  // --- Coordinate Mapping (Log Frequency <-> Canvas X) ---

  const PAD = { left: 46, right: 16, top: 24, bottom: 30 };

  function hzToX(hz, plotW) {
    const t = (Math.log10(Math.max(MIN_HZ, Math.min(MAX_HZ, hz))) - Math.log10(MIN_HZ)) /
      (Math.log10(MAX_HZ) - Math.log10(MIN_HZ));
    return PAD.left + t * plotW;
  }

  function xToHz(x, plotW) {
    const t = Math.max(0, Math.min(1, (x - PAD.left) / plotW));
    return Math.pow(10, Math.log10(MIN_HZ) + t * (Math.log10(MAX_HZ) - Math.log10(MIN_HZ)));
  }

  function dbToY(db, plotH) {
    const clamped = Math.max(MIN_DB, Math.min(MAX_DB, db));
    const t = (MAX_DB - clamped) / (MAX_DB - MIN_DB);
    return PAD.top + t * plotH;
  }

  function yToDb(y, plotH) {
    const t = Math.max(0, Math.min(1, (y - PAD.top) / plotH));
    return MAX_DB - t * (MAX_DB - MIN_DB);
  }

  // --- High-DPI Canvas Rendering ---

  function syncCanvasSize(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width * dpr));
    const h = Math.max(80, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { width: rect.width, height: rect.height, dpr };
  }

  function drawRta() {
    const { width, height, dpr } = syncCanvasSize(rtaCanvas);
    const ctx = rtaCtx;
    ctx.save();
    ctx.scale(dpr, dpr);

    const plotW = width - PAD.left - PAD.right;
    const plotH = height - PAD.top - PAD.bottom;

    // Background
    ctx.fillStyle = "#07080b";
    ctx.fillRect(0, 0, width, height);

    // Subtle vocal intelligibility highlight zone (1 kHz – 4 kHz)
    const vStart = hzToX(1000, plotW);
    const vEnd = hzToX(4000, plotW);
    ctx.fillStyle = "rgba(56, 189, 248, 0.04)";
    ctx.fillRect(vStart, PAD.top, vEnd - vStart, plotH);

    // Horizontal dB Grid Lines
    ctx.font = "11px Consolas, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let db = MAX_DB; db >= MIN_DB; db -= 10) {
      const y = dbToY(db, plotH);
      ctx.strokeStyle = db === -30 || db === -60 ? "rgba(255,255,255,0.11)" : "rgba(255,255,255,0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = "#6e7684";
      ctx.fillText(`${db}`, PAD.left - 7, y);
    }

    // Vertical Frequency Grid Lines
    const freqTicks = [
      [20, "20"], [31.5, "31"], [63, "63"], [125, "125"], [250, "250"], [500, "500"],
      [1000, "1k"], [2000, "2k"], [4000, "4k"], [8000, "8k"], [16000, "16k"], [20000, "20k"],
    ];
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const [hz, label] of freqTicks) {
      const x = hzToX(hz, plotW);
      ctx.strokeStyle = hz === 1000 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, PAD.top);
      ctx.lineTo(x, PAD.top + plotH);
      ctx.stroke();

      ctx.fillStyle = "#828b9b";
      ctx.fillText(label, x, PAD.top + plotH + 7);
    }

    // Build set of flagged frequencies for crimson bar coloring
    const activeRings = state.lastAnalysis?.activeRings || [];
    const broadband = state.lastAnalysis?.broadbandIssues || [];

    // Draw RTA Bars
    const nBands = state.bands.length;
    for (let i = 0; i < nBands; i++) {
      const b = state.bands[i];
      const x1 = hzToX(b.low, plotW);
      const x2 = hzToX(b.high, plotW);
      const gap = nBands > 65 ? 0.5 : 1.5;
      const barW = Math.max(1.5, x2 - x1 - gap);
      const valDb = state.smoothedBands[i];
      const yTop = dbToY(valDb, plotH);
      const barH = Math.max(0, PAD.top + plotH - yTop);

      const isFeedbackBand = activeRings.some((r) => b.fc >= r.hz * 0.88 && b.fc <= r.hz * 1.12);
      const isProblemBand = broadband.some((p) => {
        if (p.id === "zone-rumble") return b.fc <= 65;
        if (p.id === "zone-mud") return b.fc >= 120 && b.fc <= 325;
        if (p.id === "zone-boxy") return b.fc >= 390 && b.fc <= 820;
        if (p.id === "zone-harsh") return b.fc >= 1200 && b.fc <= 3250;
        if (p.id === "zone-sibilance") return b.fc >= 3900 && b.fc <= 8200;
        return false;
      });

      if (isFeedbackBand) {
        ctx.fillStyle = "#ff3131";
      } else if (isProblemBand) {
        const g = ctx.createLinearGradient(0, yTop, 0, PAD.top + plotH);
        g.addColorStop(0, "#ff4d5a");
        g.addColorStop(1, "rgba(177, 0, 15, 0.45)");
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
        g.addColorStop(0, "#ff3131");
        g.addColorStop(0.28, "#ffb000");
        g.addColorStop(0.55, "#22e564");
        g.addColorStop(1, "rgba(34, 229, 100, 0.28)");
        ctx.fillStyle = g;
      }

      ctx.fillRect(x1 + gap * 0.5, yTop, barW, barH);

      // Peak Hold cap per band
      if (state.showPeak && state.peakBands[i] > MIN_DB + 1) {
        const py = dbToY(state.peakBands[i], plotH);
        ctx.fillStyle = isFeedbackBand ? "#ff6b6b" : "#ffb000";
        ctx.fillRect(x1 + gap * 0.5, py - 1.5, barW, 2.5);
      }
    }

    // Venue Target Curve Overlay (auto-leveled to current signal energy)
    if (state.showTarget) {
      const venue = Venues.getVenue(state.venueId);
      const refDb = state.lastAnalysis && state.lastAnalysis.midRefDb > -75 ? state.lastAnalysis.midRefDb : -38;
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.75)";
      ctx.lineWidth = 1.75;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      const steps = 90;
      for (let i = 0; i <= steps; i++) {
        const hz = Math.pow(10, Math.log10(MIN_HZ) + (i / steps) * (Math.log10(MAX_HZ) - Math.log10(MIN_HZ)));
        const targetDb = refDb + Venues.interpolateTargetDb(venue, hz);
        const x = hzToX(hz, plotW);
        const y = dbToY(targetDb, plotH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // High-Resolution FFT Trace Overlay
    if (state.showFft && (state.runningMic || state.simulating || state.frozen)) {
      const binHz = state.sampleRate / FFT_SIZE;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.62)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      let started = false;
      const maxBin = state.rawFftDb.length - 1;
      for (let k = 1; k <= maxBin; k++) {
        const f = k * binHz;
        if (f < MIN_HZ || f > MAX_HZ) continue;
        const db = state.rawFftDb[k] + Dsp.weightingDb(f, state.weighting);
        const x = hzToX(f, plotW);
        const y = dbToY(db, plotH);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // On-Graph Floating Feedback Callout Markers
    activeRings.slice(0, 4).forEach((ring, idx) => {
      const rx = hzToX(ring.hz, plotW);
      const ry = Math.max(PAD.top + 16, dbToY(ring.db, plotH));

      // Vertical alert laser
      ctx.strokeStyle = "rgba(255, 49, 49, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rx, PAD.top);
      ctx.lineTo(rx, PAD.top + plotH);
      ctx.stroke();

      // Callout pill
      const label = `⚠ ${Venues.formatHz(ring.hz)} (+${ring.prominence.toFixed(0)} dB)`;
      ctx.font = "bold 11px Consolas, monospace";
      const tw = ctx.measureText(label).width + 14;
      const bx = Math.max(PAD.left + 4, Math.min(PAD.left + plotW - tw - 4, rx - tw / 2));
      const by = Math.max(PAD.top + 4, ry - 26 - idx * 2);

      ctx.fillStyle = "#b1000f";
      ctx.strokeStyle = "#ff6b6b";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 20, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, bx + tw / 2, by + 10);
    });

    // Hover Crosshair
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

        const hz = xToHz(x, plotW);
        const db = yToDb(y, plotH);
        const iso = Venues.nearestIsoBand(hz);
        const note = Venues.hzToNote(hz);
        hoverReadout.style.display = "block";
        hoverReadout.textContent = `${Venues.formatHz(hz)} (${note})  •  GEQ: ${Venues.formatHz(iso)}  •  ${db.toFixed(1)} dB`;
      } else {
        hoverReadout.style.display = "none";
      }
    }

    // Plot Border
    ctx.strokeStyle = "#282c36";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD.left, PAD.top, plotW, plotH);

    ctx.restore();
  }

  /** Scrolling waterfall spectrogram strip (highlights sustained feedback rings as glowing vertical streaks). */
  function drawSpectrogramSlice() {
    const { width, height, dpr } = syncCanvasSize(spectroCanvas);
    const w = spectroCanvas.width;
    const h = spectroCanvas.height;
    const ctx = spectroCtx;

    // Scroll existing image down by 2px
    ctx.drawImage(spectroCanvas, 0, 0, w, h - 2, 0, 2, w, h - 2);

    const plotLeft = Math.floor(PAD.left * dpr);
    const plotW = Math.floor((width - PAD.left - PAD.right) * dpr);
    const binHz = state.sampleRate / FFT_SIZE;

    ctx.fillStyle = "#050608";
    ctx.fillRect(0, 0, w, 2);

    for (let px = 0; px < plotW; px += 2) {
      const t = px / plotW;
      const hz = Math.pow(10, Math.log10(MIN_HZ) + t * (Math.log10(MAX_HZ) - Math.log10(MIN_HZ)));
      const bin = Math.min(state.rawFftDb.length - 1, Math.max(1, Math.round(hz / binHz)));
      const db = state.rawFftDb[bin] + Dsp.weightingDb(hz, state.weighting);
      const norm = Math.max(0, Math.min(1, (db - MIN_DB) / (MAX_DB - MIN_DB)));

      let r = 8, g = 10, b = 16;
      if (norm > 0.78) {
        r = 255; g = Math.round(60 + (1 - norm) * 200); b = 60;
      } else if (norm > 0.52) {
        r = Math.round(255 * ((norm - 0.52) / 0.26)); g = 185; b = 20;
      } else if (norm > 0.25) {
        r = 12; g = Math.round(190 * ((norm - 0.25) / 0.27)); b = 120;
      }
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(plotLeft + px, 0, 2, 2);
    }
  }

  // --- UI Meters, Problem List & Ring Log ---

  function updateReadoutsAndIssues(nowMs) {
    const a = state.lastAnalysis;
    const active = state.runningMic || state.simulating;

    document.getElementById("valRms").textContent = active && state.rmsDb > -95 ? `${state.rmsDb.toFixed(1)} dBFS` : "-∞ dBFS";
    document.getElementById("valPeak").textContent = `Peak: ${active && state.peakDb > -95 ? `${state.peakDb.toFixed(1)} dBFS` : "-∞ dBFS"}`;
    document.getElementById("clipPill").classList.toggle("lit", nowMs < state.clipHoldUntil);

    if (a && a.dominantHz) {
      document.getElementById("valDomFreq").textContent = Venues.formatHz(a.dominantHz);
      document.getElementById("valDomBand").textContent =
        `GEQ: ${Venues.formatHz(Venues.nearestIsoBand(a.dominantHz))} (${Venues.hzToNote(a.dominantHz)})`;
    } else {
      document.getElementById("valDomFreq").textContent = "—";
      document.getElementById("valDomBand").textContent = "ISO Band: —";
    }

    const ringCount = a ? a.activeRings.length : 0;
    document.getElementById("valFeedbackCount").textContent = String(ringCount);
    document.getElementById("cardFeedback").classList.toggle("alert", ringCount > 0);
    document.getElementById("valFeedbackTop").textContent =
      ringCount > 0 ? `Ringing at ${Venues.formatHz(a.activeRings[0].hz)}` : "No ringing detected";

    if (a && a.clarityScore !== null) {
      document.getElementById("valClarity").textContent = `${a.clarityScore}/100`;
      document.getElementById("valClaritySub").textContent = a.clarityLabel;
    } else {
      document.getElementById("valClarity").textContent = "—";
      document.getElementById("valClaritySub").textContent = "1–4 kHz vs Low-Mid";
    }

    renderIssuesList();
    renderRingHistory();
  }

  function renderIssuesList() {
    const container = document.getElementById("activeIssuesList");
    const countPill = document.getElementById("activeIssuesCount");
    const venue = Venues.getVenue(state.venueId);
    const issues = state.lastAnalysis ? state.lastAnalysis.allIssues : [];

    countPill.textContent = String(issues.length);
    countPill.classList.toggle("danger", issues.some((i) => i.type === "feedback"));

    let html = `<div class="venue-box"><strong>${esc(venue.name)}:</strong> ${esc(venue.advice)}</div>`;

    if (!state.runningMic && !state.simulating) {
      html += `<div class="empty-note">Start your microphone (or click <strong>Simulate Venue</strong>) to monitor live audio and detect problem frequencies.</div>`;
    } else if (issues.length === 0) {
      html += `<div class="empty-note" style="color:var(--green);">Spectrum looks balanced for this venue profile — no active feedback rings or excessive buildup detected.</div>`;
    } else {
      html += issues
        .map((it) => {
          const sevClass =
            it.type === "feedback" ? "severity-feedback" : it.type === "rumble" ? "severity-info" : "severity-warn";
          const badgeClass =
            it.type === "feedback"
              ? "sev-feedback"
              : it.type === "harsh"
              ? "sev-harsh"
              : it.type === "rumble"
              ? "sev-rumble"
              : "sev-mud";
          return `
            <div class="issue-item ${sevClass}">
              <div class="issue-top">
                <span class="issue-freq">${esc(it.title)}</span>
                <span class="sev-badge ${badgeClass}">${esc(it.badge)}</span>
              </div>
              <div class="issue-desc">${esc(it.description)}</div>
              <div class="issue-fix">EQ Fix: ${esc(it.fix)}</div>
            </div>
          `;
        })
        .join("");
    }
    container.innerHTML = html;
  }

  function renderRingHistory() {
    const container = document.getElementById("ringHistoryList");
    const countPill = document.getElementById("ringLogCount");
    const history = state.analyzer.ringHistory;

    countPill.textContent = String(history.length);
    countPill.classList.toggle("danger", history.length > 0);

    if (!history.length) {
      container.innerHTML = `<div class="empty-note">Sustained narrow-band feedback rings will be locked and logged here with exact Hz and notch EQ suggestions.</div>`;
      return;
    }

    container.innerHTML = history
      .map(
        (r) => `
      <div class="issue-item severity-feedback">
        <div class="issue-top">
          <span class="issue-freq">${esc(Venues.formatHz(r.hz))} <span style="font-weight:500;color:var(--muted);font-size:12px;">(${esc(r.note)})</span></span>
          <span style="font-family:var(--mono);font-size:11px;color:var(--muted);">${esc(r.timestamp)} • +${r.prominence.toFixed(1)} dB</span>
        </div>
        <div class="issue-fix">${esc(r.fix)}</div>
      </div>
    `
      )
      .join("");
  }

  function updateControlsUI() {
    btnStart.className = state.runningMic ? "btn btn-live" : "btn btn-primary";
    btnStart.textContent = state.runningMic ? "Stop Mic RTA" : "Start Mic RTA";

    btnSimulate.className = state.simulating ? "btn btn-sim-active" : "btn";
    btnSimulate.textContent = state.simulating ? "Stop Simulation" : "Simulate Venue";

    const pill = document.getElementById("statusPill");
    const text = document.getElementById("statusText");
    if (state.runningMic) {
      pill.className = "status-pill live";
      text.textContent = state.frozen ? "Mic Frozen" : "Live Mic";
    } else if (state.simulating) {
      pill.className = "status-pill sim";
      text.textContent = state.frozen ? "Sim Frozen" : "Simulated Venue";
    } else {
      pill.className = "status-pill";
      text.textContent = "Idle";
    }

    btnToggleFft.classList.toggle("btn-active", state.showFft);
    btnToggleTarget.classList.toggle("btn-active", state.showTarget);
    btnTogglePeak.classList.toggle("btn-active", state.showPeak);
    btnToggleSpectro.classList.toggle("btn-active", state.showSpectro);
    btnFreeze.classList.toggle("btn-active", state.frozen);
    btnFreeze.textContent = state.frozen ? "Unfreeze" : "Freeze";
    document.getElementById("spectroWrap").classList.toggle("visible", state.showSpectro);
  }

  // --- School / Venue Logo Selection ---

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
      const mime = mimeFromPath(res.path);
      state.schoolLogoDataUrl = `data:${mime};base64,${fileData.base64}`;
      const parts = res.path.split(/[\\/]/);
      state.schoolLogoName = parts[parts.length - 1] || "logo";
      updateSchoolLogoUI();
      toolkit.app.toast(`Added venue logo: ${state.schoolLogoName}`, "success");
    } catch (e) {
      toolkit.app.toast(`Could not load logo image: ${e.message}`, "error");
    }
  }

  function clearSchoolLogo() {
    state.schoolLogoDataUrl = "";
    state.schoolLogoName = "";
    updateSchoolLogoUI();
  }

  // --- Export Branded 4K UHD (3840x2160) Text-Report JPG ---

  async function exportEqReport() {
    const venue = Venues.getVenue(state.venueId);
    const siteName = (elSiteName?.value || "").trim();
    const selectedOpt = elDevice.options[elDevice.selectedIndex];
    const deviceLabel = state.simulating
      ? "Simulated Venue Feed"
      : selectedOpt?.textContent || "Measurement Microphone";
    const now = new Date();
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const safeSite = siteName ? siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : state.venueId;

    try {
      const res = await toolkit.files.saveFileDialog({
        defaultName: `formetco-rta-4k-${safeSite}-${dateStamp}.jpg`,
        filters: ["JPEG Image (*.jpg;*.jpeg)", "All files (*.*)"],
      });
      if (res.canceled || !res.path) return;

      const outPath = res.path.toLowerCase().endsWith(".jpg") || res.path.toLowerCase().endsWith(".jpeg")
        ? res.path
        : `${res.path}.jpg`;

      const snapshot = {
        moduleVersion: window.toolkit?.manifest?.version || "1.2.5",
        siteName,
        schoolLogoDataUrl: state.schoolLogoDataUrl,
        venue,
        deviceLabel,
        timestamp: now.toLocaleString(),
        resolution: state.resolution,
        weighting: state.weighting,
        fftSize: FFT_SIZE,
        sampleRate: state.sampleRate,
        rmsDb: state.rmsDb,
        peakDb: state.peakDb,
        analysis: state.lastAnalysis,
        ringHistory: [...state.analyzer.ringHistory],
      };

      const jpgBase64 = await window.RtaReportExporter.renderJpegBase64(snapshot);
      await toolkit.files.writeBase64(outPath, jpgBase64);
      toolkit.app.toast(`Exported 4K (3840x2160) JPG report to ${outPath}`, "success");
    } catch (e) {
      toolkit.app.toast(`Export failed: ${e.message}`, "error", 5000);
    }
  }

  // --- Wire Events ---

  function bindEvents() {
    btnRefreshDevices.addEventListener("click", () => refreshDevices(true));

    elDevice.addEventListener("change", async () => {
      state.selectedDeviceId = elDevice.value;
      saveSettings();
      if (state.runningMic) {
        stopMic();
        await startMic();
      }
    });

    elVenue.addEventListener("change", () => {
      state.venueId = elVenue.value;
      saveSettings();
      renderIssuesList();
      drawRta();
    });

    elResolution.addEventListener("change", () => {
      state.resolution = Number(elResolution.value);
      rebuildBands();
      saveSettings();
      drawRta();
    });

    elWeighting.addEventListener("change", () => {
      state.weighting = elWeighting.value;
      resetPeaks();
      saveSettings();
    });

    elSpeed.addEventListener("change", () => {
      state.speed = elSpeed.value;
      saveSettings();
    });

    elSensitivity.addEventListener("change", () => {
      state.sensitivity = elSensitivity.value;
      saveSettings();
    });

    btnStart.addEventListener("click", startMic);
    btnSimulate.addEventListener("click", toggleSimulate);

    btnToggleFft.addEventListener("click", () => {
      state.showFft = !state.showFft;
      updateControlsUI();
      drawRta();
    });
    btnToggleTarget.addEventListener("click", () => {
      state.showTarget = !state.showTarget;
      updateControlsUI();
      drawRta();
    });
    btnTogglePeak.addEventListener("click", () => {
      state.showPeak = !state.showPeak;
      updateControlsUI();
      drawRta();
    });
    btnToggleSpectro.addEventListener("click", () => {
      state.showSpectro = !state.showSpectro;
      updateControlsUI();
    });
    btnFreeze.addEventListener("click", () => {
      state.frozen = !state.frozen;
      updateControlsUI();
      drawRta();
    });
    btnResetPeaks.addEventListener("click", resetPeaks);
    btnExportReport.addEventListener("click", exportEqReport);
    btnPickSchoolLogo.addEventListener("click", pickSchoolLogo);
    btnClearSchoolLogo.addEventListener("click", clearSchoolLogo);

    btnCopyRings.addEventListener("click", async () => {
      const history = state.analyzer.ringHistory;
      if (!history.length) {
        toolkit.app.toast("No feedback rings logged yet.", "warning");
        return;
      }
      const txt = history
        .map((r) => `[${r.timestamp}] ${Venues.formatHz(r.hz)} (${r.note}) — ${r.fix}`)
        .join("\n");
      await toolkit.clipboard.copy(txt);
      toolkit.app.toast("Copied caught feedback frequencies to clipboard.", "success");
    });

    btnClearRings.addEventListener("click", () => {
      state.analyzer.clearHistory();
      renderRingHistory();
    });

    rtaCanvas.addEventListener("mousemove", (e) => {
      const rect = rtaCanvas.getBoundingClientRect();
      state.hoverPos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (!state.runningMic && !state.simulating) drawRta();
    });

    rtaCanvas.addEventListener("mouseleave", () => {
      state.hoverPos = null;
      hoverReadout.style.display = "none";
      if (!state.runningMic && !state.simulating) drawRta();
    });

    window.addEventListener("resize", drawRta);
    window.addEventListener("beforeunload", () => {
      stopMic();
      stopSimulation();
    });
  }

  // --- Boot ---

  async function init() {
    await loadSavedSettings();
    elVenue.innerHTML = Venues.VENUES.map(
      (v) => `<option value="${esc(v.id)}" ${v.id === state.venueId ? "selected" : ""}>${esc(v.name)}</option>`
    ).join("");
    elResolution.value = String(state.resolution);
    elWeighting.value = state.weighting;
    elSpeed.value = state.speed;
    elSensitivity.value = state.sensitivity;

    rebuildBands();
    bindEvents();
    await refreshDevices(false);
    updateControlsUI();
    renderIssuesList();
    renderRingHistory();
    drawRta();
  }

  init();
})();
