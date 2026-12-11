/**
 * Formetco TSE — Pro-Audio Web Audio Signal Generator, Routing Matrix,
 * Output Device Selector (setSinkId), and Live L/R Meter Engine.
 */
window.AudioSuiteEngine = (function () {
  "use strict";

  let ctx = null;
  let masterBus = null;
  let masterGain = null;
  let routingGains = null; // { ll, lr, rl, rr }
  let analyserL = null;
  let analyserR = null;
  let meterDataL = null;
  let meterDataR = null;
  let fallbackSinkDest = null;
  let fallbackSinkAudio = null;
  let usesDirectSinkId = false;

  // Music Player audio node bridge
  let musicAudioEl = null;
  let musicSourceNode = null;
  let musicGainNode = null;

  // Pre-generated noise buffers (10 seconds seamless stereo @ context sampleRate)
  let pinkBuffer = null;
  let whiteBuffer = null;

  // Active generator handles
  const gen = {
    sweep: {
      active: false,
      osc: null,
      gain: null,
      timerId: null,
      rafId: null,
      startFreq: 20,
      endFreq: 20000,
      durationSec: 5,
      scale: "log_up",
      loop: true,
      gapSec: 0.5,
      gainDb: -6,
      cycleStartCtxTime: 0,
      inGap: false,
      onProgress: null,
      onEnded: null,
    },
    pink: {
      active: false,
      src: null,
      hp: null,
      lp: null,
      gain: null,
      band: "full",
      gainDb: -6,
    },
    white: {
      active: false,
      src: null,
      gain: null,
      gainDb: -9,
    },
    sine: {
      active: false,
      osc: null,
      gain: null,
      freq: 1000,
      gainDb: -9,
    },
  };

  // Master controls state
  const masterState = {
    volumePct: 75,
    muted: false,
    channelRoute: "stereo",
    outputDeviceId: "",
    trackVolPct: 85,
  };

  function dbToGain(db) {
    if (db <= -60) return 0;
    return Math.pow(10, db / 20);
  }

  function pctToMasterGain(pct) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
    if (p <= 0.0001) return 0;
    // Smooth perceptual audio taper (approx -40 dB at 10%, 0 dB at 100%)
    return Math.pow(p, 2.0);
  }

  function pctToDbLabel(pct) {
    const g = pctToMasterGain(pct);
    if (g <= 0.0001) return "-∞ dB";
    const db = 20 * Math.log10(g);
    return `${db >= -0.05 ? "0.0" : db.toFixed(1)} dB`;
  }

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC({ latencyHint: "interactive" });

      masterBus = ctx.createGain();
      masterBus.channelCount = 2;
      masterBus.channelCountMode = "explicit";
      masterBus.gain.value = 1.0;

      // 2x2 Stereo Routing Matrix (Stereo, Left, Right, Mono, Polarity Invert)
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const ll = ctx.createGain();
      const lr = ctx.createGain();
      const rl = ctx.createGain();
      const rr = ctx.createGain();
      routingGains = { ll, lr, rl, rr };

      masterBus.connect(splitter);
      splitter.connect(ll, 0);
      splitter.connect(lr, 0);
      splitter.connect(rl, 1);
      splitter.connect(rr, 1);
      ll.connect(merger, 0, 0);
      rl.connect(merger, 0, 0);
      lr.connect(merger, 0, 1);
      rr.connect(merger, 0, 1);

      masterGain = ctx.createGain();
      merger.connect(masterGain);

      // Stereo L/R metering analysers (post-master-fader)
      const meterSplit = ctx.createChannelSplitter(2);
      analyserL = ctx.createAnalyser();
      analyserR = ctx.createAnalyser();
      analyserL.fftSize = 1024;
      analyserR.fftSize = 1024;
      meterDataL = new Float32Array(analyserL.fftSize);
      meterDataR = new Float32Array(analyserR.fftSize);
      masterGain.connect(meterSplit);
      meterSplit.connect(analyserL, 0);
      meterSplit.connect(analyserR, 1);

      // Output Sink Connection (Primary: AudioContext.setSinkId; Fallback: MediaStream -> <audio>.setSinkId)
      if (typeof ctx.setSinkId === "function") {
        usesDirectSinkId = true;
        masterGain.connect(ctx.destination);
      } else {
        usesDirectSinkId = false;
        fallbackSinkDest = ctx.createMediaStreamDestination();
        masterGain.connect(fallbackSinkDest);
        fallbackSinkAudio = document.createElement("audio");
        fallbackSinkAudio.autoplay = true;
        fallbackSinkAudio.srcObject = fallbackSinkDest.stream;
        fallbackSinkAudio.style.display = "none";
        document.body.appendChild(fallbackSinkAudio);
      }

      // Attach Music Player <audio> element once context exists
      if (musicAudioEl && !musicSourceNode) {
        attachMusicElementInternal(musicAudioEl);
      }

      applyChannelRoute(masterState.channelRoute);
      applyMasterGain(true);
      if (masterState.outputDeviceId) {
        if (usesDirectSinkId && typeof ctx.setSinkId === "function") {
          ctx.setSinkId(masterState.outputDeviceId).catch(() => {});
        } else if (fallbackSinkAudio && typeof fallbackSinkAudio.setSinkId === "function") {
          fallbackSinkAudio.setSinkId(masterState.outputDeviceId).catch(() => {});
        }
      }
    }

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (fallbackSinkAudio && fallbackSinkAudio.paused) {
      fallbackSinkAudio.play().catch(() => {});
    }
    return ctx;
  }

  function attachMusicElementInternal(el) {
    musicSourceNode = ctx.createMediaElementSource(el);
    musicGainNode = ctx.createGain();
    musicGainNode.gain.value = pctToMasterGain(masterState.trackVolPct);
    musicSourceNode.connect(musicGainNode);
    musicGainNode.connect(masterBus);
  }

  function registerMusicElement(audioEl) {
    musicAudioEl = audioEl;
    if (ctx && !musicSourceNode) {
      attachMusicElementInternal(audioEl);
    }
  }

  function prepareForMusicPlayback() {
    ensureContext();
    if (musicAudioEl && !musicSourceNode) {
      attachMusicElementInternal(musicAudioEl);
    }
  }

  function applyMasterGain(immediate = false) {
    if (!ctx || !masterGain) return;
    const target = masterState.muted ? 0 : pctToMasterGain(masterState.volumePct);
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    if (immediate) {
      masterGain.gain.setValueAtTime(target, now);
    } else {
      masterGain.gain.setTargetAtTime(target, now, 0.015);
    }
  }

  function setMasterVolume(pct) {
    masterState.volumePct = Math.max(0, Math.min(100, Number(pct) || 0));
    applyMasterGain(false);
  }

  function setMasterMute(muted) {
    masterState.muted = Boolean(muted);
    applyMasterGain(false);
  }

  function setTrackVolume(pct) {
    masterState.trackVolPct = Math.max(0, Math.min(100, Number(pct) || 0));
    if (ctx && musicGainNode) {
      const now = ctx.currentTime;
      musicGainNode.gain.cancelScheduledValues(now);
      musicGainNode.gain.setTargetAtTime(pctToMasterGain(masterState.trackVolPct), now, 0.015);
    }
  }

  function applyChannelRoute(mode) {
    masterState.channelRoute = mode || "stereo";
    if (!ctx || !routingGains) return;
    const now = ctx.currentTime;
    const matrix = {
      stereo: [1, 0, 0, 1],
      left: [1, 0, 0, 0],
      right: [0, 0, 0, 1],
      mono: [0.5, 0.5, 0.5, 0.5],
      invert: [-1, 0, 0, -1],
    }[masterState.channelRoute] || [1, 0, 0, 1];

    routingGains.ll.gain.setTargetAtTime(matrix[0], now, 0.01);
    routingGains.lr.gain.setTargetAtTime(matrix[1], now, 0.01);
    routingGains.rl.gain.setTargetAtTime(matrix[2], now, 0.01);
    routingGains.rr.gain.setTargetAtTime(matrix[3], now, 0.01);
  }

  // --- Audio Output Device Discovery & setSinkId Routing ---

  async function listOutputDevices(requestPermissionFirst = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return { devices: [], labelsHidden: false, supported: false };
    }
    if (requestPermissionFirst && navigator.mediaDevices.getUserMedia) {
      try {
        const tmpStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tmpStream.getTracks().forEach((t) => t.stop());
      } catch {
        // User denied or no mic attached — still enumerate whatever outputs exist
      }
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    const outputs = all
      .filter((d) => d.kind === "audiooutput")
      .map((d, i) => ({
        deviceId: d.deviceId,
        label: d.label || (d.deviceId === "default" ? "System Default Output" : `Audio Output Device ${i + 1}`),
        hasRealLabel: Boolean(d.label),
      }));

    const labelsHidden = outputs.length > 0 && outputs.every((o) => !o.hasRealLabel);
    const supported =
      typeof AudioContext !== "undefined" &&
      (typeof AudioContext.prototype.setSinkId === "function" ||
        typeof HTMLMediaElement.prototype.setSinkId === "function");

    return { devices: outputs, labelsHidden, supported };
  }

  async function setOutputDevice(deviceId) {
    masterState.outputDeviceId = deviceId || "";
    const c = ensureContext();
    try {
      if (usesDirectSinkId && typeof c.setSinkId === "function") {
        await c.setSinkId(masterState.outputDeviceId);
        return { ok: true, mode: "AudioContext.setSinkId" };
      }
      if (fallbackSinkAudio && typeof fallbackSinkAudio.setSinkId === "function") {
        await fallbackSinkAudio.setSinkId(masterState.outputDeviceId);
        return { ok: true, mode: "MediaStream.setSinkId" };
      }
      return { ok: false, error: "Audio output switching is not supported in this browser engine." };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  }

  // --- Noise Buffer Generators (Paul Kellet Studio Pink Noise & Flat White Noise) ---

  function getPinkBuffer() {
    const c = ensureContext();
    if (pinkBuffer && pinkBuffer.sampleRate === c.sampleRate) return pinkBuffer;
    const len = c.sampleRate * 10; // 10-second loop eliminates audible periodicity
    const buf = c.createBuffer(2, len, c.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let sumSq = 0;

      // Warm up filter state so loop boundary is seamless
      for (let w = 0; w < 2048; w++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        b6 = white * 0.115926;
      }

      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const val = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        data[i] = val;
        sumSq += val * val;
      }

      // Normalize to -12 dBFS RMS (~0.251) with gentle soft-clip safety
      const rms = Math.sqrt(sumSq / len) || 1;
      const scale = 0.251 / rms;
      for (let i = 0; i < len; i++) {
        data[i] = Math.max(-0.98, Math.min(0.98, data[i] * scale));
      }
      // Short 10ms crossfade at loop seam
      const fade = Math.min(512, Math.floor(len / 20));
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        data[i] = data[i] * t + data[len - fade + i] * (1 - t);
      }
    }
    pinkBuffer = buf;
    return pinkBuffer;
  }

  function getWhiteBuffer() {
    const c = ensureContext();
    if (whiteBuffer && whiteBuffer.sampleRate === c.sampleRate) return whiteBuffer;
    const len = c.sampleRate * 10;
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let sumSq = 0;
      for (let i = 0; i < len; i++) {
        const v = Math.random() * 2 - 1;
        data[i] = v;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / len) || 1;
      const scale = 0.251 / rms; // -12 dBFS RMS matched to pink noise
      for (let i = 0; i < len; i++) {
        data[i] = Math.max(-0.98, Math.min(0.98, data[i] * scale));
      }
    }
    whiteBuffer = buf;
    return whiteBuffer;
  }

  // --- 1. Pink Noise Generator ---

  function configurePinkFilters(hp, lp, band) {
    const c = ensureContext();
    const now = c.currentTime;
    const bands = {
      full: [20, 20000],
      sub: [20, 120],
      mid: [250, 4000],
      high: [4000, 20000],
    };
    const [fLo, fHi] = bands[band] || bands.full;
    hp.type = "highpass";
    hp.Q.value = 0.707;
    hp.frequency.setTargetAtTime(fLo, now, 0.015);
    lp.type = "lowpass";
    lp.Q.value = 0.707;
    lp.frequency.setTargetAtTime(Math.min(fHi, c.sampleRate * 0.48), now, 0.015);
  }

  function startPinkNoise(opts = {}) {
    stopPinkNoise();
    const c = ensureContext();
    gen.pink.band = opts.band || gen.pink.band;
    if (opts.gainDb !== undefined) gen.pink.gainDb = Number(opts.gainDb);

    const src = c.createBufferSource();
    src.buffer = getPinkBuffer();
    src.loop = true;

    const hp = c.createBiquadFilter();
    const lp = c.createBiquadFilter();
    configurePinkFilters(hp, lp, gen.pink.band);

    const g = c.createGain();
    const now = c.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(dbToGain(gen.pink.gainDb), now + 0.03);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(masterBus);
    src.start(now);

    gen.pink.active = true;
    gen.pink.src = src;
    gen.pink.hp = hp;
    gen.pink.lp = lp;
    gen.pink.gain = g;
  }

  function stopPinkNoise() {
    if (!gen.pink.active) return;
    const { src, gain, hp, lp } = gen.pink;
    gen.pink.active = false;
    gen.pink.src = null;
    gen.pink.gain = null;
    gen.pink.hp = null;
    gen.pink.lp = null;
    if (ctx && gain && src) {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.025);
        src.stop(now + 0.03);
      } catch {}
      setTimeout(() => {
        try { src.disconnect(); hp.disconnect(); lp.disconnect(); gain.disconnect(); } catch {}
      }, 60);
    }
  }

  function setPinkBand(band) {
    gen.pink.band = band;
    if (gen.pink.active && gen.pink.hp && gen.pink.lp) {
      configurePinkFilters(gen.pink.hp, gen.pink.lp, band);
    }
  }

  function setPinkGain(db) {
    gen.pink.gainDb = Number(db);
    if (ctx && gen.pink.active && gen.pink.gain) {
      gen.pink.gain.gain.setTargetAtTime(dbToGain(gen.pink.gainDb), ctx.currentTime, 0.015);
    }
  }

  // --- 2. White Noise Generator ---

  function startWhiteNoise(opts = {}) {
    stopWhiteNoise();
    const c = ensureContext();
    if (opts.gainDb !== undefined) gen.white.gainDb = Number(opts.gainDb);

    const src = c.createBufferSource();
    src.buffer = getWhiteBuffer();
    src.loop = true;

    const g = c.createGain();
    const now = c.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(dbToGain(gen.white.gainDb), now + 0.03);

    src.connect(g);
    g.connect(masterBus);
    src.start(now);

    gen.white.active = true;
    gen.white.src = src;
    gen.white.gain = g;
  }

  function stopWhiteNoise() {
    if (!gen.white.active) return;
    const { src, gain } = gen.white;
    gen.white.active = false;
    gen.white.src = null;
    gen.white.gain = null;
    if (ctx && gain && src) {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.025);
        src.stop(now + 0.03);
      } catch {}
      setTimeout(() => {
        try { src.disconnect(); gain.disconnect(); } catch {}
      }, 60);
    }
  }

  function setWhiteGain(db) {
    gen.white.gainDb = Number(db);
    if (ctx && gen.white.active && gen.white.gain) {
      gen.white.gain.gain.setTargetAtTime(dbToGain(gen.white.gainDb), ctx.currentTime, 0.015);
    }
  }

  // --- 3. Reference Sine Tone Generator ---

  function startSineTone(opts = {}) {
    stopSineTone();
    const c = ensureContext();
    if (opts.freq !== undefined) gen.sine.freq = Math.max(20, Math.min(22000, Number(opts.freq) || 1000));
    if (opts.gainDb !== undefined) gen.sine.gainDb = Number(opts.gainDb);

    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.value = gen.sine.freq;

    const g = c.createGain();
    const now = c.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(dbToGain(gen.sine.gainDb) * 0.5, now + 0.025);

    osc.connect(g);
    g.connect(masterBus);
    osc.start(now);

    gen.sine.active = true;
    gen.sine.osc = osc;
    gen.sine.gain = g;
  }

  function stopSineTone() {
    if (!gen.sine.active) return;
    const { osc, gain } = gen.sine;
    gen.sine.active = false;
    gen.sine.osc = null;
    gen.sine.gain = null;
    if (ctx && gain && osc) {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.02);
        osc.stop(now + 0.025);
      } catch {}
      setTimeout(() => {
        try { osc.disconnect(); gain.disconnect(); } catch {}
      }, 60);
    }
  }

  function setSineFreq(hz) {
    gen.sine.freq = Math.max(20, Math.min(22000, Number(hz) || 1000));
    if (ctx && gen.sine.active && gen.sine.osc) {
      gen.sine.osc.frequency.setTargetAtTime(gen.sine.freq, ctx.currentTime, 0.015);
    }
  }

  function setSineGain(db) {
    gen.sine.gainDb = Number(db);
    if (ctx && gen.sine.active && gen.sine.gain) {
      gen.sine.gain.gain.setTargetAtTime(dbToGain(gen.sine.gainDb) * 0.5, ctx.currentTime, 0.015);
    }
  }

  // --- 4. Sweep (Chirp) Tone Generator with Looping & Bounce ---

  function computeInstantSweepFreq(progress, fStart, fEnd, scale) {
    const p = Math.max(0, Math.min(1, progress));
    if (scale === "log_up") return fStart * Math.pow(fEnd / fStart, p);
    if (scale === "log_down") return fEnd * Math.pow(fStart / fEnd, p);
    if (scale === "log_bounce") {
      return p <= 0.5
        ? fStart * Math.pow(fEnd / fStart, p * 2)
        : fEnd * Math.pow(fStart / fEnd, (p - 0.5) * 2);
    }
    if (scale === "lin_up") return fStart + (fEnd - fStart) * p;
    if (scale === "lin_down") return fEnd + (fStart - fEnd) * p;
    return fStart;
  }

  function launchSweepCycle() {
    if (!gen.sweep.active) return;
    const c = ensureContext();
    const s = gen.sweep;

    const f1 = Math.max(10, Math.min(22000, s.startFreq));
    const f2 = Math.max(10, Math.min(22000, s.endFreq));
    const fLo = Math.min(f1, f2);
    const fHi = Math.max(f1, f2);
    const dur = Math.max(0.5, Math.min(60, s.durationSec));
    const now = c.currentTime + 0.01;

    const osc = c.createOscillator();
    osc.type = "sine";

    if (s.scale === "log_up") {
      osc.frequency.setValueAtTime(fLo, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(fLo + 0.1, fHi), now + dur);
    } else if (s.scale === "log_down") {
      osc.frequency.setValueAtTime(fHi, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(10, fLo), now + dur);
    } else if (s.scale === "log_bounce") {
      osc.frequency.setValueAtTime(fLo, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(fLo + 0.1, fHi), now + dur / 2);
      osc.frequency.exponentialRampToValueAtTime(Math.max(10, fLo), now + dur);
    } else if (s.scale === "lin_up") {
      osc.frequency.setValueAtTime(fLo, now);
      osc.frequency.linearRampToValueAtTime(fHi, now + dur);
    } else if (s.scale === "lin_down") {
      osc.frequency.setValueAtTime(fHi, now);
      osc.frequency.linearRampToValueAtTime(fLo, now + dur);
    }

    const g = c.createGain();
    const peakGain = dbToGain(s.gainDb) * 0.55;
    const fade = Math.min(0.025, dur * 0.05);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peakGain, now + fade);
    g.gain.setValueAtTime(peakGain, now + Math.max(fade, dur - fade));
    g.gain.linearRampToValueAtTime(0.0001, now + dur);

    osc.connect(g);
    g.connect(masterBus);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    s.osc = osc;
    s.gain = g;
    s.cycleStartCtxTime = now;
    s.inGap = false;

    const totalCycleMs = (dur + (s.loop ? s.gapSec : 0)) * 1000;
    s.timerId = setTimeout(() => {
      try { osc.disconnect(); g.disconnect(); } catch {}
      if (!gen.sweep.active) return;
      if (gen.sweep.loop) {
        launchSweepCycle();
      } else {
        stopSweep();
        if (typeof s.onEnded === "function") s.onEnded();
      }
    }, totalCycleMs);
  }

  function startSweep(opts = {}) {
    stopSweep();
    const s = gen.sweep;
    s.startFreq = Math.max(10, Math.min(22000, Number(opts.startFreq ?? s.startFreq)));
    s.endFreq = Math.max(10, Math.min(22000, Number(opts.endFreq ?? s.endFreq)));
    s.durationSec = Math.max(0.5, Math.min(60, Number(opts.durationSec ?? s.durationSec)));
    s.scale = opts.scale || s.scale;
    s.loop = opts.loop !== undefined ? Boolean(opts.loop) : s.loop;
    s.gapSec = opts.gapSec !== undefined ? Number(opts.gapSec) : s.gapSec;
    s.gainDb = opts.gainDb !== undefined ? Number(opts.gainDb) : s.gainDb;
    s.onProgress = opts.onProgress || null;
    s.onEnded = opts.onEnded || null;

    s.active = true;
    launchSweepCycle();

    const tick = () => {
      if (!gen.sweep.active) return;
      const c = ensureContext();
      const elapsed = Math.max(0, c.currentTime - s.cycleStartCtxTime);
      const dur = s.durationSec;
      const inGap = elapsed >= dur;
      const prog = Math.min(1, elapsed / dur);
      const fLo = Math.min(s.startFreq, s.endFreq);
      const fHi = Math.max(s.startFreq, s.endFreq);
      const freq = computeInstantSweepFreq(prog, fLo, fHi, s.scale);
      if (typeof s.onProgress === "function") {
        s.onProgress({ freq, progress: prog, elapsed: Math.min(elapsed, dur), duration: dur, inGap });
      }
      s.rafId = requestAnimationFrame(tick);
    };
    s.rafId = requestAnimationFrame(tick);
  }

  function stopSweep() {
    const s = gen.sweep;
    if (s.timerId) {
      clearTimeout(s.timerId);
      s.timerId = null;
    }
    if (s.rafId) {
      cancelAnimationFrame(s.rafId);
      s.rafId = null;
    }
    const { osc, gain } = s;
    s.active = false;
    s.osc = null;
    s.gain = null;
    if (ctx && gain && osc) {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.02);
        osc.stop(now + 0.025);
      } catch {}
      setTimeout(() => {
        try { osc.disconnect(); gain.disconnect(); } catch {}
      }, 60);
    }
  }

  function updateSweepLiveOptions(opts = {}) {
    const s = gen.sweep;
    if (opts.loop !== undefined) s.loop = Boolean(opts.loop);
    if (opts.gapSec !== undefined) s.gapSec = Number(opts.gapSec);
    if (opts.gainDb !== undefined) {
      s.gainDb = Number(opts.gainDb);
      if (ctx && s.active && s.gain) {
        s.gain.gain.setTargetAtTime(dbToGain(s.gainDb) * 0.55, ctx.currentTime, 0.015);
      }
    }
  }

  // --- Global STOP ALL AUDIO Panic ---

  function stopAllGenerators() {
    stopSweep();
    stopPinkNoise();
    stopWhiteNoise();
    stopSineTone();
  }

  // --- Live Stereo L/R RMS & Peak Output Meter ---

  function readMeterLevels() {
    if (!analyserL || !analyserR || !meterDataL || !meterDataR) {
      return { rmsL: 0, rmsR: 0, peakL: 0, peakR: 0 };
    }
    analyserL.getFloatTimeDomainData(meterDataL);
    analyserR.getFloatTimeDomainData(meterDataR);
    let sqL = 0, sqR = 0, pkL = 0, pkR = 0;
    for (let i = 0; i < meterDataL.length; i++) {
      const l = Math.abs(meterDataL[i]);
      const r = Math.abs(meterDataR[i]);
      sqL += l * l;
      sqR += r * r;
      if (l > pkL) pkL = l;
      if (r > pkR) pkR = r;
    }
    return {
      rmsL: Math.sqrt(sqL / meterDataL.length),
      rmsR: Math.sqrt(sqR / meterDataR.length),
      peakL: pkL,
      peakR: pkR,
    };
  }

  function getActiveFlags() {
    return {
      sweep: gen.sweep.active,
      pink: gen.pink.active,
      white: gen.white.active,
      sine: gen.sine.active,
      muted: masterState.muted,
    };
  }

  return {
    pctToDbLabel,
    registerMusicElement,
    prepareForMusicPlayback,
    setMasterVolume,
    setMasterMute,
    setTrackVolume,
    applyChannelRoute,
    listOutputDevices,
    setOutputDevice,
    startPinkNoise,
    stopPinkNoise,
    setPinkBand,
    setPinkGain,
    startWhiteNoise,
    stopWhiteNoise,
    setWhiteGain,
    startSineTone,
    stopSineTone,
    setSineFreq,
    setSineGain,
    startSweep,
    stopSweep,
    updateSweepLiveOptions,
    stopAllGenerators,
    readMeterLevels,
    getActiveFlags,
  };
})();
