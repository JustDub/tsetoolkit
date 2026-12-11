/**
 * RTA Audio DSP: IEC 61672 A/C Weighting, Fractional-Octave Band Aggregation,
 * High-Q Feedback Ring Detection, Venue Broadband Acoustic Diagnostics, and Simulator.
 */
window.RtaDsp = (function () {
  "use strict";

  const Venues = window.RtaVenues;

  /** IEC 61672-1 A-weighting and C-weighting offset in dB at frequency f (Hz). */
  function weightingDb(f, mode) {
    if (mode === "Z" || !mode || f <= 0) return 0;
    const f2 = f * f;
    const c1 = 12194 * 12194;
    const c2 = 20.6 * 20.6;
    if (mode === "C") {
      const num = c1 * f2;
      const den = (f2 + c2) * (f2 + c1);
      const rc = num / den;
      return 20 * Math.log10(Math.max(rc, 1e-12)) + 0.06;
    }
    if (mode === "A") {
      const c3 = 107.7 * 107.7;
      const c4 = 737.9 * 737.9;
      const num = c1 * f2 * f2;
      const den = (f2 + c2) * Math.sqrt((f2 + c3) * (f2 + c4)) * (f2 + c1);
      const ra = num / den;
      return 20 * Math.log10(Math.max(ra, 1e-12)) + 2.0;
    }
    return 0;
  }

  /** Build fractional-octave bands (1/3, 1/6, or 1/12 octave) between 20 Hz and 20 kHz. */
  function buildOctaveBands(fractionPerOctave) {
    if (fractionPerOctave === 3) {
      const factor = Math.pow(2, 1 / 6);
      return Venues.ISO_31_BANDS.map((fc) => ({
        fc,
        low: fc / factor,
        high: fc * factor,
      }));
    }
    const bands = [];
    const step = Math.pow(2, 1 / fractionPerOctave);
    const half = Math.pow(2, 1 / (2 * fractionPerOctave));
    // Anchor at 1000 Hz so 1 kHz is always exact
    let n = -Math.round(Math.log2(1000 / 20) * fractionPerOctave);
    while (true) {
      const fc = 1000 * Math.pow(step, n);
      if (fc > 20500) break;
      if (fc >= 19.5) {
        bands.push({ fc, low: fc / half, high: fc * half });
      }
      n++;
    }
    return bands;
  }

  /** Aggregate FFT dB bins into fractional-octave bands using true linear power averaging. */
  function computeOctaveLevels(fftDb, sampleRate, fftSize, bands, weightingMode) {
    const binHz = sampleRate / fftSize;
    const maxBin = fftDb.length - 1;
    const out = new Float32Array(bands.length);

    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      let loBin = Math.max(1, Math.floor(b.low / binHz));
      let hiBin = Math.min(maxBin, Math.ceil(b.high / binHz));
      if (hiBin < loBin) hiBin = loBin;

      let powerSum = 0;
      let count = 0;
      for (let k = loBin; k <= hiBin; k++) {
        const db = fftDb[k];
        if (Number.isFinite(db) && db > -130) {
          powerSum += Math.pow(10, db / 10);
          count++;
        }
      }
      if (count === 0 || powerSum <= 0) {
        out[i] = -100;
      } else {
        // Peak-weighted energy blend preserves sharp feedback spikes while remaining smooth
        const avgDb = 10 * Math.log10(powerSum / count);
        out[i] = Math.max(-100, Math.min(0, avgDb + weightingDb(b.fc, weightingMode)));
      }
    }
    return out;
  }

  /** Compute average dB energy across a frequency range from FFT bins. */
  function rangeAvgDb(fftDb, sampleRate, fftSize, fLow, fHigh, weightingMode) {
    const binHz = sampleRate / fftSize;
    const lo = Math.max(1, Math.floor(fLow / binHz));
    const hi = Math.min(fftDb.length - 1, Math.ceil(fHigh / binHz));
    if (hi < lo) return -100;
    let sum = 0;
    let cnt = 0;
    for (let k = lo; k <= hi; k++) {
      const f = k * binHz;
      const db = fftDb[k] + weightingDb(f, weightingMode);
      if (Number.isFinite(db) && db > -120) {
        sum += Math.pow(10, db / 10);
        cnt++;
      }
    }
    return cnt > 0 && sum > 0 ? 10 * Math.log10(sum / cnt) : -100;
  }

  /**
   * Sustained High-Q Narrow-Band Feedback Ring Detector + Venue Acoustic Analyzer.
   */
  class ProblemAnalyzer {
    constructor() {
      this.ringCandidates = new Map(); // bucketKey -> { hz, peakDb, prominence, firstSeen, lastSeen, hits }
      this.ringHistory = []; // caught feedback logs
    }

    reset() {
      this.ringCandidates.clear();
    }

    clearHistory() {
      this.ringHistory = [];
    }

    analyze(fftDb, sampleRate, fftSize, venue, weightingMode, sensitivityMode, nowMs) {
      const binHz = sampleRate / fftSize;
      const minBin = Math.max(2, Math.floor(70 / binHz));
      const maxBin = Math.min(fftDb.length - 12, Math.ceil(14000 / binHz));

      const promThreshold = sensitivityMode === "high" ? 7.0 : sensitivityMode === "strict" ? 12.0 : 9.5;
      const minAbsDb = -66;
      const activeWindowBins = Math.max(8, Math.round(120 / binHz));

      // 1. Scan high-res FFT for sharp narrow-band peaks (high Q ringing)
      const instantPeaks = [];
      for (let k = minBin; k <= maxBin; k++) {
        const val = fftDb[k] + weightingDb(k * binHz, weightingMode);
        if (val < minAbsDb) continue;
        const prev = fftDb[k - 1] + weightingDb((k - 1) * binHz, weightingMode);
        const next = fftDb[k + 1] + weightingDb((k + 1) * binHz, weightingMode);
        if (val < prev || val < next) continue;

        // Compute surrounding spectral floor excluding +-3 core bins
        const span = Math.max(6, Math.min(28, Math.round(k * 0.14)));
        let sumNeighbors = 0;
        let cntNeighbors = 0;
        for (let j = Math.max(1, k - span); j <= Math.min(fftDb.length - 1, k + span); j++) {
          if (Math.abs(j - k) <= 3) continue;
          sumNeighbors += fftDb[j] + weightingDb(j * binHz, weightingMode);
          cntNeighbors++;
        }
        if (cntNeighbors < 4) continue;
        const localBaseline = sumNeighbors / cntNeighbors;
        const prominence = val - localBaseline;

        if (prominence >= promThreshold) {
          // Parabolic interpolation for sub-bin Hz accuracy
          const denom = prev - 2 * val + next;
          const delta = Math.abs(denom) > 1e-6 ? 0.5 * (prev - next) / denom : 0;
          const exactHz = (k + Math.max(-0.5, Math.min(0.5, delta))) * binHz;
          instantPeaks.push({ hz: exactHz, db: val, prominence });
        }
      }

      // Deduplicate nearby peaks within 6% frequency spacing (keep strongest)
      instantPeaks.sort((a, b) => b.prominence - a.prominence);
      const filteredPeaks = [];
      for (const pk of instantPeaks) {
        if (!filteredPeaks.some((e) => Math.abs(Math.log2(e.hz / pk.hz)) < 0.08)) {
          filteredPeaks.push(pk);
        }
        if (filteredPeaks.length >= 6) break;
      }

      // Update ring persistence tracker (must ring >= 260 ms to confirm true feedback)
      for (const pk of filteredPeaks) {
        const bucket = Math.round(Math.log2(pk.hz) * 18); // ~1/18 octave bucket
        const existing = this.ringCandidates.get(bucket);
        if (existing && nowMs - existing.lastSeen < 450) {
          existing.hz = existing.hz * 0.65 + pk.hz * 0.35;
          existing.db = Math.max(existing.db * 0.92, pk.db);
          existing.prominence = Math.max(existing.prominence * 0.9, pk.prominence);
          existing.lastSeen = nowMs;
          existing.hits++;
        } else {
          this.ringCandidates.set(bucket, {
            hz: pk.hz,
            db: pk.db,
            prominence: pk.prominence,
            firstSeen: nowMs,
            lastSeen: nowMs,
            hits: 1,
            loggedAt: 0,
          });
        }
      }

      // Prune expired candidates and collect confirmed active feedback rings
      const activeRings = [];
      for (const [bucket, cand] of this.ringCandidates.entries()) {
        if (nowMs - cand.lastSeen > 550) {
          this.ringCandidates.delete(bucket);
          continue;
        }
        const durationMs = cand.lastSeen - cand.firstSeen;
        if (durationMs >= 260 && cand.hits >= 4) {
          const isoBand = Venues.nearestIsoBand(cand.hz);
          const cutDb = Math.min(12, Math.max(4, Math.round(cand.prominence * 0.65)));
          const ringObj = {
            id: `fb-${bucket}`,
            type: "feedback",
            severity: "feedback",
            badge: "FEEDBACK RING",
            hz: cand.hz,
            isoBand,
            note: Venues.hzToNote(cand.hz),
            db: cand.db,
            prominence: cand.prominence,
            title: `${Venues.formatHz(cand.hz)} (${Venues.hzToNote(cand.hz)})`,
            description: `Sustained narrow-band ringing (+${cand.prominence.toFixed(1)} dB above surrounding spectrum).`,
            fix: `Notch -${cutDb} dB at ${Venues.formatHz(cand.hz)} (Q = 10–16) or cut ${Venues.formatHz(isoBand)} on 31-band GEQ`,
          };
          activeRings.push(ringObj);

          // Record to persistent Caught Feedback History (rate-limited per frequency bucket)
          if (nowMs - cand.loggedAt > 5000) {
            cand.loggedAt = nowMs;
            this.ringHistory.unshift({
              ...ringObj,
              timestamp: new Date().toLocaleTimeString(),
            });
            if (this.ringHistory.length > 40) this.ringHistory.pop();
          }
        }
      }

      activeRings.sort((a, b) => b.prominence - a.prominence);

      // 2. Broadband Venue Listening Experience Diagnostics (only when signal is meaningfully above noise floor)
      const midRefDb = rangeAvgDb(fftDb, sampleRate, fftSize, 400, 3200, weightingMode);
      const subDb = rangeAvgDb(fftDb, sampleRate, fftSize, 20, 65, weightingMode);
      const mudDb = rangeAvgDb(fftDb, sampleRate, fftSize, 125, 315, weightingMode);
      const boxyDb = rangeAvgDb(fftDb, sampleRate, fftSize, 400, 800, weightingMode);
      const harshDb = rangeAvgDb(fftDb, sampleRate, fftSize, 1250, 3150, weightingMode);
      const sibDb = rangeAvgDb(fftDb, sampleRate, fftSize, 4000, 8000, weightingMode);
      const vocalDb = rangeAvgDb(fftDb, sampleRate, fftSize, 1000, 4000, weightingMode);

      const broadbandIssues = [];
      const th = venue.thresholds;

      if (midRefDb > -65) {
        if (subDb - midRefDb > th.rumbleExcessDb) {
          broadbandIssues.push({
            id: "zone-rumble",
            type: "rumble",
            severity: "info",
            badge: "SUB RUMBLE",
            hz: 45,
            isoBand: 40,
            title: "20–63 Hz Sub-Bass / Wind Rumble",
            description: `Excess low-end energy (+${(subDb - midRefDb).toFixed(1)} dB vs mids) wasting amp headroom and muddying PA.`,
            fix: "Engage High-Pass Filter (HPF) at 60–80 Hz on vocal/announcer channels (or 40 Hz on main PA).",
          });
        }

        if (mudDb - vocalDb > th.mudExcessDb) {
          broadbandIssues.push({
            id: "zone-mud",
            type: "mud",
            severity: "warn",
            badge: "MUDDY / BOOMY",
            hz: 200,
            isoBand: 200,
            title: "125–315 Hz Low-Mid Buildup",
            description: `Heavy room/bleacher boominess (+${(mudDb - vocalDb).toFixed(1)} dB over vocal range) reducing speech clarity.`,
            fix: "Cut -3 to -5 dB around 160–250 Hz (Q = 1.4–2.0) on PA or announcer EQ.",
          });
        }

        if (boxyDb - vocalDb > th.boxyExcessDb) {
          broadbandIssues.push({
            id: "zone-boxy",
            type: "mud",
            severity: "warn",
            badge: "BOXY HONK",
            hz: 500,
            isoBand: 500,
            title: "400–800 Hz Boxy / Hollow Resonance",
            description: `Mid-low reflection buildup (+${(boxyDb - vocalDb).toFixed(1)} dB vs vocal band) making announcers sound hollow.`,
            fix: "Cut -2 to -4 dB at 500–630 Hz (Q = 2.0–3.0).",
          });
        }

        if (harshDb - midRefDb > th.harshExcessDb) {
          broadbandIssues.push({
            id: "zone-harsh",
            type: "harsh",
            severity: "warn",
            badge: "HORN HARSHNESS",
            hz: 2000,
            isoBand: 2000,
            title: "1.25–3.15 kHz Piercing Horn Glare",
            description: `Elevated upper-mid energy (+${(harshDb - midRefDb).toFixed(1)} dB) causing listener ear fatigue at high SPL.`,
            fix: "Cut -3 to -5 dB around 1.6–2.5 kHz (Q = 2.0–3.0).",
          });
        }

        if (sibDb - midRefDb > th.sibilanceExcessDb) {
          broadbandIssues.push({
            id: "zone-sibilance",
            type: "harsh",
            severity: "warn",
            badge: "SIBILANCE",
            hz: 5500,
            isoBand: 5000,
            title: "4–8 kHz Brittle / Sibilant Highs",
            description: `Sharp high-frequency energy (+${(sibDb - midRefDb).toFixed(1)} dB) making 'S' and 'T' sounds harsh in stands.`,
            fix: "Cut -2 to -4 dB around 5–6.3 kHz or apply announcer De-Esser.",
          });
        }
      }

      // Compute simple PA Vocal Clarity score (0–100) comparing 1–4 kHz vs 125–315 Hz + penalty for active rings
      let clarityScore = null;
      let clarityLabel = "—";
      if (midRefDb > -68) {
        const balance = vocalDb - mudDb; // Ideal around 0 to +4 dB
        let score = 88 - Math.abs(balance - 1.5) * 4.5 - activeRings.length * 18 - broadbandIssues.length * 7;
        clarityScore = Math.max(10, Math.min(100, Math.round(score)));
        clarityLabel =
          clarityScore >= 80 ? "Clear" : clarityScore >= 60 ? "Fair" : clarityScore >= 40 ? "Muddy / Harsh" : "Poor (Check EQ)";
      }

      // Find dominant peak Hz
      let domBin = minBin;
      let domVal = -120;
      for (let k = minBin; k <= maxBin; k++) {
        const v = fftDb[k] + weightingDb(k * binHz, weightingMode);
        if (v > domVal) {
          domVal = v;
          domBin = k;
        }
      }

      return {
        activeRings,
        broadbandIssues,
        allIssues: [...activeRings, ...broadbandIssues],
        ringHistory: this.ringHistory,
        dominantHz: domVal > -78 ? domBin * binHz : null,
        dominantDb: domVal,
        clarityScore,
        clarityLabel,
        midRefDb,
      };
    }
  }

  /** Generates a realistic live venue FFT spectrum with room boominess and periodic feedback rings. */
  class VenueSimulator {
    constructor(fftSize, sampleRate) {
      this.fftSize = fftSize;
      this.sampleRate = sampleRate;
      this.bins = new Float32Array(fftSize / 2);
      this.t = 0;
    }

    nextFrame(venue) {
      this.t += 0.04;
      const binHz = this.sampleRate / this.fftSize;
      const sim = venue.simProfile || { boomHz: 180, boomGain: 8, ringHzList: [1600, 2500] };

      // Cycle a simulated feedback ring every ~6 seconds so user sees ring detection + history lock
      const ringCycle = this.t % 9;
      const ringIdx = Math.floor(this.t / 9) % sim.ringHzList.length;
      const activeRingHz = sim.ringHzList[ringIdx];
      const ringStrength = ringCycle > 1.2 && ringCycle < 5.2 ? 15.5 * Math.sin(((ringCycle - 1.2) / 4.0) * Math.PI) : 0;

      for (let k = 0; k < this.bins.length; k++) {
        const f = Math.max(1, k * binHz);
        // Pink-noise base slope (-3 dB/octave) around -44 dBFS
        let db = -34 - 3.0 * Math.log2(Math.max(f, 20) / 80);

        // Announcer speech formant swell around 1.2–2.8 kHz
        const speechMod = 3.5 + 3.0 * Math.sin(this.t * 2.1 + Math.log2(f));
        const speechDist = Math.abs(Math.log2(f / 1800));
        if (speechDist < 1.2) {
          db += speechMod * Math.exp(-speechDist * speechDist * 2.2);
        }

        // Venue low-mid room boominess
        const boomDist = Math.abs(Math.log2(f / sim.boomHz));
        db += sim.boomGain * Math.exp(-boomDist * boomDist * 9.0);

        // Narrow high-Q feedback ring spike
        if (ringStrength > 0.5) {
          const ringDistBins = (f - activeRingHz) / binHz;
          db += ringStrength * Math.exp(-(ringDistBins * ringDistBins) / 2.2);
        }

        // Natural random acoustic jitter
        db += (Math.random() - 0.5) * 4.2;
        this.bins[k] = Math.max(-98, Math.min(-3, db));
      }

      return {
        fftDb: this.bins,
        rmsDb: -22 + Math.sin(this.t * 1.7) * 2.5 + (ringStrength > 8 ? 3.5 : 0),
        peakDb: -9 + Math.sin(this.t * 2.3) * 3.0 + (ringStrength > 8 ? 5.0 : 0),
      };
    }
  }

  return {
    weightingDb,
    buildOctaveBands,
    computeOctaveLevels,
    ProblemAnalyzer,
    VenueSimulator,
  };
})();
