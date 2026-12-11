/**
 * Formetco TSE — Audio Test Suite Controller
 * Signal Generators + Local Portable Storage Music Player.
 */
(function () {
  "use strict";

  const Engine = window.AudioSuiteEngine;
  const Store = window.AudioTrackStore;

  const musicAudio = document.createElement("audio");
  musicAudio.preload = "auto";
  musicAudio.crossOrigin = "anonymous";
  Engine.registerMusicElement(musicAudio);

  const state = {
    outputs: [],
    selectedOutputId: "",
    masterVol: 75,
    masterMuted: false,
    channelRoute: "stereo",

    // Stored local tracks
    tracks: [],
    currentTrackId: null,
    currentObjectUrl: null,
    isPlayingTrack: false,
    isScrubbing: false,
    loopMode: "off", // "off" | "one" | "all"
    trackVol: 85,
  };

  // --- DOM Elements ---
  const btnStopAll = document.getElementById("btnStopAll");
  const elActivePill = document.getElementById("activeSourcesPill");
  const elActiveText = document.getElementById("activeSourcesText");

  const selAudioOutput = document.getElementById("selAudioOutput");
  const btnRefreshOutputs = document.getElementById("btnRefreshOutputs");
  const btnUnlockOutputs = document.getElementById("btnUnlockOutputs");
  const elOutputRouteHint = document.getElementById("outputRouteHint");
  const selChannelRoute = document.getElementById("selChannelRoute");

  const btnMasterMute = document.getElementById("btnMasterMute");
  const rngMasterVol = document.getElementById("rngMasterVol");
  const valMasterVol = document.getElementById("valMasterVol");
  const meterCanvas = document.getElementById("masterMeterCanvas");

  // Sweep DOM
  const cardSweep = document.getElementById("cardSweep");
  const btnSweepToggle = document.getElementById("btnSweepToggle");
  const valSweepFreq = document.getElementById("valSweepFreq");
  const sweepProgressFill = document.getElementById("sweepProgressFill");
  const valSweepState = document.getElementById("valSweepState");
  const valSweepTime = document.getElementById("valSweepTime");
  const inpSweepStart = document.getElementById("inpSweepStart");
  const inpSweepEnd = document.getElementById("inpSweepEnd");
  const inpSweepDur = document.getElementById("inpSweepDur");
  const selSweepScale = document.getElementById("selSweepScale");
  const chkSweepLoop = document.getElementById("chkSweepLoop");
  const selSweepGap = document.getElementById("selSweepGap");
  const rngSweepGain = document.getElementById("rngSweepGain");
  const valSweepGain = document.getElementById("valSweepGain");

  // Pink & White & Sine DOM
  const cardPink = document.getElementById("cardPink");
  const btnPinkToggle = document.getElementById("btnPinkToggle");
  const selPinkBand = document.getElementById("selPinkBand");
  const rngPinkGain = document.getElementById("rngPinkGain");
  const valPinkGain = document.getElementById("valPinkGain");

  const cardWhite = document.getElementById("cardWhite");
  const btnWhiteToggle = document.getElementById("btnWhiteToggle");
  const rngWhiteGain = document.getElementById("rngWhiteGain");
  const valWhiteGain = document.getElementById("valWhiteGain");

  const inpSineFreq = document.getElementById("inpSineFreq");
  const valSineFreq = document.getElementById("valSineFreq");
  const rngSineGain = document.getElementById("rngSineGain");
  const btnSineToggle = document.getElementById("btnSineToggle");

  // Music Player DOM
  const playerDropZone = document.getElementById("playerDropZone");
  const fileAudioInput = document.getElementById("fileAudioInput");
  const btnAddTracks = document.getElementById("btnAddTracks");
  const btnRefreshFolder = document.getElementById("btnRefreshFolder");
  const btnOpenStorageFolder = document.getElementById("btnOpenStorageFolder");
  const btnClearTracks = document.getElementById("btnClearTracks");
  const valLibraryStats = document.getElementById("valLibraryStats");
  const transferBar = document.getElementById("transferBar");
  const transferText = document.getElementById("transferText");

  const npTitle = document.getElementById("npTitle");
  const npSub = document.getElementById("npSub");
  const npSourceBadge = document.getElementById("npSourceBadge");
  const valTrackElapsed = document.getElementById("valTrackElapsed");
  const valTrackDuration = document.getElementById("valTrackDuration");
  const rngTrackSeek = document.getElementById("rngTrackSeek");
  const btnTrackPrev = document.getElementById("btnTrackPrev");
  const btnTrackPlayPause = document.getElementById("btnTrackPlayPause");
  const btnTrackStop = document.getElementById("btnTrackStop");
  const btnTrackNext = document.getElementById("btnTrackNext");
  const btnTrackLoop = document.getElementById("btnTrackLoop");
  const rngTrackVol = document.getElementById("rngTrackVol");
  const valTrackVol = document.getElementById("valTrackVol");
  const playlistList = document.getElementById("playlistList");

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function formatFreq(hz) {
    const f = Number(hz) || 0;
    if (f >= 1000) return `${(f / 1000).toFixed(2)} kHz`;
    return `${Math.round(f)} Hz`;
  }

  function getCurrentTrack() {
    return state.tracks.find((t) => t.id === state.currentTrackId) || null;
  }

  function setTransferBanner(text) {
    if (text) {
      transferText.textContent = text;
      transferBar.style.display = "flex";
    } else {
      transferBar.style.display = "none";
    }
  }

  // --- Active Sources Status Indicator ---

  function updateActiveStatusUI() {
    const flags = Engine.getActiveFlags();
    const activeNames = [];
    if (flags.sweep) activeNames.push("Sweep");
    if (flags.pink) activeNames.push("Pink Noise");
    if (flags.white) activeNames.push("White Noise");
    if (flags.sine) activeNames.push(`Sine ${inpSineFreq.value} Hz`);
    if (state.isPlayingTrack) activeNames.push("Music");

    cardSweep.classList.toggle("running", flags.sweep);
    btnSweepToggle.textContent = flags.sweep ? "Stop Sweep" : "Play Sweep";
    btnSweepToggle.className = flags.sweep ? "btn btn-active-gen btn-play-gen" : "btn btn-primary btn-play-gen";

    cardPink.classList.toggle("running", flags.pink);
    btnPinkToggle.textContent = flags.pink ? "Stop Pink" : "Play Pink";
    btnPinkToggle.className = flags.pink ? "btn btn-active-gen btn-play-gen" : "btn btn-primary btn-play-gen";

    cardWhite.classList.toggle("running", flags.white || flags.sine);
    btnWhiteToggle.textContent = flags.white ? "Stop White" : "Play White";
    btnWhiteToggle.className = flags.white ? "btn btn-active-gen btn-play-gen" : "btn btn-primary btn-play-gen";

    btnSineToggle.textContent = flags.sine ? "Stop Tone" : "Play Tone";
    btnSineToggle.className = flags.sine ? "btn btn-active-gen btn-sm-h" : "btn btn-sm-h";

    if (state.masterMuted && activeNames.length > 0) {
      elActivePill.className = "active-pill muted";
      elActiveText.textContent = `MUTED (${activeNames.join(" + ")})`;
      toolkit.app.setTabBadge("MUTE");
    } else if (activeNames.length > 0) {
      elActivePill.className = "active-pill live";
      elActiveText.textContent = `LIVE: ${activeNames.join(" + ")}`;
      toolkit.app.setTabBadge("LIVE");
    } else {
      elActivePill.className = "active-pill";
      elActiveText.textContent = "All Outputs Silent";
      toolkit.app.setTabBadge("");
    }
  }

  // --- Audio Output Device Discovery & Selection ---

  async function refreshAudioOutputs(requestPermission = false, showToast = false) {
    try {
      const res = await Engine.listOutputDevices(requestPermission);
      state.outputs = res.devices || [];

      if (!state.outputs.length) {
        selAudioOutput.innerHTML = `<option value="">System Default Audio Output</option>`;
        elOutputRouteHint.textContent = "Routing via System Default audio output";
      } else {
        const exists = state.outputs.some((d) => d.deviceId === state.selectedOutputId);
        if (!exists) state.selectedOutputId = state.outputs[0].deviceId;

        selAudioOutput.innerHTML = state.outputs
          .map(
            (d) =>
              `<option value="${esc(d.deviceId)}" ${d.deviceId === state.selectedOutputId ? "selected" : ""}>${esc(d.label)}</option>`
          )
          .join("");

        const sel = state.outputs.find((d) => d.deviceId === state.selectedOutputId);
        elOutputRouteHint.textContent = sel
          ? `Output routed to: ${sel.label}`
          : "Routing via System Default audio output";
      }

      btnUnlockOutputs.style.display = res.labelsHidden ? "inline-flex" : "none";

      if (showToast) {
        toolkit.app.toast(`Detected ${state.outputs.length} audio output device(s).`, "info");
      }
    } catch (e) {
      toolkit.app.toast(`Could not list audio outputs: ${e.message}`, "error");
    }
  }

  async function applySelectedOutput() {
    state.selectedOutputId = selAudioOutput.value;
    const sel = state.outputs.find((d) => d.deviceId === state.selectedOutputId);
    const label = sel ? sel.label : "System Default Output";
    const r = await Engine.setOutputDevice(state.selectedOutputId);
    if (r.ok) {
      elOutputRouteHint.textContent = `Output routed to: ${label}`;
      toolkit.app.toast(`Audio output switched to: ${label}`, "success", 2400);
    } else {
      elOutputRouteHint.textContent = `Output routing notice: ${r.error}`;
      toolkit.app.toast(`Output routing notice: ${r.error}`, "warning", 4000);
    }
  }

  // --- Master Volume, Mute & Panic STOP ALL AUDIO ---

  function syncMasterVolumeUI() {
    valMasterVol.textContent = state.masterMuted
      ? "MUTED"
      : `${state.masterVol}% (${Engine.pctToDbLabel(state.masterVol)})`;
    btnMasterMute.classList.toggle("is-muted", state.masterMuted);
    btnMasterMute.textContent = state.masterMuted ? "UNMUTE" : "MUTE";
  }

  function stopAllAudio(showToast = true) {
    Engine.stopAllGenerators();
    stopTrackPlayback();
    resetSweepReadout();
    updateActiveStatusUI();
    if (showToast) {
      toolkit.app.toast("All audio stopped.", "warning", 1800);
    }
  }

  // --- Live Stereo L/R Output Peak/RMS Meter Loop ---

  let peakHoldL = 0;
  let peakHoldR = 0;

  function drawMasterMeter() {
    const w = meterCanvas.clientWidth || 300;
    const h = 22;
    if (meterCanvas.width !== w) meterCanvas.width = w;
    const ctx = meterCanvas.getContext("2d");

    const { rmsL, rmsR, peakL, peakR } = Engine.readMeterLevels();
    const toNorm = (amp) => {
      if (amp <= 0.0001) return 0;
      const db = 20 * Math.log10(amp);
      return Math.max(0, Math.min(1, (db + 60) / 60));
    };

    const nL = toNorm(rmsL);
    const nR = toNorm(rmsR);
    const pL = toNorm(peakL);
    const pR = toNorm(peakR);
    peakHoldL = Math.max(pL, peakHoldL - 0.012);
    peakHoldR = Math.max(pR, peakHoldR - 0.012);

    ctx.fillStyle = "#08090c";
    ctx.fillRect(0, 0, w, h);

    const drawChannel = (y, barH, level, peak, label) => {
      const labelW = 18;
      const trackX = labelW;
      const trackW = w - labelW - 4;

      ctx.fillStyle = "#666e7d";
      ctx.font = "700 9px Consolas, monospace";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 5, y + barH / 2 + 0.5);

      ctx.fillStyle = "#161922";
      ctx.fillRect(trackX, y, trackW, barH);

      const fillW = Math.round(trackW * level);
      if (fillW > 0) {
        const grad = ctx.createLinearGradient(trackX, 0, trackX + trackW, 0);
        grad.addColorStop(0.0, "#16a34a");
        grad.addColorStop(0.72, "#22e564");
        grad.addColorStop(0.88, "#ffb000");
        grad.addColorStop(1.0, "#ff3131");
        ctx.fillStyle = grad;
        ctx.fillRect(trackX, y, fillW, barH);
      }

      if (peak > 0.02) {
        const px = trackX + Math.min(trackW - 2, Math.round(trackW * peak));
        ctx.fillStyle = peak > 0.94 ? "#ff3131" : "#ffffff";
        ctx.fillRect(px, y, 2, barH);
      }
    };

    drawChannel(3, 6, nL, peakHoldL, "L");
    drawChannel(13, 6, nR, peakHoldR, "R");

    requestAnimationFrame(drawMasterMeter);
  }

  // --- Sweep Generator Controls ---

  function resetSweepReadout() {
    const fStart = Number(inpSweepStart.value) || 20;
    const dur = Number(inpSweepDur.value) || 5;
    const scaleText = selSweepScale.options[selSweepScale.selectedIndex]?.textContent || "Logarithmic (Up)";
    valSweepFreq.textContent = formatFreq(fStart);
    sweepProgressFill.style.width = "0%";
    valSweepState.textContent = `Ready — ${scaleText}`;
    valSweepTime.textContent = `0.0 / ${dur.toFixed(1)} s`;
  }

  function startSweepFromUI() {
    const startFreq = Math.max(10, Math.min(22000, Number(inpSweepStart.value) || 20));
    const endFreq = Math.max(10, Math.min(22000, Number(inpSweepEnd.value) || 20000));
    const durationSec = Math.max(0.5, Math.min(60, Number(inpSweepDur.value) || 5));
    const scale = selSweepScale.value;
    const loop = chkSweepLoop.checked;
    const gapSec = Number(selSweepGap.value) || 0;
    const gainDb = Number(rngSweepGain.value);

    Engine.startSweep({
      startFreq,
      endFreq,
      durationSec,
      scale,
      loop,
      gapSec,
      gainDb,
      onProgress: ({ freq, progress, elapsed, duration, inGap }) => {
        valSweepFreq.textContent = inGap ? "GAP…" : formatFreq(freq);
        sweepProgressFill.style.width = `${Math.round(progress * 100)}%`;
        valSweepState.textContent = inGap
          ? "Loop gap pause…"
          : loop
          ? "Sweeping (Loop ON)"
          : "Sweeping (Single-Shot)";
        valSweepTime.textContent = `${elapsed.toFixed(1)} / ${duration.toFixed(1)} s`;
      },
      onEnded: () => {
        resetSweepReadout();
        updateActiveStatusUI();
      },
    });
    updateActiveStatusUI();
  }

  function toggleSweep() {
    if (Engine.getActiveFlags().sweep) {
      Engine.stopSweep();
      resetSweepReadout();
      updateActiveStatusUI();
    } else {
      startSweepFromUI();
    }
  }

  // --- Portable Local Storage Folder Track Operations ---

  async function refreshStoredTracks(showToast = false) {
    try {
      const list = await Store.listStoredTracks();
      state.tracks = list;
      if (state.currentTrackId && !state.tracks.some((t) => t.id === state.currentTrackId)) {
        stopTrackPlayback();
        resetLoadedAudioSrc();
      }
      if (!state.currentTrackId && state.tracks.length) {
        state.currentTrackId = state.tracks[0].id;
      }
      renderPlaylist();
      updatePlayerTransportUI();
      if (showToast) {
        toolkit.app.toast(`Loaded ${state.tracks.length} track(s) from tool storage.`, "info");
      }
    } catch (e) {
      toolkit.app.toast(`Could not read storage folder: ${e.message}`, "error");
    }
  }

  async function handleAddFiles(files) {
    if (!files || !files.length) return;
    btnAddTracks.disabled = true;
    try {
      const added = await Store.importFilesToStorage(files, (msg) => setTransferBanner(msg));
      if (!added.length) return;
      await refreshStoredTracks(false);
      if (!state.currentTrackId && added[0]) {
        state.currentTrackId = added[0].id;
        updatePlayerTransportUI();
        renderPlaylist();
      }
      toolkit.app.toast(
        `Saved ${added.length} audio file(s) into the tool's storage folder.`,
        "success",
        3000
      );
    } catch (e) {
      toolkit.app.toast(`Could not import audio file: ${e.message}`, "error", 5000);
    } finally {
      setTransferBanner("");
      btnAddTracks.disabled = false;
    }
  }

  async function removeStoredTrack(track) {
    if (!track) return;
    try {
      if (state.currentTrackId === track.id) {
        stopTrackPlayback();
        resetLoadedAudioSrc();
      }
      await Store.deleteStoredTrack(track);
      state.tracks = state.tracks.filter((t) => t.id !== track.id);
      if (!state.currentTrackId && state.tracks.length) {
        state.currentTrackId = state.tracks[0].id;
      }
      renderPlaylist();
      updatePlayerTransportUI();
      toolkit.app.toast(`Deleted '${track.title}' from tool storage.`, "info", 2000);
    } catch (e) {
      toolkit.app.toast(`Could not delete track: ${e.message}`, "error");
    }
  }

  function resetLoadedAudioSrc() {
    if (state.currentObjectUrl) {
      URL.revokeObjectURL(state.currentObjectUrl);
      state.currentObjectUrl = null;
    }
    musicAudio.removeAttribute("src");
    musicAudio.load();
    state.currentTrackId = null;
  }

  // --- Music Player Rendering & Transport ---

  function renderPlaylist() {
    const count = state.tracks.length;
    const totalBytes = state.tracks.reduce((acc, t) => acc + (t.sizeBytes || 0), 0);
    valLibraryStats.textContent = `${count} track${count === 1 ? "" : "s"} stored${count ? ` (${Store.formatBytes(totalBytes)})` : ""}`;

    if (!count) {
      playlistList.innerHTML = `
        <div class="playlist-empty">
          No audio files stored yet. Click <strong>+ Add Audio Files</strong> or drag &amp; drop MP3 / WAV / FLAC / M4A files here to copy them into the tool's storage folder.
        </div>
      `;
      return;
    }

    playlistList.innerHTML = state.tracks
      .map((t, idx) => {
        const isCurrent = t.id === state.currentTrackId;
        const metaParts = [t.format, t.sizeLabel, "Copied to App Storage"].filter(Boolean).join(" • ");
        const idxIcon = isCurrent && state.isPlayingTrack ? "▶" : String(idx + 1);
        return `
          <div class="track-row ${isCurrent ? "active" : ""}" data-track-id="${esc(t.id)}">
            <div class="track-index">${idxIcon}</div>
            <div class="track-info">
              <div class="track-name">${esc(t.title)}</div>
              <div class="track-meta">${esc(metaParts)}</div>
            </div>
            <span class="source-badge uploaded">STORED</span>
            <span class="track-dur">${t.durationSec ? formatTime(t.durationSec) : "--:--"}</span>
            <button class="btn btn-del-track" data-del-track="${esc(t.id)}" title="Delete copy from tool storage">Remove</button>
          </div>
        `;
      })
      .join("");

    playlistList.querySelectorAll(".track-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("[data-del-track]")) return;
        playTrackById(row.getAttribute("data-track-id"));
      });
    });

    playlistList.querySelectorAll("[data-del-track]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-del-track");
        const track = state.tracks.find((t) => t.id === id);
        await removeStoredTrack(track);
      });
    });
  }

  function updatePlayerTransportUI() {
    const track = getCurrentTrack();
    if (track) {
      npTitle.textContent = track.title;
      npSub.textContent = `${track.format}${track.sizeLabel ? ` • ${track.sizeLabel}` : ""} • Saved in tool storage folder`;
      npSourceBadge.style.display = "inline-block";
      rngTrackSeek.disabled = false;
    } else {
      npTitle.textContent = "No Track Selected";
      npSub.textContent = "Add MP3, WAV, FLAC, M4A, or OGG files — copies are saved inside this tool's storage folder";
      npSourceBadge.style.display = "none";
      rngTrackSeek.disabled = true;
      rngTrackSeek.value = "0";
      valTrackElapsed.textContent = "00:00";
      valTrackDuration.textContent = "00:00";
    }

    btnTrackPlayPause.textContent = state.isPlayingTrack ? "⏸ Pause" : "▶ Play";
    btnTrackPlayPause.className = state.isPlayingTrack
      ? "btn btn-active-gen btn-transport-main"
      : "btn btn-primary btn-transport-main";

    if (state.loopMode === "one") {
      btnTrackLoop.textContent = "Loop: Track (1)";
      btnTrackLoop.className = "btn btn-loop loop-one";
    } else if (state.loopMode === "all") {
      btnTrackLoop.textContent = "Loop: Playlist";
      btnTrackLoop.className = "btn btn-loop loop-all";
    } else {
      btnTrackLoop.textContent = "Loop: Off";
      btnTrackLoop.className = "btn btn-loop";
    }
  }

  async function playTrackById(trackId) {
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track) return;

    try {
      Engine.prepareForMusicPlayback();
      if (state.selectedOutputId) {
        await Engine.setOutputDevice(state.selectedOutputId);
      }

      if (state.currentTrackId !== track.id || !musicAudio.src) {
        if (state.currentObjectUrl) {
          URL.revokeObjectURL(state.currentObjectUrl);
          state.currentObjectUrl = null;
        }
        const blobUrl = await Store.resolveTrackBlobUrl(track);
        state.currentObjectUrl = blobUrl;
        state.currentTrackId = track.id;
        musicAudio.src = blobUrl;
        musicAudio.currentTime = 0;
      }

      musicAudio.loop = state.loopMode === "one";
      await musicAudio.play();
      state.isPlayingTrack = true;
      updatePlayerTransportUI();
      renderPlaylist();
      updateActiveStatusUI();
    } catch (e) {
      toolkit.app.toast(`Could not play '${track.title}': ${e.message}`, "error", 4500);
    }
  }

  async function togglePlayPauseTrack() {
    if (!state.tracks.length) {
      toolkit.app.toast("Add an audio file first to play.", "info");
      return;
    }

    if (state.isPlayingTrack) {
      musicAudio.pause();
      state.isPlayingTrack = false;
      updatePlayerTransportUI();
      renderPlaylist();
      updateActiveStatusUI();
      return;
    }

    if (state.currentTrackId && musicAudio.src) {
      Engine.prepareForMusicPlayback();
      await musicAudio.play();
      state.isPlayingTrack = true;
      updatePlayerTransportUI();
      renderPlaylist();
      updateActiveStatusUI();
    } else {
      await playTrackById(state.tracks[0].id);
    }
  }

  function stopTrackPlayback() {
    musicAudio.pause();
    try {
      musicAudio.currentTime = 0;
    } catch {}
    state.isPlayingTrack = false;
    valTrackElapsed.textContent = "00:00";
    rngTrackSeek.value = "0";
    updatePlayerTransportUI();
    renderPlaylist();
    updateActiveStatusUI();
  }

  function stepTrack(delta) {
    if (!state.tracks.length) return;
    const curIdx = state.tracks.findIndex((t) => t.id === state.currentTrackId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + delta + state.tracks.length) % state.tracks.length;
    playTrackById(state.tracks[nextIdx].id);
  }

  // --- Wire Events ---

  function bindEvents() {
    btnStopAll.addEventListener("click", () => stopAllAudio(true));
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") stopAllAudio(true);
    });

    btnRefreshOutputs.addEventListener("click", () => refreshAudioOutputs(false, true));
    btnUnlockOutputs.addEventListener("click", () => refreshAudioOutputs(true, true));
    selAudioOutput.addEventListener("change", applySelectedOutput);
    selChannelRoute.addEventListener("change", () => {
      state.channelRoute = selChannelRoute.value;
      Engine.applyChannelRoute(state.channelRoute);
    });

    rngMasterVol.addEventListener("input", () => {
      state.masterVol = Number(rngMasterVol.value);
      if (state.masterMuted && state.masterVol > 0) {
        state.masterMuted = false;
        Engine.setMasterMute(false);
      }
      Engine.setMasterVolume(state.masterVol);
      syncMasterVolumeUI();
      updateActiveStatusUI();
    });

    btnMasterMute.addEventListener("click", () => {
      state.masterMuted = !state.masterMuted;
      Engine.setMasterMute(state.masterMuted);
      syncMasterVolumeUI();
      updateActiveStatusUI();
    });

    // Sweep
    btnSweepToggle.addEventListener("click", toggleSweep);
    document.querySelectorAll("#sweepPresetChips .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("#sweepPresetChips .chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        inpSweepStart.value = chip.getAttribute("data-start");
        inpSweepEnd.value = chip.getAttribute("data-end");
        inpSweepDur.value = chip.getAttribute("data-dur");
        if (Engine.getActiveFlags().sweep) startSweepFromUI();
        else resetSweepReadout();
      });
    });

    [inpSweepStart, inpSweepEnd, inpSweepDur, selSweepScale].forEach((el) => {
      el.addEventListener("change", () => {
        if (Engine.getActiveFlags().sweep) startSweepFromUI();
        else resetSweepReadout();
      });
    });

    chkSweepLoop.addEventListener("change", () => Engine.updateSweepLiveOptions({ loop: chkSweepLoop.checked }));
    selSweepGap.addEventListener("change", () => Engine.updateSweepLiveOptions({ gapSec: Number(selSweepGap.value) }));
    rngSweepGain.addEventListener("input", () => {
      valSweepGain.textContent = `${rngSweepGain.value} dB`;
      Engine.updateSweepLiveOptions({ gainDb: Number(rngSweepGain.value) });
    });

    // Pink Noise
    btnPinkToggle.addEventListener("click", () => {
      if (Engine.getActiveFlags().pink) Engine.stopPinkNoise();
      else Engine.startPinkNoise({ band: selPinkBand.value, gainDb: Number(rngPinkGain.value) });
      updateActiveStatusUI();
    });
    selPinkBand.addEventListener("change", () => Engine.setPinkBand(selPinkBand.value));
    rngPinkGain.addEventListener("input", () => {
      valPinkGain.textContent = `${rngPinkGain.value} dB`;
      Engine.setPinkGain(Number(rngPinkGain.value));
    });

    // White Noise
    btnWhiteToggle.addEventListener("click", () => {
      if (Engine.getActiveFlags().white) Engine.stopWhiteNoise();
      else Engine.startWhiteNoise({ gainDb: Number(rngWhiteGain.value) });
      updateActiveStatusUI();
    });
    rngWhiteGain.addEventListener("input", () => {
      valWhiteGain.textContent = `${rngWhiteGain.value} dB`;
      Engine.setWhiteGain(Number(rngWhiteGain.value));
    });

    // Sine Tone
    document.querySelectorAll("#sinePresetChips .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("#sinePresetChips .chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        const hz = Number(chip.getAttribute("data-hz"));
        inpSineFreq.value = hz;
        valSineFreq.textContent = formatFreq(hz);
        Engine.setSineFreq(hz);
        updateActiveStatusUI();
      });
    });
    inpSineFreq.addEventListener("input", () => {
      const hz = Number(inpSineFreq.value) || 1000;
      valSineFreq.textContent = formatFreq(hz);
      Engine.setSineFreq(hz);
      updateActiveStatusUI();
    });
    rngSineGain.addEventListener("input", () => Engine.setSineGain(Number(rngSineGain.value)));
    btnSineToggle.addEventListener("click", () => {
      if (Engine.getActiveFlags().sine) Engine.stopSineTone();
      else Engine.startSineTone({ freq: Number(inpSineFreq.value), gainDb: Number(rngSineGain.value) });
      updateActiveStatusUI();
    });

    // Local Portable Storage Folder Actions
    btnAddTracks.addEventListener("click", () => fileAudioInput.click());
    fileAudioInput.addEventListener("change", async () => {
      if (fileAudioInput.files && fileAudioInput.files.length) {
        await handleAddFiles(fileAudioInput.files);
        fileAudioInput.value = "";
      }
    });

    btnRefreshFolder.addEventListener("click", () => refreshStoredTracks(true));

    btnOpenStorageFolder.addEventListener("click", async () => {
      try {
        await Store.openStorageFolder();
      } catch (e) {
        toolkit.app.toast(`Could not open storage folder: ${e.message}`, "error");
      }
    });

    btnClearTracks.addEventListener("click", async () => {
      if (!state.tracks.length) return;
      stopTrackPlayback();
      resetLoadedAudioSrc();
      try {
        await Store.clearAllStoredTracks();
        state.tracks = [];
        renderPlaylist();
        updatePlayerTransportUI();
        toolkit.app.toast("Cleared all stored audio files from tool storage.", "info");
      } catch (e) {
        toolkit.app.toast(`Clear failed: ${e.message}`, "error");
      }
    });

    // Transport Controls
    btnTrackPlayPause.addEventListener("click", togglePlayPauseTrack);
    btnTrackStop.addEventListener("click", stopTrackPlayback);
    btnTrackPrev.addEventListener("click", () => stepTrack(-1));
    btnTrackNext.addEventListener("click", () => stepTrack(1));

    btnTrackLoop.addEventListener("click", () => {
      const order = ["off", "one", "all"];
      state.loopMode = order[(order.indexOf(state.loopMode) + 1) % order.length];
      musicAudio.loop = state.loopMode === "one";
      updatePlayerTransportUI();
    });

    rngTrackVol.addEventListener("input", () => {
      state.trackVol = Number(rngTrackVol.value);
      valTrackVol.textContent = `${state.trackVol}%`;
      Engine.setTrackVolume(state.trackVol);
    });

    rngTrackSeek.addEventListener("mousedown", () => { state.isScrubbing = true; });
    rngTrackSeek.addEventListener("touchstart", () => { state.isScrubbing = true; });
    rngTrackSeek.addEventListener("input", () => {
      if (Number.isFinite(musicAudio.duration) && musicAudio.duration > 0) {
        valTrackElapsed.textContent = formatTime((Number(rngTrackSeek.value) / 1000) * musicAudio.duration);
      }
    });
    rngTrackSeek.addEventListener("change", () => {
      if (Number.isFinite(musicAudio.duration) && musicAudio.duration > 0) {
        musicAudio.currentTime = (Number(rngTrackSeek.value) / 1000) * musicAudio.duration;
      }
      state.isScrubbing = false;
    });

    musicAudio.addEventListener("loadedmetadata", () => {
      const dur = musicAudio.duration;
      valTrackDuration.textContent = formatTime(dur);
      const tr = getCurrentTrack();
      if (tr && !tr.durationSec && Number.isFinite(dur)) {
        tr.durationSec = Math.round(dur);
        Store.updateTrackDuration(tr.fileName, dur);
        renderPlaylist();
      }
    });

    musicAudio.addEventListener("timeupdate", () => {
      if (state.isScrubbing) return;
      const cur = musicAudio.currentTime || 0;
      const dur = musicAudio.duration || 0;
      valTrackElapsed.textContent = formatTime(cur);
      if (dur > 0) {
        valTrackDuration.textContent = formatTime(dur);
        rngTrackSeek.value = String(Math.round((cur / dur) * 1000));
      }
    });

    musicAudio.addEventListener("ended", () => {
      if (state.loopMode === "one") return;
      if (state.loopMode === "all") stepTrack(1);
      else {
        state.isPlayingTrack = false;
        updatePlayerTransportUI();
        renderPlaylist();
        updateActiveStatusUI();
      }
    });

    // Drag & Drop directly into tool storage folder
    ["dragenter", "dragover"].forEach((ev) => {
      playerDropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        playerDropZone.classList.add("drag-over");
      });
    });
    ["dragleave", "drop"].forEach((ev) => {
      playerDropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        playerDropZone.classList.remove("drag-over");
      });
    });
    playerDropZone.addEventListener("drop", async (e) => {
      const files = e.dataTransfer?.files;
      if (files && files.length) {
        await handleAddFiles(files);
      }
    });

    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", () => refreshAudioOutputs(false, false));
    }

    window.addEventListener("beforeunload", () => {
      Engine.stopAllGenerators();
      musicAudio.pause();
    });
  }

  // --- Boot ---

  async function init() {
    bindEvents();
    syncMasterVolumeUI();
    resetSweepReadout();
    Engine.setMasterVolume(state.masterVol);
    Engine.setTrackVolume(state.trackVol);

    await refreshAudioOutputs(false, false);
    await refreshStoredTracks(false);

    updatePlayerTransportUI();
    renderPlaylist();
    updateActiveStatusUI();
    requestAnimationFrame(drawMasterMeter);
  }

  init();
})();
