/**
 * Formetco TSE — Audio Test Suite Controller
 * Signal Generators + GitHub-Synced Team Audio Library & Local Music Player.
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

    // GitHub Team Upload Key (stored locally via toolkit.storage)
    uploadToken: "",
    uploaderName: "",
    busyTransfer: false,

    // Playlist & Player state
    sharedTracks: [],
    localTracks: [],
    filterTab: "all",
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

  // Music Player & GitHub Sync DOM
  const playerDropZone = document.getElementById("playerDropZone");
  const fileSharedInput = document.getElementById("fileSharedInput");
  const fileLocalInput = document.getElementById("fileLocalInput");
  const btnSyncLibrary = document.getElementById("btnSyncLibrary");
  const btnUploadShared = document.getElementById("btnUploadShared");
  const btnUploadLocal = document.getElementById("btnUploadLocal");
  const btnToggleKeyDrawer = document.getElementById("btnToggleKeyDrawer");
  const valSyncStatus = document.getElementById("valSyncStatus");
  const valLibraryStats = document.getElementById("valLibraryStats");

  const keyDrawer = document.getElementById("keyDrawer");
  const inpUploaderName = document.getElementById("inpUploaderName");
  const inpUploadToken = document.getElementById("inpUploadToken");
  const btnSaveUploadKey = document.getElementById("btnSaveUploadKey");
  const btnClearUploadKey = document.getElementById("btnClearUploadKey");
  const btnCloseKeyDrawer = document.getElementById("btnCloseKeyDrawer");

  const transferBar = document.getElementById("transferBar");
  const transferText = document.getElementById("transferText");
  const dropHintText = document.getElementById("dropHintText");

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

  function allTracks() {
    return [...state.sharedTracks, ...state.localTracks];
  }

  function filteredTracks() {
    if (state.filterTab === "shared") return state.sharedTracks;
    if (state.filterTab === "local") return state.localTracks;
    return allTracks();
  }

  function getCurrentTrack() {
    return allTracks().find((t) => t.id === state.currentTrackId) || null;
  }

  function setTransferBanner(text) {
    if (text) {
      transferText.textContent = text;
      transferBar.style.display = "flex";
    } else {
      transferBar.style.display = "none";
    }
  }

  function updateKeyButtonUI() {
    const hasKey = Boolean(state.uploadToken);
    btnToggleKeyDrawer.textContent = hasKey ? "Upload Key ✓" : "Upload Key";
    btnToggleKeyDrawer.classList.toggle("btn-key-ready", hasKey);
    dropHintText.textContent = hasKey
      ? "Tip: Drag & drop audio files here to upload & sync with GitHub"
      : "Tip: Drag & drop audio files here to add locally (or set Upload Key to share via GitHub)";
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

  // --- GitHub Sync & Upload Flows ---

  async function syncSharedFromGitHub(showToast = false) {
    btnSyncLibrary.disabled = true;
    try {
      const res = await Store.syncSharedLibrary(state.uploadToken);
      state.sharedTracks = res.tracks || [];
      if (res.offlineFallback) {
        valSyncStatus.textContent = "Offline Cache";
        valSyncStatus.className = "sync-badge offline";
        if (showToast) {
          toolkit.app.toast("Offline — showing cached shared tracks.", "warning");
        }
      } else {
        valSyncStatus.textContent = "Synced with GitHub";
        valSyncStatus.className = "sync-badge";
        if (showToast) {
          toolkit.app.toast(`Synced ${state.sharedTracks.length} shared team track(s) from GitHub.`, "success");
        }
      }
      renderPlaylist();
      updatePlayerTransportUI();
    } finally {
      btnSyncLibrary.disabled = false;
    }
  }

  async function handleSharedGitHubUploads(files) {
    const list = Array.from(files || []).filter((f) => f && f.size > 0);
    if (!list.length) return;
    if (!state.uploadToken) {
      keyDrawer.style.display = "block";
      inpUploadToken.focus();
      toolkit.app.toast("Enter your GitHub Upload Key first to upload tracks to the team library.", "warning", 4500);
      return;
    }

    state.busyTransfer = true;
    btnUploadShared.disabled = true;
    btnSyncLibrary.disabled = true;
    let uploadedCount = 0;

    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        const prefix = list.length > 1 ? `[${i + 1}/${list.length}] ` : "";
        const track = await Store.uploadFileToGitHub(
          file,
          state.uploadToken,
          state.uploaderName,
          (msg) => setTransferBanner(prefix + msg)
        );
        state.sharedTracks = [...state.sharedTracks, track];
        uploadedCount++;
        if (!state.currentTrackId) state.currentTrackId = track.id;
        renderPlaylist();
        updatePlayerTransportUI();
      }
      toolkit.app.toast(
        `Uploaded ${uploadedCount} track(s) to GitHub — teammates will see them on Sync Library!`,
        "success",
        4500
      );
    } catch (e) {
      toolkit.app.toast(e.message || "GitHub upload failed.", "error", 6000);
    } finally {
      setTransferBanner("");
      state.busyTransfer = false;
      btnUploadShared.disabled = false;
      btnSyncLibrary.disabled = false;
    }
  }

  async function handleLocalUploads(files) {
    try {
      const added = await Store.saveLocalFiles(files);
      if (!added.length) return;
      state.localTracks = [...state.localTracks, ...added];
      if (!state.currentTrackId) state.currentTrackId = added[0].id;
      renderPlaylist();
      updatePlayerTransportUI();
      toolkit.app.toast(`Added ${added.length} local audio file(s) (this PC only).`, "success");
    } catch (e) {
      toolkit.app.toast(`Local audio load failed: ${e.message}`, "error", 5000);
    }
  }

  async function removeTrack(track) {
    if (!track) return;
    if (track.source === "shared") {
      if (!state.uploadToken) {
        keyDrawer.style.display = "block";
        toolkit.app.toast("Configure your Upload Key to remove tracks from the shared GitHub library.", "warning");
        return;
      }
      setTransferBanner(`Removing '${track.title}' from GitHub...`);
      try {
        await Store.deleteSharedTrackFromGitHub(track, state.uploadToken);
        if (state.currentTrackId === track.id) {
          stopTrackPlayback();
          resetLoadedAudioSrc();
        }
        state.sharedTracks = state.sharedTracks.filter((t) => t.id !== track.id);
        renderPlaylist();
        updatePlayerTransportUI();
        toolkit.app.toast(`Removed '${track.title}' from GitHub team library.`, "info");
      } catch (e) {
        toolkit.app.toast(`Delete failed: ${e.message}`, "error", 5000);
      } finally {
        setTransferBanner("");
      }
    } else {
      if (state.currentTrackId === track.id) {
        stopTrackPlayback();
        resetLoadedAudioSrc();
      }
      await Store.deleteLocalTrack(track.id);
      state.localTracks = state.localTracks.filter((t) => t.id !== track.id);
      renderPlaylist();
      updatePlayerTransportUI();
      toolkit.app.toast(`Removed local track '${track.title}'.`, "info", 1800);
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
    const sharedCount = state.sharedTracks.length;
    const localCount = state.localTracks.length;
    valLibraryStats.textContent = `${sharedCount + localCount} track${sharedCount + localCount === 1 ? "" : "s"} (${sharedCount} team synced • ${localCount} local)`;

    const visible = filteredTracks();
    if (!visible.length) {
      playlistList.innerHTML = `
        <div class="playlist-empty">
          ${
            state.filterTab === "shared"
              ? 'No shared team tracks on GitHub yet. Click <strong>☁ Upload to Team (GitHub)</strong> to upload a track so everyone using the app can sync and play it.'
              : state.filterTab === "local"
              ? 'No local audio files added yet. Click <strong>+ Local File</strong> to load MP3 / WAV / FLAC / M4A files on this PC.'
              : 'No tracks yet. Click <strong>☁ Upload to Team (GitHub)</strong> to share songs with everyone using the app, or <strong>+ Local File</strong> to play audio locally on this PC.'
          }
        </div>
      `;
      return;
    }

    playlistList.innerHTML = visible
      .map((t, idx) => {
        const isCurrent = t.id === state.currentTrackId;
        const isShared = t.source === "shared";
        const badgeCls = isShared ? "library" : "uploaded";
        const badgeTxt = isShared ? (t.cachedOffline ? "SYNCED • CACHED" : "SYNCED") : "LOCAL ONLY";
        const metaParts = [t.format, t.sizeLabel].filter(Boolean).join(" • ");
        const idxIcon = isCurrent && state.isPlayingTrack ? "▶" : String(idx + 1);
        const canRemove = !isShared || Boolean(state.uploadToken);

        return `
          <div class="track-row ${isCurrent ? "active" : ""}" data-track-id="${esc(t.id)}">
            <div class="track-index">${idxIcon}</div>
            <div class="track-info">
              <div class="track-name">${esc(t.title)}</div>
              <div class="track-meta">${esc(t.artist)}${metaParts ? ` • ${esc(metaParts)}` : ""}</div>
            </div>
            <span class="source-badge ${badgeCls}">${badgeTxt}</span>
            <span class="track-dur">${t.durationSec ? formatTime(t.durationSec) : "--:--"}</span>
            ${
              canRemove
                ? `<button class="btn btn-del-track" data-del-track="${esc(t.id)}" title="${isShared ? "Delete from GitHub team library" : "Remove local track"}">Remove</button>`
                : `<span></span>`
            }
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
        const track = allTracks().find((t) => t.id === id);
        await removeTrack(track);
      });
    });
  }

  function updatePlayerTransportUI() {
    const track = getCurrentTrack();
    if (track) {
      npTitle.textContent = track.title;
      npSub.textContent = `${track.artist}${track.format ? ` • ${track.format}` : ""}${track.sizeLabel ? ` • ${track.sizeLabel}` : ""}`;
      npSourceBadge.style.display = "inline-block";
      npSourceBadge.className = `source-badge ${track.source === "shared" ? "library" : "uploaded"}`;
      npSourceBadge.textContent = track.source === "shared" ? "SYNCED WITH GITHUB" : "LOCAL ONLY";
      rngTrackSeek.disabled = false;
    } else {
      npTitle.textContent = "No Track Selected";
      npSub.textContent = "Select a track from the playlist, sync team tracks from GitHub, or upload audio files";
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
    const track = allTracks().find((t) => t.id === trackId);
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
        const blobUrl = await Store.resolveTrackBlobUrl(track, (msg) => setTransferBanner(msg));
        setTransferBanner("");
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
      setTransferBanner("");
      toolkit.app.toast(`Could not play '${track.title}': ${e.message}`, "error", 4500);
    }
  }

  async function togglePlayPauseTrack() {
    const tracks = filteredTracks().length ? filteredTracks() : allTracks();
    if (!tracks.length) {
      toolkit.app.toast("Upload a track or sync from GitHub to play audio.", "info");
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
      await playTrackById(tracks[0].id);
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
    const list = filteredTracks().length ? filteredTracks() : allTracks();
    if (!list.length) return;
    const curIdx = list.findIndex((t) => t.id === state.currentTrackId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + delta + list.length) % list.length;
    playTrackById(list[nextIdx].id);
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

    // GitHub Sync, Upload & Key Drawer
    btnSyncLibrary.addEventListener("click", () => syncSharedFromGitHub(true));

    btnUploadShared.addEventListener("click", () => {
      if (!state.uploadToken) {
        keyDrawer.style.display = "block";
        inpUploadToken.focus();
        toolkit.app.toast("Enter your GitHub Upload Key once to share tracks with your team.", "info", 4000);
        return;
      }
      fileSharedInput.click();
    });
    fileSharedInput.addEventListener("change", async () => {
      if (fileSharedInput.files && fileSharedInput.files.length) {
        await handleSharedGitHubUploads(fileSharedInput.files);
        fileSharedInput.value = "";
      }
    });

    btnUploadLocal.addEventListener("click", () => fileLocalInput.click());
    fileLocalInput.addEventListener("change", async () => {
      if (fileLocalInput.files && fileLocalInput.files.length) {
        await handleLocalUploads(fileLocalInput.files);
        fileLocalInput.value = "";
      }
    });

    btnToggleKeyDrawer.addEventListener("click", () => {
      const open = keyDrawer.style.display === "block";
      keyDrawer.style.display = open ? "none" : "block";
    });
    btnCloseKeyDrawer.addEventListener("click", () => {
      keyDrawer.style.display = "none";
    });

    btnSaveUploadKey.addEventListener("click", async () => {
      const tok = inpUploadToken.value.trim();
      const name = inpUploaderName.value.trim();
      btnSaveUploadKey.disabled = true;
      btnSaveUploadKey.textContent = "Verifying...";
      try {
        const check = await Store.verifyUploadToken(tok);
        if (!check.ok) {
          toolkit.app.toast(check.error, "error", 5500);
          return;
        }
        state.uploadToken = tok;
        state.uploaderName = name;
        await toolkit.storage.set("github_upload_token", tok);
        await toolkit.storage.set("uploader_name", name);
        updateKeyButtonUI();
        renderPlaylist();
        keyDrawer.style.display = "none";
        toolkit.app.toast("GitHub Upload Key verified & saved locally!", "success");
      } catch (e) {
        toolkit.app.toast(`Verification error: ${e.message}`, "error", 5000);
      } finally {
        btnSaveUploadKey.disabled = false;
        btnSaveUploadKey.textContent = "Verify & Save";
      }
    });

    btnClearUploadKey.addEventListener("click", async () => {
      state.uploadToken = "";
      inpUploadToken.value = "";
      await toolkit.storage.delete("github_upload_token").catch(() => {});
      updateKeyButtonUI();
      renderPlaylist();
      toolkit.app.toast("Upload Key cleared from this PC.", "info");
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
        tr.durationSec = dur;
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

    document.querySelectorAll("#playlistTabs .ptab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll("#playlistTabs .ptab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        state.filterTab = tab.getAttribute("data-filter") || "all";
        renderPlaylist();
      });
    });

    // Drag & Drop (uploads to GitHub if Upload Key is configured, else adds locally)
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
      if (!files || !files.length) return;
      if (state.uploadToken) {
        await handleSharedGitHubUploads(files);
      } else {
        await handleLocalUploads(files);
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

    // Load saved Upload Key & Uploader Name from local toolkit storage
    try {
      state.uploadToken = (await toolkit.storage.get("github_upload_token", "")) || "";
      state.uploaderName = (await toolkit.storage.get("uploader_name", "")) || "";
      inpUploadToken.value = state.uploadToken;
      inpUploaderName.value = state.uploaderName;
    } catch {}
    updateKeyButtonUI();

    await refreshAudioOutputs(false, false);

    state.localTracks = await Store.loadLocalTracks().catch(() => []);
    await syncSharedFromGitHub(false);

    const all = allTracks();
    if (all.length && !state.currentTrackId) {
      state.currentTrackId = all[0].id;
    }

    updatePlayerTransportUI();
    renderPlaylist();
    updateActiveStatusUI();
    requestAnimationFrame(drawMasterMeter);
  }

  init();
})();
